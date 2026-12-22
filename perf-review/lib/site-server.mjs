// Static files of the repository, with the published site's rule: every player finds media in the shared assets.
//   node site-server.mjs <root> <port> <page> [page]
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';

const types = { '.html': 'text/html', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.mp3': 'audio/mpeg', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.woff2': 'font/woff2' };
export function locator(root, pages) {
  const pools = [...pages.filter(Boolean).map(p => path.dirname(path.join(root, p))), path.join(root, 'repo/dist-new-year'), root];
  return url => {
    const name = decodeURIComponent(url.split('?')[0]), direct = path.join(root, name);
    if (direct.startsWith(root) && fs.existsSync(direct) && fs.statSync(direct).isFile()) return direct;
    const shared = /\/assets\/([^/]+)$/.exec(name);
    return shared && pools.map(p => path.join(p, 'assets', shared[1])).find(f => fs.existsSync(f));
  };
}
/** mbps: one shared pipe for all requests, like a home connection. 0 = unlimited. */
export function startSite({ root, port, pages, mbps = 0, missing = [] }) {
  const locate = locator(root, pages), rate = mbps * 125000; let nextFree = 0;
  const server = http.createServer((q, r) => {
    const file = locate(q.url);
    if (!file) { missing.push(q.url); r.writeHead(404); return r.end(); }
    let body = fs.readFileSync(file), status = 200; const total = body.length;
    const headers = { 'content-type': types[path.extname(file).toLowerCase()] || 'application/octet-stream', 'accept-ranges': 'bytes', 'cache-control': 'max-age=600' };
    const range = /^bytes=(\d+)-(\d*)$/.exec(q.headers.range ?? '');
    if (range) { const a = +range[1], b = range[2] ? +range[2] : total - 1; status = 206; headers['content-range'] = `bytes ${a}-${b}/${total}`; body = body.subarray(a, b + 1); }
    r.writeHead(status, { ...headers, 'content-length': body.length });
    if (!rate) return r.end(body);
    let at = 0;
    const step = () => {
      if (r.destroyed) return; if (at >= body.length) return r.end();
      const chunk = body.subarray(at, at + 16384); at += chunk.length;
      const now = Date.now(); nextFree = Math.max(now, nextFree) + chunk.length / rate * 1000;
      setTimeout(() => { r.write(chunk); step(); }, nextFree - now);
    };
    step();
  });
  return new Promise(done => server.listen(port, '127.0.0.1', () => done(server)));
}
if (process.argv[1]?.endsWith('site-server.mjs')) {
  const [root, port, ...pages] = process.argv.slice(2);
  await startSite({ root, port: Number(port), pages }); console.log('ready');
}
