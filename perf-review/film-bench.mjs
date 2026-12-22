#!/usr/bin/env node
// One measured run of a film build in Chrome with GPU.
//   node film-bench.mjs --url http://127.0.0.1:8891/game.html --label game-v2 --scenario scenarios/film-chronicles.mjs --out results/x.json
// Flags: --cold (salted shaders: cold OS shader cache) --cpu 4 --viewport 1280x720@1 --headed
//        --segment 8 (seconds of normal playback per chapter) --quick (first 6 routes only)
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { summarizeFrames, summarizeTasks, q } from './lib/stats.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes(k);
const url = opt('--url'), label = opt('--label', 'run'), scenarioPath = opt('--scenario'), out = opt('--out');
const cpu = Number(opt('--cpu', '1')), cold = flag('--cold');
const [vw, vh, dpr] = opt('--viewport', '1280x720@1').split(/[x@]/).map(Number);
if (!url || !scenarioPath) { console.error('usage: node film-bench.mjs --url URL --scenario file.mjs [--label L] [--out f.json] [--cold] [--cpu N]'); process.exit(2); }
const scenario = (await import(pathToFileURL(path.resolve(scenarioPath)).href)).default;
const instrument = fs.readFileSync(path.join(here, 'lib/instrument.js'), 'utf8')
  .replace('__PERF_CFG__', JSON.stringify({ cold }));

// Local-only requests that are expected to fail outside the author's machine.
const EXPECTED_404 = [/\/api\/chronicles\/project$/, /favicon\.ico$/];

const browser = await chromium.launch({
  channel: 'chrome', headless: !flag('--headed'),
  args: ['--enable-precise-memory-info', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required', '--js-flags=--expose-gc'],
});
const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
// --patch <name>: runtime prototype of an optimisation, to estimate its effect on a ready build.
// Registered before the instrument, so the instrument measures the patched behaviour.
const PATCHES = {
  // DepthParallax.snapshot(): instead of encoding the WebGL canvas to WebP (toDataURL), copy it on the GPU
  // into a 2D canvas (what a fix would keep as the outgoing picture). The wipe shows a blank outgoing frame
  // in this prototype: timing only, not visuals.
  'cheap-snapshot': `(() => { const o = HTMLCanvasElement.prototype.toDataURL; const blank = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
    HTMLCanvasElement.prototype.toDataURL = function (t, q) { if (!this.classList.contains('chronicles-depth-frame')) return o.call(this, t, q);
      const c = document.createElement('canvas'); c.width = this.width; c.height = this.height; c.getContext('2d').drawImage(this, 0, 0); return blank; }; })();`,
};
const patch = opt('--patch');
if (patch) { if (!PATCHES[patch]) { console.error('unknown --patch; known: ' + Object.keys(PATCHES).join(', ')); process.exit(2); } await ctx.addInitScript({ content: PATCHES[patch] }); }
await ctx.addInitScript({ content: instrument });
const page = await ctx.newPage();
const errors = [], warnings = [], http = [], failed = [];
page.on('pageerror', (e) => errors.push(String(e).slice(0, 300)));
let crashed = false;
page.on('crash', () => { crashed = true; errors.push('RENDERER CRASH'); console.error('[film-bench] renderer crashed'); });
page.on('console', (m) => {
  const text = m.text().slice(0, 300), where = m.location()?.url || '';
  if (m.type() === 'error') errors.push(/Failed to load resource/.test(text) ? `${text} @ ${where}` : text);
  else if (m.type() === 'warning') warnings.push(text.slice(0, 200));
});
page.on('response', (r) => { if (r.status() >= 400) http.push(`${r.status()} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); });
page.on('requestfailed', (r) => {
  const f = r.failure()?.errorText || '';
  if (!/ERR_ABORTED/.test(f)) failed.push(`${f} ${r.url().replace(/^https?:\/\/[^/]+/, '')}`); // aborted = media src swapped, not a failure
});
const cdp = await ctx.newCDPSession(page);
await cdp.send('Performance.enable');
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });

const metrics = async () => {
  const m = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
  const dom = await cdp.send('Memory.getDOMCounters').catch(() => ({}));
  const gl = await page.evaluate(() => ({ tex: window.__perf.gl.liveTexBytes, contexts: window.__perf.gl.contexts, media: window.__perf.media.created })).catch(() => ({}));
  return { heapMB: +(m.JSHeapUsedSize / 1048576).toFixed(1), nodes: dom.nodes ?? m.Nodes, listeners: dom.jsEventListeners ?? m.JSEventListeners, texMB: +((gl.tex || 0) / 1048576).toFixed(1), glContexts: gl.contexts, audioCreated: gl.media, layoutMs: Math.round(m.LayoutDuration * 1000), styleMs: Math.round(m.RecalcStyleDuration * 1000), layouts: m.LayoutCount, styles: m.RecalcStyleCount };
};
const gcAndMeasure = async () => { await cdp.send('HeapProfiler.collectGarbage').catch(() => {}); await page.waitForTimeout(300); return metrics(); };

// Periodic samples: memory growth over the run, plus A/V drift from inside the page.
const samples = [];
let sampling = true;
const sampler = (async () => { while (sampling) { try { samples.push({ t: Date.now(), step: await page.evaluate(() => window.__perf.step), ...(await metrics()) }); } catch {} await new Promise((r) => setTimeout(r, 3000)); } })();

const t0 = Date.now();
const resp = await page.goto(url, { waitUntil: 'domcontentloaded' });
const step = (s) => { if (!flag('--silent')) console.error(`[${Math.round((Date.now() - t0) / 1000)}s] ${s}`); return page.evaluate((s) => window.__perf.setStep(s), s); };
const t = {
  page, cdp, label, argv, opt, flag, step,
  wait: (ms) => page.waitForTimeout(ms),
  key: (k) => page.keyboard.press(k),
  eval: (fn, arg) => page.evaluate(fn, arg),
  waitFn: (fn, arg, timeout = 60000) => page.waitForFunction(fn, arg, { timeout, polling: 100 }),
  mark: (name) => page.evaluate((n) => { window.__perf.marks[n] = performance.now(); }, name),
  gcAndMeasure, results: {},
};
let failure = null;
try { await scenario(t); } catch (e) {
  failure = { message: String(e?.message ?? e).slice(0, 500), step: await page.evaluate(() => window.__perf.step).catch(() => null) };
  if (out) await page.screenshot({ path: out.replace(/\.json$/, '') + '.fail.png' }).catch(() => {});
}
await step('end').catch(() => {});
sampling = false; await sampler;
const endMem = await gcAndMeasure().catch(() => null);
if (crashed) { console.error(JSON.stringify({ label, crashed: true, failure, errors: errors.slice(0, 10) })); process.exit(3); }
const P = await page.evaluate(() => { const p = window.__perf; return { steps: p.steps, vsync: p.vsync, gl: p.gl, glEvents: p.glEvents, longTasks: p.longTasks, loaf: p.loaf, paints: p.paints, media: p.media, marks: p.marks }; });
const probe = await ctx.newPage(); // separate page: the probe context must not count as the film's
const renderer = await probe.evaluate(() => { try { const c = document.createElement('canvas').getContext('webgl2'); const e = c.getExtension('WEBGL_debug_renderer_info'); return e ? c.getParameter(e.UNMASKED_RENDERER_WEBGL) : c.getParameter(c.RENDERER); } catch { return null; } });
const chrome = browser.version();
await browser.close();

const playing = (s) => s !== 'load' && s !== 'ready' && s !== 'end';
const frames = summarizeFrames(P.vsync.filter((v) => playing(v[2])));
const perStep = {};
for (const [name] of P.steps) if (playing(name) && !perStep[name]) perStep[name] = summarizeFrames(P.vsync.filter((v) => v[2] === name), true);
const glAfterReady = (kind) => P.glEvents.filter((e) => e[1] === kind && playing(e[4]));
const unexpected404 = [...new Set(http)].filter((h) => !EXPECTED_404.some((re) => re.test(h)));
const res = {
  kind: 'film', label, patch: patch || null, url: url.replace(/^https?:\/\/[^/]+/, ''), completed: !failure, failure, cold, cpu,
  viewport: `${vw}x${vh}@${dpr}`, chrome, renderer, status: resp?.status() ?? null, wallSec: Math.round((Date.now() - t0) / 1000),
  startup: { firstPaintMs: P.paints['first-contentful-paint'] ?? null, readyMs: t.results.readyMs ?? null, loadLongTasks: P.longTasks.filter((l) => l[2] === 'load' || l[2] === 'ready').length, loadLongestTaskMs: Math.max(0, ...P.longTasks.filter((l) => l[2] === 'load' || l[2] === 'ready').map((l) => l[1])) },
  frames, longTasks: summarizeTasks(P.longTasks.filter((l) => playing(l[2]))),
  loafTop: P.loaf.filter((l) => playing(l[4])).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([st, d, blk, render, s, scripts]) => ({ ms: d, blockingMs: blk, renderMs: render, step: s, scripts })),
  gpu: {
    contexts: P.gl.contexts, programs: P.gl.programs, programsAfterReady: glAfterReady('link').length, linkMsAfterReady: +glAfterReady('link').reduce((a, e) => a + e[2], 0).toFixed(1),
    texUploads: P.gl.texUploads, texUploadMs: +P.gl.texUploadMs.toFixed(1), texUploadWorstMs: Math.max(0, ...glAfterReady('texUpload').map((e) => e[2])), slowTexUploads: glAfterReady('texUpload').length,
    toDataURL: P.gl.toDataURL, toDataURLMs: +P.gl.toDataURLMs.toFixed(1), toDataURLWorstMs: Math.max(0, ...glAfterReady('toDataURL').map((e) => e[2])),
    liveTexMBEnd: +(P.gl.liveTexBytes / 1048576).toFixed(1), peakTexMB: +(P.gl.peakTexBytes / 1048576).toFixed(1), texDeletes: P.gl.deletes,
  },
  memory: { afterReady: t.results.memAfterReady ?? null, end: endMem, heapGrowthMB: endMem && t.results.memAfterReady ? +(endMem.heapMB - t.results.memAfterReady.heapMB).toFixed(1) : null, nodesGrowth: endMem && t.results.memAfterReady ? endMem.nodes - t.results.memAfterReady.nodes : null, listenersGrowth: endMem && t.results.memAfterReady ? endMem.listeners - t.results.memAfterReady.listeners : null, texGrowthMB: endMem && t.results.memAfterReady ? +(endMem.texMB - t.results.memAfterReady.texMB).toFixed(1) : null, samples: samples.map((s) => [Math.round((s.t - t0) / 1000), s.step, s.heapMB, s.nodes, s.texMB, s.audioCreated]) },
  sync: t.results.sync ?? null,
  media: P.media,
  coverage: t.results.coverage ?? null,
  errors: { console: [...new Set(errors)], http404: [...new Set(http)], unexpected404, failedRequests: [...new Set(failed)].slice(0, 20), warnings: [...new Set(warnings)].slice(0, 15) },
  perStep,
};
res.invariants = {
  completed: res.completed,
  noUnexpected404: unexpected404.length === 0,
  noPageErrors: !errors.some((e) => !/Failed to load resource/.test(e)),
  allRoutesReached: res.coverage ? res.coverage.missingRoutes.length === 0 : null,
  allGamesFinished: res.coverage ? res.coverage.games.every((g) => g.finished) : null,
};
if (!/apple|nvidia|amd|intel|adreno|mali|radeon|geforce/i.test(renderer ?? '')) res.errors.warnings.unshift(`renderer "${renderer}" looks like software rendering: GPU numbers are not valid`);
if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(res, null, 1)); }
const brief = { label, completed: res.completed, failure, startup: res.startup, frames: { p50: frames.p50, p95: frames.p95, p99: frames.p99, max: frames.max, over50: frames.over50, over100: frames.over100, jankMs: frames.jankMs }, longTasks: res.longTasks, gpu: res.gpu, memory: { heapGrowthMB: res.memory.heapGrowthMB, nodesGrowth: res.memory.nodesGrowth, texGrowthMB: res.memory.texGrowthMB }, sync: res.sync && { driftMs: res.sync.driftMs, pictureLagMs: res.sync.pictureLagMs }, invariants: res.invariants, errors: { console: res.errors.console.length, unexpected404 } };
console.log(JSON.stringify(brief, null, 1));
if (failure) { console.error(`scenario failed at step ${failure.step}: ${failure.message}`); process.exit(1); }
