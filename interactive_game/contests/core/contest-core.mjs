// Contest core: the phases every contest goes through, independent of the
// world setting and of the contest's own rules.
//
//   ready → collect → review → finale → reveal → done
//
// The contest is a plain JSON object (it is saved with the game state in the
// host's sessionStorage). `act` changes it in place, like engine.mjs does.
// Rules of a concrete contest come from a plugin (standup/logic.mjs,
// pixel/logic.mjs). No text shown to people lives here: errors are codes,
// and words come from core/messages.ru.mjs or the theme pack.

import { rngOn } from './rng.mjs?v=px19';
import {
  ELO_START, assignRatings, ratingScores, duelRounds, pairRound, eloUpdate, guessRound,
} from './scoring.mjs?v=px19';

const ok = (extra = {}) => ({ ok: true, changed: true, ...extra });
const fail = error => ({ ok: false, error });

export function createContest(plugin, { seed = Date.now(), now = Date.now(), config = {} } = {}) {
  return {
    v: 1,
    id: plugin.id,
    rng: seed >>> 0,
    phase: 'ready',
    phaseAt: now,
    endsAt: null,
    config: { ...plugin.defaults, ...config },
    assignments: {},
    entries: [],
    seq: 0,
    review: null,
    finalists: [],
    finaleOpen: false,
    finalVotes: {},
    results: [],
    winner: null,
  };
}

// actor: { role: 'host' } or { role: 'player', id }
// ctx:   { now, players: [{ id, name }], online?: Set<playerId> }
export function act(c, plugin, actor, action, ctx = {}) {
  const now = ctx.now ?? Date.now();
  if (actor?.role === 'host') return hostAct(c, plugin, action || {}, ctx, now);
  if (actor?.role !== 'player' || !actor.id) return fail('forbidden');
  if (!(ctx.players || []).some(p => p.id === actor.id)) return fail('unknown_player');
  switch (action?.type) {
    case 'submit': return submit(c, plugin, actor.id, action.payload, ctx, now);
    case 'rate': return rate(c, plugin, actor.id, action.entryId, action.score, ctx, now);
    case 'duel': return duel(c, plugin, actor.id, action.winnerId, ctx, now);
    case 'guess': return guess(c, plugin, actor.id, action.topic, ctx, now);
    case 'final_vote': return finalVote(c, plugin, actor.id, action.entryId, ctx, now);
    default: return fail('unknown_action');
  }
}

// ---------- helpers ----------

const entryOf = (c, id) => c.entries.find(e => e.id === id);
const entryNum = e => Number(e.id.slice(1));
const eligible = c => c.entries.filter(e => !e.hidden && !e.out);
const playerIds = ctx => (ctx.players || []).map(p => p.id);
const activeIds = ctx => {
  const ids = playerIds(ctx);
  return ctx.online ? ids.filter(id => ctx.online.has(id)) : ids;
};
const normName = s => String(s || '').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ');

function setPhase(c, phase, now, ms) {
  c.phase = phase;
  c.phaseAt = now;
  c.endsAt = ms ? now + ms : null;
}

function reviewScore(c, e) {
  const r = c.review;
  if (!r) return 0;
  if (r.mode === 'rate') return r.scores?.[e.id]?.score ?? 0;
  if (r.mode === 'guess') return r.playerScores?.[e.authorId] ?? 0;
  return r.elo[e.id] ?? ELO_START;
}

function assignTopic(c, playerId) {
  if (c.config.review !== 'guess' || !c.config.topicRange) return null;
  c.assignments ||= {};
  if (c.assignments[playerId] != null) return c.assignments[playerId];
  const [from, to] = c.config.topicRange;
  const counts = {};
  for (let i = from; i < to; i++) counts[i] = 0;
  for (const t of Object.values(c.assignments)) if (t in counts) counts[t] += 1;
  const min = Math.min(...Object.values(counts));
  const pool = Object.keys(counts).map(Number).filter(t => counts[t] === min);
  const picked = pool[Math.floor(rngOn(c)() * pool.length)];
  c.assignments[playerId] = picked;
  return picked;
}

function rank(c, list) {
  const wins = c.review?.wins || {};
  return [...list].sort((a, b) =>
    reviewScore(c, b) - reviewScore(c, a) ||
    (wins[b.id] || 0) - (wins[a.id] || 0) ||
    entryNum(a) - entryNum(b));
}

// ---------- player actions ----------

function submit(c, plugin, playerId, payload, ctx, now) {
  if (c.phase !== 'collect') return fail('not_in_phase');
  const own = c.entries.filter(e => e.authorId === playerId && e.source === 'remote');
  const others = c.config.replaceOwn ? c.entries.filter(e => !own.includes(e)) : c.entries;
  const res = plugin.validate(payload, { config: c.config, entries: others, authorId: playerId });
  if (!res.ok) return res;
  const reveal = Boolean(payload?.reveal);
  if (c.config.replaceOwn && own.length) {
    own[0].payload = res.value;
    own[0].at = now;
    own[0].reveal = reveal;
    return ok({ entryId: own[0].id, replaced: true });
  }
  if (own.length >= c.config.maxPerPlayer) return fail('limit');
  const name = ctx.players.find(p => p.id === playerId)?.name ?? '';
  const assigned = assignTopic(c, playerId);
  const entry = {
    id: `e${++c.seq}`, authorId: playerId, authorName: name, source: 'remote',
    payload: res.value, at: now, reveal, hidden: false, out: false,
    meta: assigned != null ? { topic: assigned } : null,
  };
  c.entries.push(entry);
  return ok({ entryId: entry.id });
}

function rate(c, plugin, playerId, entryId, score, ctx, now) {
  const r = c.review;
  if (c.phase !== 'review' || r?.mode !== 'rate') return fail('not_in_phase');
  if (!r.tasks[playerId]?.includes(entryId)) return fail('not_assigned');
  const s = Number(score);
  if (!Number.isInteger(s) || s < 0 || s >= c.config.rateScale) return fail('bad_score');
  (r.ratings[playerId] ||= {})[entryId] = s;
  maybeAdvanceReview(c, plugin, ctx, now);
  return ok();
}

function duel(c, plugin, playerId, winnerId, ctx, now) {
  const r = c.review;
  if (c.phase !== 'review' || r?.mode !== 'duel') return fail('not_in_phase');
  const pair = r.tasks[playerId];
  if (!pair || !pair.includes(winnerId)) return fail('not_assigned');
  if (r.votes[playerId]) return fail('already_voted');
  const loserId = pair[0] === winnerId ? pair[1] : pair[0];
  r.votes[playerId] = winnerId;
  eloUpdate(r.elo, winnerId, loserId, c.config.eloK ?? 32);
  r.wins[winnerId] = (r.wins[winnerId] || 0) + 1;
  maybeAdvanceReview(c, plugin, ctx, now);
  return ok();
}

function guess(c, plugin, playerId, topic, ctx, now) {
  const r = c.review;
  if (c.phase !== 'review' || r?.mode !== 'guess') return fail('not_in_phase');
  const task = r.tasks[playerId];
  const pick = Number(topic);
  if (!task || !task.options.includes(pick)) return fail('not_assigned');
  if (r.votes[playerId] !== undefined) return fail('already_voted');
  r.votes[playerId] = pick;
  const entry = entryOf(c, task.entryId);
  if (entry && pick === entry.meta?.topic) {
    r.playerScores[playerId] = (r.playerScores[playerId] || 0) + 1;
    r.guessed[playerId] = (r.guessed[playerId] || 0) + 1;
    r.playerScores[entry.authorId] = (r.playerScores[entry.authorId] || 0) + 1;
    r.byAuthor[entry.id] = (r.byAuthor[entry.id] || 0) + 1;
  }
  maybeAdvanceReview(c, plugin, ctx, now);
  return ok();
}

function finalVote(c, plugin, playerId, entryId, ctx, now) {
  if (c.phase !== 'finale' || !c.finaleOpen) return fail('not_in_phase');
  if (!c.finalists.includes(entryId)) return fail('not_assigned');
  if (!c.config.allowSelfVote && entryOf(c, entryId).authorId === playerId) return fail('own_entry');
  c.finalVotes[playerId] = entryId;
  if (finaleDone(c, ctx)) startReveal(c, now);
  return ok();
}

function finaleDone(c, ctx) {
  const active = activeIds(ctx);
  return active.length > 0 && active.every(id => c.finalVotes[id] || ownsAllFinalists(c, id));
}

function ownsAllFinalists(c, playerId) {
  return !c.config.allowSelfVote && c.finalists.every(id => entryOf(c, id).authorId === playerId);
}

// ---------- phase transitions ----------

// Entries sent in advance (form import) get matched to a registered player
// by name, so that player is not asked to rate their own joke.
function linkImports(c, ctx) {
  const byName = new Map((ctx.players || []).map(p => [normName(p.name), p.id]));
  for (const e of c.entries) {
    if (e.source !== 'import') continue;
    const id = byName.get(normName(e.authorName));
    if (id) e.authorId = id;
  }
}

function startReview(c, plugin, ctx, now) {
  for (const e of c.entries) {
    if (plugin.acceptAtClose && !plugin.acceptAtClose(e, c.config)) e.out = true;
  }
  linkImports(c, ctx);
  const list = eligible(c);
  if (list.length < 2) {
    c.review = null;
    return startFinale(c, plugin, ctx, now);
  }
  const rnd = rngOn(c);
  if (c.config.review === 'rate') {
    c.review = {
      mode: 'rate',
      tasks: assignRatings(list, playerIds(ctx), c.config.ratePerPlayer, rnd),
      ratings: {},
    };
    setPhase(c, 'review', now, c.config.reviewMs);
    return ok();
  }
  if (c.config.review === 'guess') {
    c.review = {
      mode: 'guess',
      round: 1,
      rounds: c.config.rounds ?? Math.min(3, Math.max(1, list.length - 1)),
      shows: {},
      seen: {},
      playerScores: {},
      guessed: {},
      byAuthor: {},
      tasks: {},
      votes: {},
    };
    setPhase(c, 'review', now, null);
    return startGuessRound(c, plugin, ctx, now);
  }
  c.review = {
    mode: 'duel',
    round: 1,
    rounds: c.config.rounds ?? duelRounds(playerIds(ctx).length),
    shows: {},
    met: {},
    elo: Object.fromEntries(list.map(e => [e.id, ELO_START])),
    wins: {},
    tasks: {},
    votes: {},
  };
  setPhase(c, 'review', now, null);
  return startDuelRound(c, plugin, ctx, now);
}

function startGuessRound(c, plugin, ctx, now) {
  const r = c.review;
  r.tasks = guessRound(eligible(c), playerIds(ctx), c.config.topicRange, r, rngOn(c));
  r.votes = {};
  if (!Object.keys(r.tasks).length) return startGuessReveal(c, now);
  c.endsAt = now + (c.config.roundMs || 12_000);
  return ok();
}

function startGuessReveal(c, now) {
  const r = c.review || {};
  const scores = r.playerScores || {};
  const hits = r.byAuthor || {};
  const pool = eligible(c);
  const ranked = [...pool].sort((a, b) =>
    (scores[b.authorId] || 0) - (scores[a.authorId] || 0) ||
    (hits[b.id] || 0) - (hits[a.id] || 0) ||
    entryNum(a) - entryNum(b));
  c.finalists = ranked.slice(0, 10).map(e => e.id);
  c.results = ranked.slice(0, 10).map(e => ({ id: e.id, votes: scores[e.authorId] || 0 }));
  const top = ranked[0];
  const reveal = top && (c.config.revealAuthor === 'always' ||
    (c.config.revealAuthor === 'opt_in' && top.reveal));
  c.winner = top ? { id: top.id, votes: scores[top.authorId] || 0, authorName: reveal ? top.authorName : null } : null;
  c.finaleOpen = false;
  setPhase(c, 'reveal', now, null);
  return ok();
}

function startDuelRound(c, plugin, ctx, now) {
  const r = c.review;
  r.tasks = pairRound(eligible(c), playerIds(ctx), r, rngOn(c));
  r.votes = {};
  if (!Object.keys(r.tasks).length) return startFinale(c, plugin, ctx, now);
  c.endsAt = now + c.config.roundMs;
  return ok();
}

function reviewDone(c, ctx) {
  const r = c.review;
  const active = activeIds(ctx).filter(id => (r.mode === 'guess' ? Boolean(r.tasks[id]) : Boolean(r.tasks[id]?.length)));
  if (!active.length) return false;
  if (r.mode === 'rate') {
    return active.every(id => r.tasks[id].every(e => r.ratings[id]?.[e] !== undefined));
  }
  if (r.mode === 'guess') {
    return active.every(id => r.votes[id] !== undefined);
  }
  return active.every(id => r.votes[id]);
}

function maybeAdvanceReview(c, plugin, ctx, now) {
  if (reviewDone(c, ctx)) advanceReview(c, plugin, ctx, now);
}

function advanceReview(c, plugin, ctx, now) {
  const r = c.review;
  if (r?.mode === 'guess') {
    if (r.round < r.rounds) {
      r.round += 1;
      return startGuessRound(c, plugin, ctx, now);
    }
    return startGuessReveal(c, now);
  }
  if (r?.mode === 'duel' && r.round < r.rounds) {
    r.round += 1;
    return startDuelRound(c, plugin, ctx, now);
  }
  return startFinale(c, plugin, ctx, now);
}

function startFinale(c, plugin, ctx, now) {
  const r = c.review;
  if (r?.mode === 'rate') r.scores = ratingScores(eligible(c), r.ratings);
  const list = eligible(c);
  const n = plugin.finalistCount(list.length, playerIds(ctx).length, c.config);
  c.finalists = rank(c, list).slice(0, n).map(e => e.id);
  c.finalVotes = {};
  if (c.finalists.length <= 1) return startReveal(c, now);
  c.finaleOpen = Boolean(c.config.finaleAutoOpen);
  setPhase(c, 'finale', now, c.finaleOpen ? c.config.finaleMs : null);
  return ok();
}

function openVote(c, now) {
  if (c.phase !== 'finale' || c.finaleOpen) return fail('not_in_phase');
  c.finaleOpen = true;
  c.endsAt = c.config.finaleMs ? now + c.config.finaleMs : null;
  return ok();
}

function startReveal(c, now) {
  const counts = {};
  for (const id of Object.values(c.finalVotes)) counts[id] = (counts[id] || 0) + 1;
  const pool = c.finalists.map(id => entryOf(c, id)).filter(e => e && !e.hidden);
  const ranked = [...pool].sort((a, b) =>
    (counts[b.id] || 0) - (counts[a.id] || 0) ||
    reviewScore(c, b) - reviewScore(c, a) ||
    entryNum(a) - entryNum(b));
  c.results = ranked.map(e => ({ id: e.id, votes: counts[e.id] || 0 }));
  const top = ranked[0];
  const reveal = top && (c.config.revealAuthor === 'always' ||
    (c.config.revealAuthor === 'opt_in' && top.reveal));
  c.winner = top ? { id: top.id, votes: counts[top.id] || 0, authorName: reveal ? top.authorName : null } : null;
  c.finaleOpen = false;
  setPhase(c, 'reveal', now, null);
  return ok();
}

// A player who joins in the middle of the review gets a task right away
// instead of waiting for the next stage.
export function admit(c, playerId) {
  if (c.phase === 'ready' || c.phase === 'collect') {
    assignTopic(c, playerId);
    return;
  }
  const r = c.review;
  if (c.phase !== 'review' || !r) return;
  if (r.mode === 'guess') {
    if (!r.tasks[playerId]) Object.assign(r.tasks, guessRound(eligible(c), [playerId], c.config.topicRange, r, rngOn(c)));
    return;
  }
  if (r.tasks[playerId]?.length) return;
  const list = eligible(c);
  if (r.mode === 'duel') Object.assign(r.tasks, pairRound(list, [playerId], r, rngOn(c)));
  else Object.assign(r.tasks, assignRatings(list, [playerId], c.config.ratePerPlayer, rngOn(c)));
}

// ---------- host actions ----------

function hostAct(c, plugin, action, ctx, now) {
  switch (action.type) {
    case 'open':
      if (c.phase !== 'ready') return fail('not_in_phase');
      for (const id of playerIds(ctx)) assignTopic(c, id);
      setPhase(c, 'collect', now, c.config.collectMs);
      return ok();
    case 'close':
      if (c.phase !== 'collect') return fail('not_in_phase');
      return startReview(c, plugin, ctx, now);
    case 'next': return next(c, plugin, ctx, now);
    case 'open_vote': return openVote(c, now);
    case 'extend':
      if (!c.endsAt) return fail('no_timer');
      c.endsAt += Math.max(0, Number(action.ms) || 0);
      return ok();
    case 'skip': return skip(c, plugin, action.entryId, ctx, now);
    case 'import': return importEntries(c, plugin, action.items, now);
    case 'tick': return tick(c, plugin, ctx, now);
    case 'finish':
      setPhase(c, 'done', now, null);
      return ok();
    default: return fail('unknown_action');
  }
}

function next(c, plugin, ctx, now) {
  switch (c.phase) {
    case 'ready': return hostAct(c, plugin, { type: 'open' }, ctx, now);
    case 'collect': return startReview(c, plugin, ctx, now);
    case 'review': return advanceReview(c, plugin, ctx, now);
    case 'finale': return c.finaleOpen ? startReveal(c, now) : openVote(c, now);
    case 'reveal': setPhase(c, 'done', now, null); return ok();
    default: return fail('not_in_phase');
  }
}

// The host page calls this a few times a second. Collect gets a short grace
// period so the last draft sent at the buzzer still counts.
function tick(c, plugin, ctx, now) {
  // The last player everyone waited for may have gone offline.
  if (c.phase === 'review' && c.review && reviewDone(c, ctx)) return advanceReview(c, plugin, ctx, now);
  if (c.phase === 'finale' && c.finaleOpen && finaleDone(c, ctx)) return startReveal(c, now);
  if (!c.endsAt) return { ok: true, changed: false };
  const grace = c.phase === 'collect' ? (c.config.graceMs ?? 1500) : 0;
  if (now < c.endsAt + grace) return { ok: true, changed: false };
  return next(c, plugin, ctx, now);
}

function skip(c, plugin, entryId, ctx, now) {
  const e = entryOf(c, entryId);
  if (!e) return fail('not_found');
  e.hidden = true;
  if (c.phase === 'finale' && c.finalists.includes(entryId)) {
    c.finalists = c.finalists.filter(id => id !== entryId);
    for (const [voter, id] of Object.entries(c.finalVotes)) if (id === entryId) delete c.finalVotes[voter];
    if (!c.finaleOpen) {
      const backup = rank(c, eligible(c)).find(x => !c.finalists.includes(x.id));
      if (backup) c.finalists.push(backup.id);
    }
  }
  if (c.phase === 'reveal' && c.winner?.id === entryId) startReveal(c, now);
  return ok();
}

function importEntries(c, plugin, items = [], now) {
  if (c.phase !== 'ready' && c.phase !== 'collect') return fail('not_in_phase');
  let added = 0;
  const rejected = [];
  for (const item of items) {
    const res = plugin.validate(item.payload, { config: c.config, entries: c.entries, authorId: null });
    if (!res.ok) {
      rejected.push({ authorName: item.authorName, error: res.error });
      continue;
    }
    const name = String(item.authorName || '').trim().slice(0, 60);
    c.entries.push({
      id: `e${++c.seq}`, authorId: `import:${normName(name) || c.seq}`, authorName: name,
      source: 'import', payload: res.value, at: now, reveal: true, hidden: false, out: false,
      meta: item.meta || null,
    });
    added += 1;
  }
  return ok({ added, rejected });
}

// ---------- views ----------
// Nothing below may expose who wrote what before the reveal: the host screen
// is shared in the call, and snapshots reach every remote.

const pub = e => ({ id: e.id, ...e.payload });

// Goes into every game snapshot: keep it tiny (budget 200 bytes).
export function publicView(c) {
  const r = c.review;
  let done;
  if (c.phase === 'review' && r?.mode === 'rate') {
    done = Object.keys(r.tasks).filter(id => r.tasks[id].every(e => r.ratings[id]?.[e] !== undefined)).length;
  } else if (c.phase === 'review' && (r?.mode === 'duel' || r?.mode === 'guess')) {
    done = Object.keys(r.votes).length;
  } else if (c.phase === 'finale') {
    done = Object.keys(c.finalVotes).length;
  }
  return {
    id: c.id,
    phase: c.phase,
    endsAt: c.endsAt,
    n: c.entries.filter(e => !e.hidden).length,
    ...(c.config.topic != null ? { topic: c.config.topic } : {}),
    ...(c.config.grid && c.config.grid !== 16 ? { grid: c.config.grid } : {}),
    ...(c.config.review === 'guess' ? { review: 'guess' } : {}),
    ...(c.phase === 'review' && (r?.mode === 'duel' || r?.mode === 'guess') ? { round: r.round, rounds: r.rounds } : {}),
    ...(done !== undefined ? { done } : {}),
    ...(c.finaleOpen ? { open: true } : {}),
    // The contest runs beside the film and does not take the stage yet.
    ...(c.config.background && c.phase === 'collect' ? { bg: true } : {}),
  };
}

// Sent to one player only: their own entries while collecting, then their
// current task.
export function playerView(c, playerId) {
  const view = {};
  if (c.phase === 'ready' || c.phase === 'collect') {
    view.mine = c.entries.filter(e => e.authorId === playerId && !e.hidden).map(pub);
    if (c.config.review === 'guess') {
      const assigned = assignTopic(c, playerId);
      if (assigned != null) view.topic = assigned;
    }
  }
  const r = c.review;
  if (c.phase === 'review' && r) {
    if (r.mode === 'guess') {
      const t = r.tasks[playerId];
      if (t) {
        view.task = {
          round: r.round,
          entry: pub(entryOf(c, t.entryId)),
          options: t.options,
          voted: r.votes[playerId] ?? null,
        };
      }
    } else {
      const ids = r.tasks[playerId] || [];
      if (r.mode === 'rate') {
        view.task = { items: ids.map(id => pub(entryOf(c, id))), rated: r.ratings[playerId] || {} };
      } else {
        view.task = { round: r.round, pair: ids.map(id => pub(entryOf(c, id))), voted: r.votes[playerId] || null };
      }
    }
  }
  if (c.phase === 'finale') view.finalVote = c.finalVotes[playerId] || null;
  return view;
}

// Same for every player; send once per phase change. `players` adds the
// winner's team to the reveal; no earlier phase carries it.
export function sharedView(c, players = []) {
  if (c.phase === 'finale') {
    return { finalists: c.finalists.map(id => pub(entryOf(c, id))), open: c.finaleOpen };
  }
  if (c.phase === 'reveal' || c.phase === 'done') {
    const w = c.winner && entryOf(c, c.winner.id);
    const team = c.winner?.authorName ? players.find(p => p.id === w.authorId)?.team : null;
    const topicOf = e => (e?.meta?.topic != null ? { topic: e.meta.topic } : {});
    return {
      results: c.results.map(x => { const e = entryOf(c, x.id); return { ...pub(e), ...topicOf(e), votes: x.votes }; }),
      winner: w ? { ...pub(w), ...topicOf(w), votes: c.winner.votes, authorName: c.winner.authorName, ...(team != null ? { team } : {}) } : null,
    };
  }
  return {};
}

// For the host page itself (no network). Still anonymous until the reveal,
// because the host screen is what the call sees.
export function hostView(c, players = []) {
  const ranked = c.review ? rank(c, eligible(c)) : [];
  const counts = {};
  for (const id of Object.values(c.finalVotes)) counts[id] = (counts[id] || 0) + 1;
  return {
    ...publicView(c),
    ...sharedView(c, players),
    entries: c.entries.filter(e => !e.hidden).map(e => ({ ...pub(e), source: e.source, out: e.out || undefined, meta: e.meta || undefined })),
    ranking: ranked.map(e => ({ id: e.id, score: Math.round(reviewScore(c, e) * 100) / 100 })),
    finalists: c.finalists.map(id => ({ ...pub(entryOf(c, id)), votes: counts[id] || 0 })),
  };
}
