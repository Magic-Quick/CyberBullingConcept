// Review maths shared by every contest: balanced rating tasks, Bayesian
// rating scores, Elo duels with even exposure, and the duel round table.
// Duel rules follow SpriteBox "Pixel Battle" (MIT, github.com/ibimspumo/SpriteBox):
// Elo K=32 from 1000, each entry shown about equally, no repeated pairs,
// rounds by player count.

import { shuffle } from './rng.mjs?v=px18';

export const ELO_START = 1000;

// Every player gets `perPlayer` entries that are not their own; entries are
// handed out least-assigned first, so each one collects about the same
// number of ratings.
export function assignRatings(entries, playerIds, perPlayer, rnd) {
  const count = new Map(entries.map(e => [e.id, 0]));
  const tasks = {};
  for (const playerId of shuffle(playerIds, rnd)) {
    const pool = shuffle(entries.filter(e => e.authorId !== playerId), rnd)
      .sort((a, b) => count.get(a.id) - count.get(b.id));
    const picked = pool.slice(0, Math.min(perPlayer, pool.length));
    for (const e of picked) count.set(e.id, count.get(e.id) + 1);
    if (picked.length) tasks[playerId] = picked.map(e => e.id);
  }
  return tasks;
}

// Bayesian average: entries with few ratings are pulled toward the mean of
// all ratings, so one lucky top mark does not beat steady good marks.
export function ratingScores(entries, ratings, weight = 2) {
  const sums = {};
  const counts = {};
  let total = 0;
  let n = 0;
  for (const perPlayer of Object.values(ratings)) {
    for (const [id, score] of Object.entries(perPlayer)) {
      sums[id] = (sums[id] || 0) + score;
      counts[id] = (counts[id] || 0) + 1;
      total += score;
      n += 1;
    }
  }
  const mean = n ? total / n : 0;
  return Object.fromEntries(entries.map(e => {
    const k = counts[e.id] || 0;
    const sum = sums[e.id] || 0;
    return [e.id, { n: k, sum, score: (sum + weight * mean) / (k + weight) }];
  }));
}

export function duelRounds(playerCount) {
  if (playerCount <= 10) return 3;
  if (playerCount <= 20) return 4;
  if (playerCount <= 30) return 5;
  if (playerCount <= 50) return 6;
  return 7;
}

const pairKey = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);

// One pair per player for this round. `state.shows` and `state.met` carry
// over between rounds to keep exposure even and avoid repeated pairs.
export function pairRound(entries, playerIds, state, rnd) {
  const { shows, met } = state;
  const tasks = {};
  for (const playerId of shuffle(playerIds, rnd)) {
    const pool = shuffle(entries.filter(e => e.authorId !== playerId), rnd)
      .sort((a, b) => (shows[a.id] || 0) - (shows[b.id] || 0));
    if (pool.length < 2) continue;
    const a = pool[0];
    const b = pool.slice(1).find(e => !met[pairKey(a.id, e.id)]) || pool[1];
    shows[a.id] = (shows[a.id] || 0) + 1;
    shows[b.id] = (shows[b.id] || 0) + 1;
    met[pairKey(a.id, b.id)] = true;
    tasks[playerId] = rnd() < 0.5 ? [a.id, b.id] : [b.id, a.id];
  }
  return tasks;
}

export function eloUpdate(elo, winnerId, loserId, k = 32) {
  const rw = elo[winnerId] ?? ELO_START;
  const rl = elo[loserId] ?? ELO_START;
  const expected = 1 / (1 + 10 ** ((rl - rw) / 400));
  const delta = k * (1 - expected);
  elo[winnerId] = rw + delta;
  elo[loserId] = rl - delta;
}

// One foreign drawing per player + 3 topic options (1 true + 2 distractors).
export function guessRound(entries, playerIds, topicRange, state, rnd) {
  const { shows, seen } = state;
  const [from, to] = topicRange || [0, 3];
  const allTopics = [];
  for (let i = from; i < to; i++) allTopics.push(i);
  const tasks = {};
  for (const playerId of shuffle(playerIds, rnd)) {
    const already = seen[playerId] || (seen[playerId] = {});
    const foreign = entries.filter(e => e.authorId !== playerId);
    if (!foreign.length) continue;
    const fresh = foreign.filter(e => !already[e.id]);
    const pool = shuffle(fresh.length ? fresh : foreign, rnd)
      .sort((a, b) => (shows[a.id] || 0) - (shows[b.id] || 0));
    const entry = pool[0];
    shows[entry.id] = (shows[entry.id] || 0) + 1;
    already[entry.id] = true;
    const answer = entry.meta?.topic ?? from;
    const distractors = shuffle(allTopics.filter(t => t !== answer), rnd).slice(0, 2);
    tasks[playerId] = { entryId: entry.id, options: shuffle([answer, ...distractors], rnd) };
  }
  return tasks;
}
