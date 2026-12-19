// In-memory network for bridge + remote client tests and the dev harness:
// fake clock and timers, JSON copies on every hop (like a real wire),
// per-player byte and message counters.

import { createHostBridge } from '../core/host-bridge.mjs';
import { createRemoteClient } from '../core/remote-client.mjs';

export function fakeTime(start = 0) {
  let now = start;
  let seq = 0;
  const queue = new Map();
  const add = (fn, ms, every = 0) => {
    const id = ++seq;
    queue.set(id, { at: now + Math.max(0, ms), fn, every });
    return id;
  };
  return {
    now: () => now,
    timers: {
      setTimeout: (fn, ms) => add(fn, ms),
      clearTimeout: id => queue.delete(id),
      setInterval: (fn, ms) => add(fn, ms, ms),
      clearInterval: id => queue.delete(id),
    },
    async advance(ms) {
      const end = now + ms;
      for (;;) {
        let next = null;
        for (const [id, t] of queue) if (t.at <= end && (!next || t.at < next[1].at)) next = [id, t];
        if (!next) break;
        const [id, t] = next;
        now = t.at;
        if (t.every) t.at += t.every; else queue.delete(id);
        t.fn();
        await settle();
      }
      now = end;
      await settle();
    },
  };
}

export const settle = () => new Promise(resolve =>
  (typeof setImmediate === 'function' ? setImmediate : fn => setTimeout(fn, 0))(resolve));

const wire = value => JSON.parse(JSON.stringify(value));
const size = value => new TextEncoder().encode(JSON.stringify(value)).length;

export function simulate({ plugin, contest, players, time, onlineSet = null }) {
  const stats = new Map(players.map(p => [p.id, { bytes: 0, messages: 0, requests: 0 }]));
  const clients = new Map();
  const deliver = (id, msg) => {
    const st = stats.get(id);
    st.bytes += size(msg);
    st.messages += 1;
    if (onlineSet && !onlineSet.has(id)) return;
    clients.get(id)?.receive(wire(msg));
  };
  let publishes = 0;
  const bridge = createHostBridge({
    plugin, contest,
    players: () => players,
    online: () => onlineSet,
    send: deliver,
    broadcast: msg => players.forEach(p => deliver(p.id, msg)),
    publish: pub => {
      publishes += 1;
      players.forEach(p => {
        stats.get(p.id).bytes += size({ contest: pub });
        stats.get(p.id).messages += 1;
        if (!onlineSet || onlineSet.has(p.id)) clients.get(p.id)?.setPublic(wire(pub));
      });
    },
    clock: time.now,
    timers: time.timers,
  });
  for (const p of players) {
    clients.set(p.id, createRemoteClient({
      clock: time.now,
      timers: time.timers,
      request: async msg => {
        if (onlineSet && !onlineSet.has(p.id)) throw new Error('offline');
        stats.get(p.id).requests += 1;
        stats.get(p.id).bytes += size(msg);
        await settle();
        return wire(bridge.playerAction(p.id, wire(msg).action));
      },
    }));
  }
  return { bridge, clients, stats, publishes: () => publishes };
}
