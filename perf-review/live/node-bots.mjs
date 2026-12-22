// Server-mode players in Node: REST + SSE exactly as play.mjs uses them (register, /api/events?playerId, /api/vote).
// Timestamps: performance.timeOrigin + performance.now() — epoch ms, comparable with the browser pages.
const now = () => performance.timeOrigin + performance.now();

export class NodeBot {
  constructor(base, i) {
    this.base = base; this.i = i; this.name = `Perf Bot ${String(i + 1).padStart(2, '0')}`;
    this.snaps = []; this.bytes = 0; this.player = null; this.token = ''; this.ctl = null; this.reconnect = true;
    this.connects = 0;
  }
  async post(path, body) {
    const r = await fetch(this.base + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(8000) });
    return r.json();
  }
  async register() {
    const t = now(); const r = await this.post('/api/register', { name: this.name, token: this.token || undefined });
    if (r.ok) { this.player = r.player; this.token = r.token; }
    return { ok: r.ok, ms: now() - t, error: r.error, number: r.player?.number };
  }
  async vote(optionId) {
    const t = now(); this.lastVoteAt = t;
    const r = await this.post('/api/vote', { role: 'player', playerId: this.player.id, optionId }).catch((e) => ({ ok: false, error: String(e) }));
    return { ok: r.ok, sentAt: t, replyMs: now() - t, error: r.error };
  }
  // Like the browser EventSource: reconnects 3 s after an error while this.reconnect is set.
  open() {
    this.ctl?.abort();
    const ctl = (this.ctl = new AbortController());
    this.connects++;
    (async () => {
      try {
        const res = await fetch(`${this.base}/api/events?playerId=${encodeURIComponent(this.player?.id || '')}`, { signal: ctl.signal });
        const dec = new TextDecoder(); let buf = '';
        for await (const chunk of res.body) {
          buf += dec.decode(chunk, { stream: true }); let i;
          while ((i = buf.indexOf('\n\n')) >= 0) {
            const block = buf.slice(0, i); buf = buf.slice(i + 2);
            const line = block.split('\n').find((l) => l.startsWith('data: '));
            if (!line) continue;
            const data = line.slice(6); this.bytes += data.length;
            const s = JSON.parse(data);
            const me = this.player && s.players.find((p) => p.id === this.player.id);
            this.snaps.push([now(), s.players.length, s.onlineCount, s.votedPlayerIds, s.embeddedGame?.key || '', s.embeddedGame?.resolvedOptionId || '', me ? me.number : 0, s.phase, data.length, (s.embeddedGame?.attemptSig || '').startsWith('open') ? 1 : 0]);
          }
        }
      } catch {}
      if (ctl === this.ctl && !ctl.signal.aborted && this.reconnect) setTimeout(() => { if (ctl === this.ctl && this.reconnect) this.open(); }, 3000);
    })();
  }
  close() { this.reconnect = false; this.ctl?.abort(); }
  drop() { this.dropAt = now(); this.ctl?.abort(); }
}
