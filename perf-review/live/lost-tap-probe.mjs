#!/usr/bin/env node
// Does a vote tap survive when snapshots arrive during the press? play.mjs rebuilds #playView with innerHTML
// on every snapshot, so the pressed button can be replaced between press and release.
// Own server (server mode) on --port, N Node bots voting in a loop to generate snapshot traffic.
//   node live/lost-tap-probe.mjs --port 8893 --players 40 --attempts 20
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeBot } from './node-bots.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(opt('--port', '8893')), N = Number(opt('--players', '40')), ATTEMPTS = Number(opt('--attempts', '20')), HOLD = Number(opt('--hold', '120'));
const GAP = Number(opt('--gap', '25')); // ms between bot votes during the press: 25 ≈ 30 snapshots/s, 120 ≈ 8/s
const BASE = `http://127.0.0.1:${PORT}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
process.on('exit', () => server?.kill());
const server = spawn(process.execPath, [path.resolve(here, '../../interactive_game/server.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { if ((await fetch(`${BASE}/api/health`)).ok) break; } catch {} await sleep(100); }
const post = async (p, b) => (await fetch(BASE + p, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) })).json();
const host = (action, extra = {}) => post('/api/host/action', { action, ...extra });
await host('reset_session', { keepPlayers: false });
const bots = Array.from({ length: N }, (_, i) => new NodeBot(BASE, i));
for (const b of bots) { await b.register(); b.open(); }
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = {};
for (const input of (opt('--inputs', 'mouse,touch')).split(',')) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: input === 'touch', hasTouch: input === 'touch' });
  const page = await ctx.newPage(); const cdp = await ctx.newCDPSession(page);
  await page.goto(`${BASE}/interactive_game/play.html`);
  await page.waitForSelector('#registerForm button:not([disabled])');
  await page.fill('#slackNameInput', `Tap ${input}`); await page.click('#registerForm button');
  await page.waitForSelector('#playView:not(.hidden)');
  const me = await page.evaluate(() => JSON.parse(localStorage.getItem('plbx_live_player_info_v1')).id);
  // Diagnostics: did a click reach an option button, and how many times was #playView rebuilt during the press?
  await page.evaluate(() => { window.__clicks = 0; window.__downs = 0; window.__rebuilds = 0;
    document.addEventListener('click', (e) => { if (e.target.closest?.('[data-opt]')) window.__clicks++; }, true);
    document.addEventListener('pointerdown', () => { window.__downs++; window.__rebuildsAtDown = window.__rebuilds; }, true);
    new MutationObserver(() => window.__rebuilds++).observe(document.getElementById('playView'), { childList: true }); });
  await host('start_prologue', { stage: 'prologue' });
  for (const traffic of [false, true]) {
    let ok = 0; const diag = [];
    for (let a = 0; a < ATTEMPTS; a++) {
      const key = `tap-${input}-${traffic}-${a}`;
      await host('sync_embedded_game', { payload: { active: true, key, kind: 'choices', show: 'millionaire', question: 'Проба нажатия', options: ['A', 'B', 'C', 'D'].map((id) => ({ id, label: 'Вариант ' + id })), attemptSig: 'open:A,B,C,D' } });
      await page.waitForSelector('[data-opt="B"]:not([disabled])', { timeout: 5000 });
      await sleep(300);
      let box = null; // the button is re-created by every snapshot: query its box fresh
      for (let k = 0; k < 20 && !box; k++) box = await page.locator('[data-opt="B"]').boundingBox().catch(() => null);
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      // Snapshot traffic: bots vote one after another (each vote = one broadcast) during the press.
      let stop = false;
      const storm = traffic ? (async () => { let i = 0; while (!stop) { await bots[i % N].vote('ACD'[i % 3]); i++; await sleep(GAP); } })() : null;
      await sleep(40);
      if (input === 'mouse') { await page.mouse.move(x, y); await page.mouse.down(); await sleep(HOLD); await page.mouse.up(); }
      else {
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] }); await sleep(HOLD);
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
      }
      await sleep(500); stop = true; await storm;
      const st = await (await fetch(`${BASE}/api/state`)).json();
      if (st.votedPlayerIds.includes(me)) ok++;
      diag.push(await page.evaluate(() => [window.__clicks, window.__downs, window.__rebuilds - (window.__rebuildsAtDown ?? 0)]));
    }
    results[`${input}${traffic ? '+snapshots' : ''}`] = `${ok}/${ATTEMPTS}`;
    results[`${input}${traffic ? '+snapshots' : ''}:rebuildsAfterPress`] = diag.map((d) => `${d[0]}c${d[2]}r`).join(" ");
    await page.evaluate(() => { window.__clicks = 0; window.__downs = 0; });
  }
  await ctx.close();
}
console.log(JSON.stringify({ players: N, holdMs: HOLD, gapMs: GAP, votesRegistered: results }, null, 1));
for (const b of bots) b.close();
await browser.close(); server.kill();
