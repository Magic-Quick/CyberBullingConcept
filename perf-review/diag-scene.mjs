#!/usr/bin/env node
// Deep dive into one ordinary playback segment of a ChroniclesApp build (not part of the suite):
// CPU profile (self time by function, with a code excerpt for minified names), draw calls and
// canvas size per WebGL canvas, DOM layout/style counters per second.
//   node diag-scene.mjs --url http://127.0.0.1:8891/game.html --chapters 4 --seconds 6 --cpu 4
import { chromium } from 'playwright-core';
import fs from 'node:fs';

const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const url = opt('--url'), chapters = Number(opt('--chapters', '4')), seconds = Number(opt('--seconds', '6')), cpu = Number(opt('--cpu', '1'));
const [vw, vh, dpr] = opt('--viewport', '1280x720@1').split(/[x@]/).map(Number);
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist'] });
const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: dpr });
await ctx.addInitScript(() => {
  const D = (window.__draws = new Map());
  for (const C of [window.WebGLRenderingContext, window.WebGL2RenderingContext]) {
    if (!C) continue;
    for (const n of ['drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced']) {
      const o = C.prototype[n]; if (!o) continue;
      C.prototype[n] = function () { const c = this.canvas; D.set(c, (D.get(c) || 0) + 1); return o.apply(this, arguments); };
    }
  }
});
const page = await ctx.newPage();
const cdp = await ctx.newCDPSession(page);
await page.goto(url);
await page.waitForFunction(() => window.__movieAppReady && !window.__movieApp.overlayButton.disabled, null, { timeout: 90000 });
await page.click('.chronicles-overlay button');
await page.waitForTimeout(14000); // past the opening
for (let i = 0; i < chapters; i++) { await page.keyboard.press('PageDown'); await page.waitForTimeout(600); }
await page.waitForTimeout(1500);
const where = await page.evaluate(() => { const a = window.__movieApp; const n = a.project.sequence[a.route]; return { route: a.route, id: n?.sceneId || n?.stopId, phase: a.phase }; });
if (cpu > 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: cpu });
await cdp.send('Performance.enable');
const m0 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
await page.evaluate(() => window.__draws.clear());
await cdp.send('Profiler.enable'); await cdp.send('Profiler.setSamplingInterval', { interval: 100 }); await cdp.send('Profiler.start');
await page.waitForTimeout(seconds * 1000);
const { profile } = await cdp.send('Profiler.stop');
const m1 = Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((x) => [x.name, x.value]));
const draws = await page.evaluate(() => [...window.__draws].map(([c, n]) => ({ canvas: (c.className || c.parentElement?.className || 'canvas').toString().slice(0, 40), hidden: c.hidden || c.closest('[hidden]') !== null || getComputedStyle(c).display === 'none', size: `${c.width}x${c.height}`, drawsPerSec: 0, draws: n })));
const html = await page.content().catch(() => '');
await browser.close();

const self = new Map(), byId = new Map(profile.nodes.map((n) => [n.id, n]));
let total = 0;
profile.samples.forEach((id, i) => { const f = byId.get(id).callFrame; const dt = (profile.timeDeltas[i] || 0) / 1000; total += dt; const k = `${f.functionName || '(anon)'}|${f.url.split('/').pop().split('?')[0]}|${f.lineNumber}|${f.columnNumber}`; self.set(k, (self.get(k) ?? 0) + dt); });
const src = fs.existsSync(opt('--source', '')) ? fs.readFileSync(opt('--source'), 'utf8') : null;
const top = [...self].filter(([k]) => !/^\((idle|program|root)\)/.test(k)).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([k, ms]) => {
  const [fn, file, line, col] = k.split('|');
  let excerpt = '';
  if (src && Number(line) >= 0) { const l = src.split('\n')[Number(line)] || ''; excerpt = l.slice(Math.max(0, Number(col) - 10), Number(col) + 110); }
  return { fn, at: `${file}:${Number(line) + 1}:${Number(col) + 1}`, ms: +ms.toFixed(1), pct: +((100 * ms) / total).toFixed(1), excerpt };
});
const per = (k) => +((m1[k] - m0[k]) / seconds).toFixed(2);
for (const d of draws) d.drawsPerSec = +(d.draws / seconds).toFixed(1);
console.log(JSON.stringify({ where, cpu, seconds, perSecond: { scriptMs: Math.round(per('ScriptDuration') * 1000), layoutMs: Math.round(per('LayoutDuration') * 1000), styleMs: Math.round(per('RecalcStyleDuration') * 1000), layouts: per('LayoutCount'), styleRecalcs: per('RecalcStyleCount'), taskMs: Math.round(per('TaskDuration') * 1000) }, draws, topSelf: top }, null, 1));
void html;
