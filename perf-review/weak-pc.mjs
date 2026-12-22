#!/usr/bin/env node
// Does the film stay watchable on a weak computer or a slow connection?
// Plays the start of a ready build and counts seconds of subtitles without a picture,
// frames per second for every shot, and when the 3D depth turned itself off.
//
//   node weak-pc.mjs --page repo/dist-ue-blue-light/index.html --gl soft            # no video card
//   node weak-pc.mjs --page … --mbps 10 --pixels                                    # slow internet
//   node weak-pc.mjs --page … --mbps 10 --query depth=0                             # depth off by hand
//   node weak-pc.mjs --page … --gl slow                                             # weak card that does not report itself as software
// Flags: --runs 3  --seconds 24  --reduced (prefers-reduced-motion)  --out f.json  --shots dir
//        --start NY-LORD@0 (begin with a jump to a chapter)
//        --scale 2 (page zoom of a high-density screen)  --port 8895
// Runs are strictly sequential: parallel runs would measure each other.
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { startSite } from './lib/site-server.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const flag = k => argv.includes(k);
const pagePath = opt('--page', 'repo/dist-universe-explorer/index.html'), gl = opt('--gl', 'gpu');
const mbps = Number(opt('--mbps', '0')), seconds = Number(opt('--seconds', '24')), runs = Number(opt('--runs', '1'));
const port = Number(opt('--port', '8895')), query = opt('--query', ''), scale = Number(opt('--scale', '1'));
if (!['gpu', 'soft', 'slow'].includes(gl)) throw new Error('--gl gpu|soft|slow');

/** Mean brightness 0..255 of the part of a PNG screenshot above the subtitles. */
function brightness(png) {
  let at = 8, width = 0, height = 0, channels = 3; const data = [];
  while (at < png.length) {
    const size = png.readUInt32BE(at), type = png.toString('latin1', at + 4, at + 8), body = png.subarray(at + 8, at + 8 + size);
    if (type === 'IHDR') { width = body.readUInt32BE(0); height = body.readUInt32BE(4); channels = body[9] === 6 ? 4 : 3; }
    if (type === 'IDAT') data.push(body);
    at += size + 12;
  }
  const raw = zlib.inflateSync(Buffer.concat(data)), stride = width * channels, rows = Math.floor(height * .6);
  let previous = Buffer.alloc(stride), sum = 0;
  for (let y = 0; y < rows; y++) {
    const filter = raw[y * (stride + 1)], line = Buffer.from(raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1)));
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? line[x - channels] : 0, b = previous[x], c = x >= channels ? previous[x - channels] : 0;
      const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
      line[x] += [0, a, b, (a + b) >> 1, pa <= pb && pa <= pc ? a : pb <= pc ? b : c][filter];
      if (x % channels < 3) sum += line[x];
    }
    previous = line;
  }
  return sum / (rows * width * 3);
}

const PROBE = start => {
  const app = window.__chroniclesApp, S = window.__weak = { samples: [], gaps: [], frames: 0, started: performance.now(), wanted: [] };
  const base = u => (u || '').split('/').pop();
  let last = performance.now();
  const raf = now => { S.frames++; S.gaps.push(+(now - last).toFixed(1)); last = now; requestAnimationFrame(raf); };
  requestAnimationFrame(raf);
  app.overlayButton.click();
  if (start) { const [scene, at] = start.split('@'); app.seekRecorded(app.project.sequence.findIndex(n => n.sceneId === scene), Number(at || 0)); app.play(); }
  let counted = 0;
  setInterval(() => {
    const img = app.frame, canvas = app.picture.depth.canvas, video = app.picture.video;
    const want = !app.picture.element.hidden && (!img.hidden && !!img.getAttribute('src') || !video.hidden);
    const url = base(img.getAttribute('src')); if (want && url && !S.wanted.includes(url)) S.wanted.push(url);
    // Anything inside the stage that really has pixels, whichever build this is.
    const shown = [...app.stage.querySelectorAll('.chronicles-picture img,.chronicles-picture canvas,.chronicles-picture video,.chronicles-previous-picture')].filter(e => {
      const s = getComputedStyle(e);
      if (s.display === 'none' || s.visibility === 'hidden' || Number(s.opacity) === 0 || !e.getClientRects().length) return false;
      return e.tagName === 'IMG' ? e.complete && e.naturalWidth > 0 : e.tagName === 'VIDEO' ? e.readyState >= 2 : true;
    });
    const names = shown.map(e => e.tagName === 'IMG' ? base(e.getAttribute('src')) : e === canvas ? base(canvas.dataset.depthSource) : e.tagName === 'VIDEO' ? 'video' : 'still');
    S.samples.push({ t: +((performance.now() - S.started) / 1000).toFixed(2), film: +app.time.toFixed(2), want, shown: shown.length > 0, caption: !!app.captions.textContent.trim() && !app.captions.hidden,
      url, names, depth: shown.includes(canvas), mode: canvas.dataset.depthMode || '', f: S.frames - counted });
    counted = S.frames;
  }, 100);
};
const SLOW_CARD = () => {
  // Software rendering that claims to be an ordinary card: only the frame rate can give it away.
  const get = HTMLCanvasElement.prototype.getContext, info = 0x9246;
  HTMLCanvasElement.prototype.getContext = function (type, o) { return get.call(this, type, o && { ...o, failIfMajorPerformanceCaveat: false }); };
  for (const C of [WebGLRenderingContext, WebGL2RenderingContext]) { const g = C.prototype.getParameter; C.prototype.getParameter = function (p) { return p === info || p === this.RENDERER ? 'ANGLE (Intel, Intel(R) HD Graphics, D3D11)' : g.call(this, p); }; }
};
const sleep = ms => new Promise(done => setTimeout(done, ms));
const round = (n, d = 1) => +n.toFixed(d);

async function once(index) {
  const missing = [], server = await startSite({ root, port, pages: [pagePath], mbps, missing });
  const args = ['--autoplay-policy=no-user-gesture-required', ...(gl === 'gpu' ? ['--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'])];
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
  try {
    const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: scale, reducedMotion: flag('--reduced') ? 'reduce' : 'no-preference' });
    if (gl === 'slow') await context.addInitScript(SLOW_CARD);
    const page = await context.newPage(), errors = [];
    page.on('pageerror', e => errors.push(String(e).slice(0, 200)));
    const begin = Date.now();
    await page.goto(`http://127.0.0.1:${port}/${pagePath}${query ? '?' + query : ''}`, { waitUntil: 'commit', timeout: 60000 });
    await page.waitForFunction(() => window.__chroniclesApp && window.__movieAppReady && !window.__chroniclesApp.overlayButton.disabled, null, { timeout: 60000, polling: 50 });
    const readyS = (Date.now() - begin) / 1000;
    await page.evaluate(PROBE, opt('--start'));
    const pixels = [], start = Date.now(), shots = opt('--shots');
    if (shots) fs.mkdirSync(shots, { recursive: true });
    while (Date.now() - start < seconds * 1000) {
      const next = Date.now() + 500;
      if (flag('--pixels') || shots) {
        const t = (Date.now() - start) / 1000, png = await page.screenshot({ type: 'png' });
        pixels.push({ t: round(t), light: round(brightness(png)) });
        if (shots) fs.writeFileSync(path.join(shots, `run${index}-${t.toFixed(1).padStart(5, '0')}.png`), png);
      }
      await sleep(Math.max(0, next - Date.now()));
    }
    const { samples, gaps, wanted } = await page.evaluate(() => window.__weak);
    const gpu = await page.evaluate(() => window.__chroniclesApp.picture.depth.canvas.dataset.gpu || 'none');
    const time = test => samples.reduce((sum, s, i) => sum + (test(s) ? s.t - (samples[i - 1]?.t ?? 0) : 0), 0);
    const fps = list => { const span = list.reduce((n, s) => n + s.t - (samples[samples.indexOf(s) - 1]?.t ?? 0), 0); return span ? round(list.reduce((n, s) => n + s.f, 0) / span) : null; };
    const firstDepth = samples.find(s => s.depth), lastDepth = samples.findLast(s => s.depth);
    const stopped = firstDepth && lastDepth !== samples.at(-1) && !samples.at(-1).names.includes('video');
    const offAt = firstDepth ? (stopped ? lastDepth.t : null) : 0;
    const shotNames = [...new Set(samples.map(s => s.url).filter(Boolean))];
    return {
      readyS: round(readyS), filmS: samples.at(-1).film,
      noPictureS: round(time(s => s.want && !s.shown)), subtitlesNoPictureS: round(time(s => s.want && !s.shown && s.caption)),
      previousPictureS: round(time(s => s.want && s.shown && s.url && !s.names.includes(s.url) && !s.names.includes('video'))),
      earlyPictureS: round(time(s => s.names.some(n => !['video', 'still', ''].includes(n) && !wanted.includes(n)))),
      darkShots: pixels.length ? pixels.filter(p => p.light < 7).length + '/' + pixels.length : undefined, light: pixels.map(p => p.light),
      fps: fps(samples), fpsAfterDepthOff: offAt === null ? undefined : fps(samples.filter(s => s.t > offAt)), depthOffAfterS: offAt === null ? null : round(firstDepth ? offAt - firstDepth.t : 0),
      worstFrameMs: Math.round(Math.max(...gaps.slice(5))), framesOver50: gaps.slice(5).filter(g => g > 50).length, framesOver100: gaps.slice(5).filter(g => g > 100).length,
      shots: shotNames.map(name => { const own = samples.filter(s => s.url === name); return { name: name.slice(0, 40), s: round(time(s => s.url === name)), fps: fps(own), depthS: round(time(s => s.url === name && s.depth)) }; }),
      mode: samples.at(-1).mode, gpu, missing: missing.filter(u => !/favicon|api\/chronicles/.test(u)).slice(0, 5), errors,
    };
  } finally { await browser.close(); server.closeAllConnections(); await new Promise(done => server.close(done)); }
}

const results = [];
for (let i = 1; i <= runs; i++) results.push(await once(i));
const keys = ['readyS', 'noPictureS', 'subtitlesNoPictureS', 'previousPictureS', 'earlyPictureS', 'fps', 'fpsAfterDepthOff', 'depthOffAfterS', 'worstFrameMs', 'framesOver50', 'framesOver100'];
const median = list => { const s = list.filter(n => typeof n === 'number').sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const report = { page: pagePath, query, mbps: mbps || 'local', gl, reduced: flag('--reduced'), scale, seconds, runs: results.length,
  median: Object.fromEntries(keys.map(k => [k, median(results.map(r => r[k]))])), each: Object.fromEntries(keys.map(k => [k, results.map(r => r[k])])), results };
if (opt('--out')) { fs.mkdirSync(path.dirname(path.resolve(opt('--out'))), { recursive: true }); fs.writeFileSync(opt('--out'), JSON.stringify(report, null, 1)); }
const line = { page: pagePath, query, mbps: report.mbps, gl, reduced: report.reduced, ...report.each, dark: results.map(r => r.darkShots), mode: results[0].mode, gpu: results[0].gpu.slice(0, 60), errors: results.flatMap(r => r.errors), missing: results[0].missing, shots: results[0].shots.map(s => `${s.name} ${s.s}s ${s.fps}fps depth ${s.depthS}s`) };
console.log(JSON.stringify(line));
