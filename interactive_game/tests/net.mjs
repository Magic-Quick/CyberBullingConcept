// The whole connection in one process: the real cloud/worker.mjs, BrowserRoom and
// relay client over an in-memory WebSocket that can go silent, as a phone does
// when it changes networks. Time is mocked; no real address is ever opened.
import fs from 'node:fs';
import { mock } from 'node:test';

let latency = 20;                    // one way, ms
const CLOSE_TIMEOUT_MS = 60_000;     // how long a browser waits for a close reply from a dead network

class ServerSocket {
  constructor() { this.readyState = 1; this.tags = []; }
  accept() {}
  serializeAttachment(value) { this.attachment = structuredClone(value); }
  deserializeAttachment() { return this.attachment; }
  send(data) { this.reach(client => client.receive(data)); }
  close(code = 1000) {
    if (this.readyState > 1) return;
    this.readyState = 2;
    this.reach(client => client.finish(code));
  }
  // The worker talks before the client has its socket: those words wait.
  reach(fn) { if (this.client) later(this.client, () => fn(this.client)); else (this.waiting ??= []).push(fn); }
  meet(client) { this.client = client; for (const fn of this.waiting ?? []) this.reach(fn); }
}
const later = (client, fn) => setTimeout(() => { if (!client.dead) fn(); }, latency);

globalThis.WebSocketPair = class { constructor() { this[0] = { server: this[1] = new ServerSocket() }; } };
const NodeResponse = globalThis.Response;
globalThis.Response = class { constructor(body, init = {}) { if (!init.webSocket) return new NodeResponse(body, init); Object.assign(this, init); } };

const source = fs.readFileSync(new URL('../cloud/worker.mjs', import.meta.url), 'utf8')
  .replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(ctx) { this.ctx = ctx; } }');
const { default: entry, GameRoom } = await import('data:text/javascript,' + encodeURIComponent(source));

export const settle = async () => { for (let i = 0; i < 3; i++) await new Promise(resolve => setImmediate(resolve)); };

// ignoreTab: the server published before ny45 knows nothing about ?tab=.
export function openNet({ ignoreTab = false } = {}) {
  const server = [];
  latency = 20;
  const net = {
    clients: [], refuse: false,
    room: new GameRoom({
      getWebSockets: tag => server.filter(s => s.readyState <= 2 && (!tag || s.tags.includes(tag))),
      acceptWebSocket: (s, tags) => { s.tags = tags; server.push(s); },
    }),
    server,
    slow(ms) { latency = ms; },
    open: path => net.clients.filter(c => c.path.startsWith(path) && c.readyState === 1),
    async advance(ms) {
      for (let left = ms; left > 0; left -= 10) { mock.timers.tick(Math.min(10, left)); await settle(); }
    },
    async until(what, check, ms = 60_000) {
      const from = Date.now();
      while (!check()) {
        if (Date.now() - from > ms) throw new Error('не дождались: ' + what);
        await net.advance(50);
      }
      return Date.now() - from;
    },
  };

  function gone(s) {
    s.readyState = 3;
    const i = server.indexOf(s);
    if (i < 0) return;
    server.splice(i, 1);
    net.room.webSocketClose(s);
  }

  globalThis.WebSocket = class {
    constructor(url) {
      const { pathname, search } = new URL(url);
      Object.assign(this, { path: pathname + search, readyState: 0, dead: false });
      net.clients.push(this);
      if (net.refuse) return void setTimeout(() => this.finish(1006), latency);
      later(this, async () => {
        const res = await entry.fetch(
          { url: 'https://relay' + pathname + (ignoreTab ? '' : search), headers: new Headers({ Origin: 'https://magic-quick.github.io', Upgrade: 'websocket' }) },
          { GAME: { getByName: () => net.room } });
        this.server = res.webSocket.server;
        this.readyState = 1;
        this.server.meet(this);
      });
    }
    receive(data) { if (this.readyState === 1) this.onmessage?.({ data }); }
    send(data) { setTimeout(() => { if (!this.dead && this.server?.readyState === 1) net.room.webSocketMessage(this.server, data); }, latency); }
    finish(code) {
      if (this.readyState === 3) return;
      this.readyState = 3;
      if (this.server && !this.dead) gone(this.server);
      this.onclose?.({ code });
    }
    close() {
      if (this.readyState > 1) return;
      this.readyState = 2;
      setTimeout(() => this.finish(this.dead ? 1006 : 1005), this.dead ? CLOSE_TIMEOUT_MS : latency);
    }
    // The network under this socket has changed: nothing passes either way, nobody is told.
    die() { this.dead = true; }
    // The system closed the socket, the server has noticed.
    kill() { gone(this.server); this.finish(1006); }
  };
  return net;
}

// A browser tab. Copy `storage` from another tab to imitate "Duplicate tab".
export async function openTab(net, { host = false, storage = new Map(), transport = {} } = {}) {
  const { BrowserRoom } = await import('../shared/room.mjs');
  const events = new EventTarget();
  const badge = { textContent: '', dataset: {} };
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    querySelector: selector => (host && selector === '#modeBadgeText' ? badge : null),
    getElementById: () => ({}),
  });
  const focus = () => {
    globalThis.document = doc;
    globalThis.addEventListener = events.addEventListener.bind(events);
    globalThis.removeEventListener = events.removeEventListener.bind(events);
    globalThis.sessionStorage = { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) };
  };
  focus();
  const tab = {
    storage, badge, links: [], snaps: [], resumed: [],
    fire(name) { focus(); (name === 'visibilitychange' ? doc : events).dispatchEvent(new Event(name)); },
    async close() { tab.fire('pagehide'); await net.advance(50); },
    get socket() { return tab.room.relay.socket; },
  };
  tab.room = new BrowserRoom({
    emit(snap) { tab.snap = snap; transport.emit?.(snap); },
    onLink(state) { tab.link = state; tab.links.push(state); transport.onLink?.(state); },
    onResume(result) { tab.resumed.push(result); transport.onResume?.(result); },
    scheduleLocalCountdown() {},
  }, 'test');
  tab.room.save = () => { focus(); BrowserRoom.prototype.save.call(tab.room); };
  tab.room.start();
  return tab;
}

// A player with the same ballot as play.mjs has.
export async function openPlayer(net, name) {
  const { createBallot } = await import('../shared/ballot.mjs');
  const player = { name };
  player.ballot = createBallot({ send: (answer, key) => player.tab.room.request({ type: 'vote', optionId: answer, key }) });
  player.tab = await openTab(net, { transport: {
    emit: snap => player.ballot.sync(snap),
    onLink: state => player.ballot.link(state === 'online'),
    onResume: result => { if (result.ok) player.ballot.connected(result.vote); },
  } });
  await net.until(name + ' на связи', () => player.tab.link === 'online');
  const joined = player.tab.room.register(name, '');
  await net.advance(100);
  const result = await joined;
  if (!result.ok) throw new Error(result.error);
  player.id = result.player.id;
  player.ballot.connected(result.vote);
  return player;
}
