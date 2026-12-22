#!/usr/bin/env node
// Walks one build through everything that changes the picture: cuts, pause, jumps, chapter wipes, a video insert.
// Every animation frame it checks that something is on screen and that it is the current or the previous picture,
// never a later one. With --compare it also shoots the same film moments of two builds and measures the difference.
//
//   node picture-check.mjs --page scratch/ue-new/index.html [--query depth=0] [--scene NY-LORD] [--shots dir]
//   node picture-check.mjs --page scratch/ue-new/index.html --compare scratch/ue-old/index.html [--query depth=0]
import { chromium } from 'playwright-core';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url)), argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const pagePath = opt('--page', 'repo/dist-universe-explorer/index.html'), query = opt('--query', ''), shots = opt('--shots'), port = Number(opt('--port', '8897'));
const server = spawn(process.execPath, [path.join(root, 'perf-review/lib/site-server.mjs'), root, String(port), pagePath, opt('--compare', '')], { stdio: ['ignore', 'pipe', 'inherit'] });
await new Promise(done => server.stdout.once('data', done));
const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist'] });
const sleep = ms => new Promise(done => setTimeout(done, ms));
if (shots) fs.mkdirSync(shots, { recursive: true });

const WATCH = () => {
  const app = window.__chroniclesApp, base = u => (u || '').split('/').pop(), W = window.__watch = { empty: 0, frames: 0, bad: [], cuts: [], history: [], asked: [] };
  // Jumps can change the picture several times between two frames; those pictures were asked for too.
  new MutationObserver(list => { for (const m of list) { const name = base(m.oldValue); if (name && !W.asked.includes(name)) W.asked.push(name); } }).observe(app.frame, { attributes: true, attributeFilter: ['src'], attributeOldValue: true });
  const look = () => {
    const img = app.frame, canvas = app.picture.depth.canvas, video = app.picture.video, wanted = !video.hidden && app.picture.image.hidden ? 'video' : base(img.getAttribute('src'));
    const active = !app.picture.element.hidden && (!img.hidden || !video.hidden) && app.phase !== 'idle' && wanted;
    if (active) {
      W.frames++;
      if (W.history.at(-1) !== wanted) W.history.push(wanted);
      const shown = [...app.picture.element.querySelectorAll('img,canvas,video')].filter(e => { const s = getComputedStyle(e); return e.getClientRects().length && s.visibility !== 'hidden' && (e.tagName === 'IMG' ? e.complete && e.naturalWidth : e.tagName === 'VIDEO' ? e.readyState >= 2 : true); })
        .map(e => e.tagName === 'IMG' ? base(e.getAttribute('src')) : e === canvas ? base(canvas.dataset.depthSource) : e.tagName === 'VIDEO' ? 'video' : 'still');
      const before = Boolean(document.querySelector('.chronicles-previous-picture'));
      if (!shown.length && !before) W.empty++;
      for (const name of shown) if (name !== 'still' && !W.history.includes(name) && !W.asked.includes(name)) W.bad.push(name);
      const top = shown.at(-1); if (W.cuts.at(-1)?.shown !== top) W.cuts.push({ at: +app.time.toFixed(2), scene: app.sceneId, wanted, shown: top });
    }
    requestAnimationFrame(look);
  };
  requestAnimationFrame(look);
};
async function open(p, q) {
  const page = await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage(); page.errors = [];
  page.on('pageerror', e => page.errors.push(String(e).slice(0, 200)));
  await page.goto(`http://127.0.0.1:${port}/${p}${q ? '?' + q : ''}`);
  await page.waitForFunction(() => window.__chroniclesApp && window.__movieAppReady && !window.__chroniclesApp.overlayButton.disabled, null, { timeout: 30000 });
  await page.evaluate(WATCH); await page.evaluate(() => window.__chroniclesApp.overlayButton.click());
  return page;
}
const state = page => page.evaluate(() => { const a = window.__chroniclesApp; return { time: a.time, scene: a.sceneId, wanted: (a.frame.getAttribute('src') || '').split('/').pop(), shown: (a.frame.dataset.shown || a.picture.depth.canvas.dataset.depthSource || '').split('/').pop(), mode: a.picture.depth.canvas.dataset.depthMode, clip: a.picture.element.style.clipPath, previous: !!document.querySelector('.chronicles-previous-picture'), video: !a.picture.video.hidden && a.picture.image.hidden, videoTime: a.picture.video.currentTime }; });
const settle = page => page.waitForFunction(() => { const a = window.__chroniclesApp, i = a.frame; return a.picture.image.hidden || (i.dataset.shown ?? a.picture.depth.canvas.dataset.depthSource) === i.getAttribute('src'); }, null, { timeout: 8000 }).catch(() => {});
const shoot = async (page, name) => { const png = await page.screenshot({ type: 'png' }); if (shots) fs.writeFileSync(path.join(shots, name + '.png'), png); return png; };
const report = {};
try {
  if (opt('--compare')) {
    // Same film time, film paused: the camera path depends on film time only.
    const pages = await Promise.all([open(opt('--compare'), ''), open(pagePath, query)]);
    const helper = await browser.newPage(), moments = [2, 6, 11, 16, 22, 28, 36, 48];
    report.compare = [];
    for (const t of moments) {
      const pngs = [];
      for (const [i, page] of pages.entries()) {
        await page.evaluate(([t, s]) => { const a = window.__chroniclesApp; a.pause(); if (s && a.sceneId !== s) a.seekRecorded(a.project.sequence.findIndex(n => n.sceneId === s), 0); a.seekAudio(t); }, [t, opt('--scene', '')]); await settle(page); await sleep(350);
        await page.addStyleTag({ content: '.chronicles-shell>*:not(.chronicles-stage),.chronicles-overlay{opacity:0!important}' }).catch(() => {});
        pngs.push((await shoot(page, `${i ? 'new' : 'old'}-${t}`)).toString('base64'));
      }
      const s = await state(pages[1]);
      report.compare.push({ t, picture: s.shown.slice(0, 32), mode: s.mode, ...await helper.evaluate(async pngs => {
        const data = await Promise.all(pngs.map(async p => { const i = new Image(); i.src = 'data:image/png;base64,' + p; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const x = c.getContext('2d'); x.drawImage(i, 0, 0); return x.getImageData(0, 0, c.width, Math.floor(c.height * .72)).data; }));
        let sum = 0, big = 0; const [a, b] = data; for (let n = 0; n < a.length; n += 4) { const d = (Math.abs(a[n] - b[n]) + Math.abs(a[n + 1] - b[n + 1]) + Math.abs(a[n + 2] - b[n + 2])) / 3; sum += d; if (d > 24) big++; }
        return { meanDiff: +(sum / (a.length / 4)).toFixed(2), visiblyDifferentPct: +(100 * big / (a.length / 4)).toFixed(2) };
      }, pngs) });
    }
    report.errors = pages.flatMap(p => p.errors);
  } else {
    const page = await open(pagePath, query);
    const go = (sceneId, t) => page.evaluate(([sceneId, t]) => { const a = window.__chroniclesApp, r = a.project.sequence.findIndex(n => n.sceneId === sceneId || a.project.stops.some(s => s.id === n.stopId && [s.handoffSceneId, s.gameSceneId].includes(sceneId))); a.seekRecorded(r, t); a.play(); }, [sceneId, t]);
    // Moments are given for a 50 s scene and scaled to the real one.
    const length = scene => page.evaluate(s => { const a = window.__chroniclesApp; return a.routeDurations[a.project.sequence.findIndex(n => n.sceneId === s)]; }, scene);
    const scenes = opt('--scene') ? [opt('--scene')] : await page.evaluate(() => window.__chroniclesApp.project.sequence.filter(n => n.kind === 'scene').map(n => n.sceneId));
    await sleep(2500); await shoot(page, '1-start'); report.start = await state(page);
    // Pause: neither the film nor the picture moves.
    await page.evaluate(() => window.__chroniclesApp.pause()); await sleep(200);
    const still = await page.evaluate(() => { const a = window.__chroniclesApp; return [a.time, a.picture.depth.canvas.dataset.camera, a.picture.depth.flat?.element.innerHTML].join(); }); await sleep(700);
    report.pauseHolds = still === await page.evaluate(() => { const a = window.__chroniclesApp; return [a.time, a.picture.depth.canvas.dataset.camera, a.picture.depth.flat?.element.innerHTML].join(); });
    // Jumps, including a burst faster than loading.
    const span = Math.min(1, await length(scenes[0]) * .9 / 50);
    report.jumps = [];
    for (const t of [20, 5, 40, 12].map(t => t * span)) { await go(scenes[0], t); await settle(page); await sleep(150); const s = await state(page); report.jumps.push({ t: +t.toFixed(1), ok: s.video || s.wanted === s.shown, shown: s.video ? 'video' : s.shown.slice(0, 30) }); }
    for (let i = 0; i < 12; i++) { await go(scenes[0], ((i * 17) % 50) * span); await sleep(40); }
    await settle(page); await sleep(100); { const s = await state(page); report.burst = s.video || s.wanted === s.shown; }
    // Chapter wipes are not used by this demo: give its cuts one and play across it.
    const cut = await page.evaluate(scene => { const a = window.__chroniclesApp, seen = []; const W = window.__watch; a.project.clips.filter(c => c.kind === 'frame').forEach(c => { c.transition = { type: 'circle_iris', duration: 1.6 }; }); return W.cuts.filter(c => c.scene === scene && c.at > 3).map(c => c.at); }, scenes[0]);
    const firstCut = await page.evaluate(scene => { const a = window.__chroniclesApp; a.seekRecorded(a.project.sequence.findIndex(n => n.sceneId === scene), 1); a.pause(); const start = a.frame.getAttribute('src'); for (let t = 1; t < 60; t += .1) { a.seekAudio(t); if (a.frame.getAttribute('src') !== start) return +t.toFixed(1); } return null; }, scenes[0]);
    if (firstCut) {
      await go(scenes[0], firstCut - 1); await sleep(100); const seen = [];
      for (let i = 0; i < 14; i++) { const s = await state(page); seen.push(s); if (s.previous && /circle\([1-9]/.test(s.clip) && !report.wipe) { report.wipe = { at: firstCut, clip: s.clip }; await shoot(page, '2-wipe'); } await sleep(180); }
      report.wipeEndsClean = await state(page).then(s => !s.clip && !s.previous && s.wanted === s.shown);
    }
    // The video insert, entered and left by normal playback.
    const insert = await page.evaluate(() => { const a = window.__chroniclesApp, videos = new Set(a.project.assets.filter(x => x.kind === 'video').map(x => x.id)); a.project.clips.forEach(c => { delete c.transition; }); const c = a.project.clips.find(c => c.kind === 'frame' && videos.has(c.assetId)); return c && c.sceneId; });
    if (insert) {
      const at = await page.evaluate(scene => { const a = window.__chroniclesApp; a.seekRecorded(a.project.sequence.findIndex(n => n.sceneId === scene), .5); a.pause(); for (let t = .5; t < 90; t += .1) { a.seekAudio(t); if (!a.picture.video.hidden) return +t.toFixed(1); } return null; }, insert);
      await go(insert, at - 1.2); await sleep(3200); report.video = { at, ...(({ video, videoTime }) => ({ playing: video, videoTime: +videoTime.toFixed(1) }))(await state(page)) }; await shoot(page, '3-video');
      await sleep(9500); const s = await state(page); report.afterVideo = { ok: !s.video && s.wanted === s.shown, shown: s.shown.slice(0, 30) }; await shoot(page, '4-after-video');
    }
    const W = await page.evaluate(() => window.__watch);
    Object.assign(report, { mode: (await state(page)).mode, framesChecked: W.frames, emptyFrames: W.empty, earlyPictures: [...new Set(W.bad)], errors: page.errors });
  }
} finally { await browser.close(); server.kill(); }
console.log(JSON.stringify(report, null, 1));
