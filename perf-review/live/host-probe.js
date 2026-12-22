// Injected into the host page (all frames) next to lib/instrument.js.
// Records what the host tab sends and receives, with epoch timestamps comparable across pages
// and the Node bots (same machine clock). Only observes; never changes the payloads.
(function hostProbe() {
  if (window.__live) return;
  const now = () => performance.timeOrigin + performance.now();
  const L = (window.__live = { pub: [], sse: [], sent: 0, sentBytes: 0, sentByKind: {} });
  // Room mode: BrowserRoom.publish() stores the whole state in sessionStorage once per change.
  const si = Storage.prototype.setItem;
  Storage.prototype.setItem = function (k, v) {
    if (typeof k === 'string' && k.startsWith('plbx-ny27')) {
      try { const st = JSON.parse(v); L.pub.push([now(), Object.keys(st.votes || {}), st.embeddedGame?.resolvedOptionId || '', st.players.length, v.length]); } catch {}
    }
    return si.call(this, k, v);
  };
  // Room mode: every message the host pushes to players (PeerJS json → string per connection).
  if (window.RTCDataChannel) {
    const send = RTCDataChannel.prototype.send;
    RTCDataChannel.prototype.send = function (d) {
      const n = typeof d === 'string' ? d.length : d?.byteLength ?? d?.size ?? 0;
      L.sent++; L.sentBytes += n;
      return send.call(this, d);
    };
  }
  // Server mode: snapshots the host page receives over SSE.
  const ES = window.EventSource;
  if (ES) {
    window.EventSource = function (u, o) {
      const es = new ES(u, o);
      es.addEventListener('message', (e) => { try { const s = JSON.parse(e.data); L.sse.push([now(), s.votedPlayerIds, s.embeddedGame?.resolvedOptionId || '', s.players.length, e.data.length, s.embeddedGame?.key || '']); } catch {} });
      es.addEventListener('error', () => L.sse.push([now(), null, 'ERROR', 0, 0, '']));
      return es;
    };
    window.EventSource.prototype = ES.prototype;
    for (const k of ['CONNECTING', 'OPEN', 'CLOSED']) window.EventSource[k] = ES[k];
  }
})();
