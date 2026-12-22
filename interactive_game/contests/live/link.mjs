// Contest ↔ BrowserRoom, without any DOM. The contest lives in
// room.state.contest = { key, data, pub }: it is saved with the game, and the
// game snapshot carries `pub` (engine.mjs). Removing it ends the contest.

import { createContest, hostView } from '../core/contest-core.mjs?v=ny44';
import { createHostBridge } from '../core/host-bridge.mjs?v=ny44';
import { themeConfig } from '../core/theme.mjs?v=ny44';
import { PLUGINS, theme } from './rules.mjs?v=ny44';

const RESUME_MS = 8000;       // remotes need a moment to come back after a host reload

export function connectContest(room, kind = null, { clock = Date.now, timers = globalThis } = {}) {
  const resumed = Boolean(room.state.contest);
  const now = clock();
  if (!resumed) {
    const config = { ...themeConfig(theme, kind) };
    if (kind === 'pixel') config.topic = now % theme.pixel.prompts.length;
    room.state.contest = { key: now.toString(36), data: createContest(PLUGINS[kind], { seed: now, now, config }), pub: null };
  }
  const saved = room.state.contest;
  const { key, data } = saved;
  if (resumed && data.endsAt) data.endsAt = Math.max(data.endsAt, now + RESUME_MS);

  const bridge = createHostBridge({
    plugin: PLUGINS[data.id],
    contest: data,
    players: () => room.state.players,
    online: () => (resumed && clock() < now + RESUME_MS ? null : room.online()),
    send: (id, msg) => room.sendTo(id, { ...msg, key }),
    broadcast: msg => room.sendAll({ ...msg, key }),
    publish: pub => { saved.pub = { ...pub, key }; room.publish(); },
    publishEveryMs: 1000,       // counters only; stages and rounds are published at once
    clock,
    timers,
  });
  room.contest = bridge;
  if (resumed) bridge.flush();
  bridge.start();

  return {
    key,
    kind: data.id,
    bridge,
    view: () => hostView(data, room.state.players),
    // The contest leaves the game state, and everyone returns to the game.
    end() {
      this.detach();
      if (room.state.contest !== saved) return;
      delete room.state.contest;
      room.publish();
    },
    detach() {
      bridge.stop();
      if (room.contest === bridge) room.contest = null;
    },
  };
}
