// Contest ↔ BrowserRoom, without any DOM. The contest lives in
// room.state.contest = { key, data, pub }: it is saved with the game, and the
// game snapshot carries `pub` (engine.mjs). Removing it ends the contest.

import { createContest, hostView } from '../core/contest-core.mjs?v=px17';
import { createHostBridge } from '../core/host-bridge.mjs?v=px17';
import { themeConfig, levelOf } from '../core/theme.mjs?v=px17';
import { forgetContest, recordContest } from '../../shared/history.mjs?v=oscar137';
import { PLUGINS, theme } from './rules.mjs?v=px17';

const RESUME_MS = 8000;       // remotes need a moment to come back after a host reload

// A random topic of the level, with the grid, mode and time the level gives.
function pixelConfig(n, at) {
  const level = theme.pixel.levels?.[n] ?? levelOf(theme, 0);
  const { topics: [from, to], collectMs, grid, minPixels, review, roundMs, rounds } = level;
  return {
    ...themeConfig(theme, 'pixel'),
    topic: from + at % (to - from),
    ...(collectMs ? { collectMs } : {}),
    ...(grid ? { grid } : {}),
    ...(minPixels ? { minPixels } : {}),
    ...(review ? { review } : {}),
    ...(review === 'guess' ? { topicRange: [from, to] } : {}),
    ...(roundMs ? { roundMs } : {}),
    ...(rounds ? { rounds } : {}),
  };
}

export function connectContest(room, kind = null, { clock = Date.now, timers = globalThis, autoPixel = false } = {}) {
  const resumed = Boolean(room.state.contest);
  const now = clock();
  if (!resumed) {
    const config = kind === 'pixel' ? pixelConfig(0, now) : themeConfig(theme, kind);
    room.state.contest = { key: now.toString(36), data: createContest(PLUGINS[kind], { seed: now, now, config }), pub: null };
  }
  const saved = room.state.contest;
  const { key, data } = saved;
  // Without teams the winner has a name only.
  const players = () => (room.state.teamCount === 1 ? room.state.players.map(p => ({ ...p, team: null })) : room.state.players);
  if (resumed && data.endsAt) data.endsAt = Math.max(data.endsAt, now + RESUME_MS);

  const bridge = createHostBridge({
    plugin: PLUGINS[data.id],
    contest: data,
    players,
    online: () => (resumed && clock() < now + RESUME_MS ? null : room.online()),
    send: (id, msg) => room.sendTo(id, { ...msg, key }),
    broadcast: msg => room.sendAll({ ...msg, key }),
    publish: pub => {
      saved.pub = { ...pub, key };
      if (pub.phase === 'reveal') recordContest(room.state, key, hostView(data, players()), theme[data.id].prompts?.[data.config.topic]?.text);
      room.publish();
    },
    publishEveryMs: 1000,       // counters only; stages and rounds are published at once
    clock,
    timers,
  });
  room.contest = bridge;
  if (!resumed && autoPixel && kind === 'pixel') {
    saved.autoPixel = true;
    bridge.hostAction({ type: 'open' });
  }
  if (resumed) bridge.flush();
  bridge.start();

  return {
    key,
    kind: data.id,
    bridge,
    view: () => hostView(data, players()),
    // The contest leaves the game state, and everyone returns to the game.
    end() {
      this.detach();
      if (room.state.contest !== saved) return;
      delete room.state.contest;
      room.publish();
    },
    get hasNextLevel() { return data.id === 'pixel' && !levelOf(theme, data.config.topic).last; },
    // The next level is a new contest that opens at once; the winner of this one stays in the history.
    nextLevel() {
      this.detach();
      if (room.state.contest !== saved) return;
      const at = clock();
      const next = createContest(PLUGINS.pixel, { seed: at, now: at, config: pixelConfig(levelOf(theme, data.config.topic).n + 1, at) });
      room.state.contest = { key: at.toString(36), data: next, pub: null };
    },
    // The same contest from the start, on the same topic. The caller connects
    // again; the new key makes every remote drop its old work.
    restart() {
      this.detach();
      if (room.state.contest !== saved) return;
      forgetContest(room.state, key);
      const at = clock();
      room.state.contest = { key: at.toString(36), data: createContest(PLUGINS[data.id], { seed: at, now: at, config: data.config }), pub: null };
    },
    detach() {
      bridge.stop();
      if (room.contest === bridge) room.contest = null;
    },
  };
}
