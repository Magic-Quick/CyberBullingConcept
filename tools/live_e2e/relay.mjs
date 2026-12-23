// Локальная копия сервера связи: настоящий cloud/worker.mjs на 127.0.0.1.
import http from 'node:http';
import fs from 'node:fs';
import crypto from 'node:crypto';

const port = Number(process.argv[2]);
const workerPath = process.argv[3];

class Socket {
  constructor() { this.readyState = 1; this.wait = []; }
  accept() {}
  serializeAttachment(v) { this.a = structuredClone(v); }
  deserializeAttachment() { return this.a; }
  bind(tcp) { this.tcp = tcp; for (const [op, buf] of this.wait) this.frame(op, buf); this.wait = []; }
  frame(op, buf) {
    if (!this.tcp) return this.wait.push([op, buf]);
    if (this.tcp.destroyed) return;
    const n = buf.length;
    let head;
    if (n < 126) head = Buffer.from([0x80 | op, n]);
    else if (n < 65536) { head = Buffer.alloc(4); head[0] = 0x80 | op; head[1] = 126; head.writeUInt16BE(n, 2); }
    else { head = Buffer.alloc(10); head[0] = 0x80 | op; head[1] = 127; head.writeBigUInt64BE(BigInt(n), 2); }
    this.tcp.write(Buffer.concat([head, buf]));
  }
  send(d) { if (this.readyState === 1) this.frame(1, Buffer.from(String(d))); }
  close(code = 1000) { if (this.readyState > 1) return; this.readyState = 2; const b = Buffer.alloc(2); b.writeUInt16BE(code); this.frame(8, b); }
}
globalThis.WebSocketPair = class { constructor() { const s = new Socket(); this[0] = { server: s }; this[1] = s; } };
const R = globalThis.Response;
globalThis.Response = class { constructor(b, i = {}) { if (!i.webSocket) return new R(b, i); Object.assign(this, i); } };

const src = fs.readFileSync(workerPath, 'utf8')
  .replace("import { DurableObject } from 'cloudflare:workers';", 'class DurableObject { constructor(ctx) { this.ctx = ctx; } }');
const { default: entry, GameRoom } = await import('data:text/javascript,' + encodeURIComponent(src));
const list = [];
const room = new GameRoom({
  getWebSockets: tag => list.filter(s => s.readyState <= 2 && (!tag || s.tags.includes(tag))),
  acceptWebSocket: (s, tags) => { s.tags = tags; list.push(s); },
});

http.createServer((_, res) => res.end('ok')).on('upgrade', async (req, tcp) => {
  // Происхождение подменяется: настоящий сервер пускает только страницы игры на GitHub Pages.
  const res = await entry.fetch(
    { url: 'http://relay' + req.url, headers: new Headers({ Origin: 'https://magic-quick.github.io', Upgrade: 'websocket' }) },
    { GAME: { getByName: () => room } });
  if (!res.webSocket) return tcp.destroy();
  const s = res.webSocket.server;
  const key = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  tcp.setNoDelay(true);
  tcp.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
  s.bind(tcp);
  let buf = Buffer.alloc(0), parts = [];
  const gone = () => { if (s.readyState === 3) return; s.readyState = 3; const i = list.indexOf(s); if (i >= 0) { list.splice(i, 1); room.webSocketClose(s); } };
  tcp.on('data', d => {
    buf = Buffer.concat([buf, d]);
    for (;;) {
      if (buf.length < 2) return;
      let n = buf[1] & 127, at = 2;
      if (n === 126) { if (buf.length < 4) return; n = buf.readUInt16BE(2); at = 4; }
      else if (n === 127) { if (buf.length < 10) return; n = Number(buf.readBigUInt64BE(2)); at = 10; }
      if (buf.length < at + 4 + n) return;
      const mask = buf.subarray(at, at + 4), data = Buffer.from(buf.subarray(at + 4, at + 4 + n));
      for (let i = 0; i < n; i++) data[i] ^= mask[i & 3];
      const fin = buf[0] & 128, op = buf[0] & 15;
      buf = buf.subarray(at + 4 + n);
      if (op === 8) { s.frame(8, data); tcp.end(); gone(); return; }
      if (op === 9) { s.frame(10, data); continue; }
      if (op > 2) continue;
      parts.push(data);
      if (fin) { const text = Buffer.concat(parts).toString(); parts = []; room.webSocketMessage(s, text); }
    }
  });
  tcp.on('close', gone);
  tcp.on('error', gone);
}).listen(port, '127.0.0.1', () => console.log('relay', port));
