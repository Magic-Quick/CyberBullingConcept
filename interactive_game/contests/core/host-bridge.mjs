// Host-side bridge between a contest and whatever carries messages
// (BrowserRoom over the Cloudflare relay or PeerJS, or server.mjs later).
// It keeps the network budget from issue #8:
//   - the tiny publicView goes into the game snapshot, throttled;
//   - a player's task is sent to that player only, and only when the task
//     itself changes (new phase or round), not on every vote;
//   - the shared view (finalists, results) is broadcast once per change;
//   - an action's reply carries only that player's progress.
//
// Transport callbacks:
//   players()          → [{ id, name, team? }] registered players
//   online()           → Set of connected player ids, or null if unknown
//   send(id, msg)      → message to one player
//   broadcast(msg)     → message to every player
//   publish(pub)       → put pub into the game snapshot and publish it

import { act, admit, publicView, playerView, sharedView } from './contest-core.mjs?v=px19';

export function createHostBridge({
  plugin, contest, players, online = () => null, send, broadcast, publish,
  clock = Date.now, timers = globalThis, publishEveryMs = 250, tickEveryMs = 250,
}) {
  const sentTask = new Map();
  let sharedKey = '';
  let pubKey = '';
  let pubMarks = '';
  let lastPublishAt = -Infinity;
  let publishTimer = null;
  let tickTimer = null;

  const ctx = () => ({ now: clock(), players: players(), online: online() || undefined });

  function taskKey(view) {
    const t = view.task;
    return JSON.stringify([contest.phase, view.topic ?? null, t?.round ?? null, t?.entry?.id ?? null, (t?.items || t?.pair || []).map(x => x.id)]);
  }

  // Phase, round and the vote opening are published at once; counters
  // ("12 of 40 voted") are coalesced to a few updates per second.
  function publishNow() {
    if (publishTimer) { timers.clearTimeout(publishTimer); publishTimer = null; }
    lastPublishAt = clock();
    publish(publicView(contest));
  }

  function schedulePublish(pub) {
    const key = JSON.stringify(pub);
    if (key === pubKey) return;
    pubKey = key;
    const marks = JSON.stringify([pub.phase, pub.round, pub.open, pub.endsAt]);
    if (marks !== pubMarks || clock() - lastPublishAt >= publishEveryMs) {
      pubMarks = marks;
      publishNow();
    } else if (!publishTimer) {
      publishTimer = timers.setTimeout(() => { publishTimer = null; publishNow(); },
        Math.max(0, publishEveryMs - (clock() - lastPublishAt)));
    }
  }

  // Data first (shared view, tasks), then the phase change in the snapshot,
  // so a remote never shows a new phase without its content.
  function flush(force = null) {
    const shared = sharedView(contest, players());
    const key = JSON.stringify([contest.phase, { ...shared, open: undefined }]);
    if (key !== sharedKey) {
      sharedKey = key;
      if (Object.keys(shared).length) broadcast({ type: 'contest_shared', view: shared });
    }

    for (const p of players()) {
      const view = playerView(contest, p.id);
      const k = taskKey(view);
      if (force === p.id || sentTask.get(p.id) !== k) {
        sentTask.set(p.id, k);
        send(p.id, { type: 'contest_task', view });
      }
    }

    schedulePublish(publicView(contest));
  }

  function progressOf(playerId) {
    const v = playerView(contest, playerId);
    return { mine: v.mine, rated: v.task?.rated, voted: v.task?.voted, finalVote: v.finalVote };
  }

  return {
    contest,

    playerAction(playerId, action) {
      const res = act(contest, plugin, { role: 'player', id: playerId }, action, ctx());
      if (!res.ok) return res;
      flush();
      return { ...res, progress: progressOf(playerId) };
    },

    hostAction(action) {
      const res = act(contest, plugin, { role: 'host' }, action, ctx());
      if (res.ok) flush();
      return res;
    },

    tick() {
      const res = act(contest, plugin, { role: 'host' }, { type: 'tick' }, ctx());
      if (res.changed) flush();
      return res;
    },

    // A player (re)connected: send everything they need, whatever was sent before.
    reconnect(playerId) {
      admit(contest, playerId);
      const shared = sharedView(contest, players());
      if (Object.keys(shared).length) send(playerId, { type: 'contest_shared', view: shared });
      flush(playerId);
    },

    // After a host reload nobody has been served by this bridge yet.
    flush: () => flush(),

    start() {
      if (!tickTimer) tickTimer = timers.setInterval(() => this.tick(), tickEveryMs);
      publishNow();
    },

    stop() {
      if (tickTimer) timers.clearInterval(tickTimer);
      if (publishTimer) timers.clearTimeout(publishTimer);
      tickTimer = null;
      publishTimer = null;
    },
  };
}
