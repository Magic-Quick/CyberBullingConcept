#!/usr/bin/env node
// End-to-end live game run: real host tab (film WS-V17 embedded in an iframe), N simulated players,
// one real player page with CPU ×4 (phone approximation). Starts its own server.mjs on --port.
//   node live-bench.mjs --mode room   --players 40 --out results/x/live-room-40.json
//   node live-bench.mjs --mode server --players 10 --out results/x/live-server-10.json
// Room mode talks to the public PeerJS broker 0.peerjs.com with a throw-away room name perf-<random>.
// Server mode runs reset_session on its OWN server instance only (never on a shared one).
import { chromium } from 'playwright-core';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { NodeBot } from './live/node-bots.mjs';
import { summarizeFrames, summarizeTasks, lat, q } from './lib/stats.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes(k);
const MODE = opt('--mode', 'room'), N = Number(opt('--players', '10')), PORT = Number(opt('--port', '8892'));
const out = opt('--out'), label = opt('--label', `live-${MODE}-${N}`), PHONE_CPU = Number(opt('--phone-cpu', '4'));
const SPREAD = Number(opt('--spread', '2000'));
const ROOM = `perf-${Math.random().toString(36).slice(2, 10)}`;
const BASE = `http://127.0.0.1:${PORT}`;
const now = () => performance.timeOrigin + performance.now();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.error(`[${Math.round((Date.now() - T0) / 1000)}s]`, ...a);
const T0 = Date.now();
if (!['room', 'server'].includes(MODE)) { console.error('--mode room|server'); process.exit(2); }

// ---------- own server ----------
let server = null;
const startServer = async () => {
  server = spawn(process.execPath, [path.join(repo, 'interactive_game/server.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: ['ignore', 'ignore', 'pipe'] });
  for (let i = 0; i < 50; i++) { try { const r = await fetch(`${BASE}/api/health`); if (r.ok) return; } catch {} await sleep(100); }
  throw new Error(`server on ${PORT} did not start (port busy?)`);
};
const stopServer = async () => { if (!server) return; const s = server; server = null; s.kill('SIGTERM'); await new Promise((r) => s.once('exit', r)); };
await startServer();
const api = async (p, body) => (await fetch(BASE + p, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {})).json();
if (MODE === 'server') await api('/api/host/action', { action: 'reset_session', keepPlayers: false });

// ---------- browser ----------
const instrument = fs.readFileSync(path.join(here, 'lib/instrument.js'), 'utf8').replace('__PERF_CFG__', JSON.stringify({ cold: false }));
const hostProbe = fs.readFileSync(path.join(here, 'live/host-probe.js'), 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: !flag('--headed'), args: ['--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', '--enable-precise-memory-info'] });
const pageErrors = { host: [], phone: [], bots: [] };
const watch = (page, key) => {
  page.on('pageerror', (e) => pageErrors[key].push(String(e).slice(0, 200)));
  page.on('console', (m) => { if (m.type() === 'error') pageErrors[key].push(`${m.text().slice(0, 160)} @ ${(m.location()?.url || '').replace(BASE, '')}`); });
  page.on('response', (r) => { if (r.status() >= 400) pageErrors[key].push(`HTTP ${r.status()} ${r.url().replace(BASE, '')}`); });
};
const hostCtx = await browser.newContext({ viewport: { width: 1600, height: 900 } });
await hostCtx.addInitScript({ content: instrument }); await hostCtx.addInitScript({ content: hostProbe });
const host = await hostCtx.newPage(); watch(host, 'host');
const q_ = MODE === 'room' ? `?room=${ROOM}` : '';
const R = { kind: 'live', label, mode: MODE, players: N, room: MODE === 'room' ? ROOM : null, phoneCpu: PHONE_CPU, spreadMs: SPREAD };
const setStep = async (s) => { log(s); for (const f of host.frames()) await f.evaluate((s) => window.__perf?.setStep(s), s).catch(() => {}); await phone?.evaluate((s) => window.__perf?.setStep(s), s).catch(() => {}); };
let phone = null;

await host.goto(`${BASE}/interactive_game/host.html${q_}`);
await setStep('host-boot');
const tHostOpen = now();
await host.waitForFunction(() => /LIVE/.test(document.querySelector('#modeBadgeText')?.textContent || ''), null, { timeout: 60000 });
R.hostReadyMs = Math.round(now() - tHostOpen);

// ---------- players join ----------
await setStep('join');
let bots, botIds;
const tJoin = now();
if (MODE === 'room') {
  const botsCtx = await browser.newContext();
  const bp = await botsCtx.newPage(); watch(bp, 'bots');
  await bp.goto(`${BASE}/perf-review/live/bots.html`);
  await bp.waitForFunction(() => document.title === 'perf bots ready');
  const connectMs = await bp.evaluate(([n, room]) => window.bots.start(n, room), [N, ROOM]);
  const reg = await bp.evaluate(() => window.bots.register());
  botIds = await bp.evaluate(() => window.bots.ids());
  R.join = { connectMs: lat(connectMs), registerMs: lat(reg.map((r) => r.ms)), registerFailed: reg.filter((r) => !r.ok).map((r) => r.error) };
  bots = {
    page: bp,
    vote: (i, o) => bp.evaluate(([i, o]) => window.bots.vote(i, o), [i, o]),
    snaps: () => bp.evaluate(() => window.bots.list.map((b) => b.snaps)),
    bytes: () => bp.evaluate(() => window.bots.list.map((b) => b.bytes)),
    hardDrop: (i) => bp.evaluate((i) => window.bots.freeze(i), i),
    leave: (i) => bp.evaluate((i) => window.bots.leave(i), i),
    blip: (i) => bp.evaluate((i) => window.bots.drop(i), i),
  };
} else {
  const list = Array.from({ length: N }, (_, i) => new NodeBot(BASE, i));
  const reg = [];
  for (const b of list) { reg.push(await b.register()); b.open(); }
  botIds = list.map((b) => b.player?.id ?? null);
  R.join = { connectMs: null, registerMs: lat(reg.map((r) => r.ms)), registerFailed: reg.filter((r) => !r.ok).map((r) => r.error) };
  bots = {
    list,
    vote: (i, o) => list[i].vote(o),
    snaps: async () => list.map((b) => b.snaps),
    bytes: async () => list.map((b) => b.bytes),
    hardDrop: async () => {},                  // SSE stays open, the player simply never votes again
    leave: async (i) => list[i].close(),       // tab closed: SSE gone, player stays registered
    blip: async (i) => { list[i].drop(); setTimeout(() => list[i].open(), 3000); }, // EventSource-style retry after 3 s
  };
}
// The phone: real play.html, registration through the form, CPU ×PHONE_CPU.
const phoneCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
await phoneCtx.addInitScript({ content: instrument });
phone = await phoneCtx.newPage(); watch(phone, 'phone');
const phoneCdp = await phoneCtx.newCDPSession(phone);
await phone.goto(`${BASE}/interactive_game/play.html${q_}`);
await phone.waitForSelector('#registerForm button:not([disabled])', { timeout: 60000 });
await phoneCdp.send('Emulation.setCPUThrottlingRate', { rate: PHONE_CPU });
await phone.fill('#slackNameInput', 'Perf Phone');
await phone.click('#registerForm button');
await phone.waitForSelector('#playView:not(.hidden)', { timeout: 30000 });
const phoneId = await phone.evaluate(() => JSON.parse(localStorage.getItem('plbx_live_player_info_v1') || '{}').id);
await phone.evaluate(() => { window.__renders = []; new MutationObserver(() => window.__renders.push(performance.timeOrigin + performance.now())).observe(document.getElementById('playView'), { childList: true }); });
// Roster converges on the host and on every bot.
const total = N + 1;
const hostOnline = () => host.evaluate(() => parseInt(document.getElementById('sidebarPlayerCount')?.textContent || '0', 10));
await host.waitForFunction((n) => parseInt(document.getElementById('sidebarPlayerCount')?.textContent || '0', 10) >= n, total, { timeout: 60000 }).catch(() => {});
R.join.hostRosterMs = Math.round(now() - tJoin);
R.join.hostOnline = await hostOnline();

// ---------- film inside the host tab ----------
const film = () => host.frames().find((f) => f.url().includes('dist-new-year'));
const filmState = async () => film()?.evaluate(() => {
  const a = window.__movieApp; if (!a?.project) return null;
  const n = a.project.sequence[a.route];
  return { route: a.route, id: n ? n.stopId || n.sceneId : null, phase: a.phase, overlay: !a.overlay.hidden && !a.overlayButton.disabled, ready: window.__movieAppReady === true };
}).catch(() => null);
await setStep('film-start');
await host.click('#lobbyStartShowBtn');
for (let i = 0; i < 300 && !(await filmState())?.ready; i++) await sleep(200);
await film().evaluate(() => { const a = window.__movieApp; window.__phaseLog = []; let last = ''; setInterval(() => { if (a.phase !== last) { last = a.phase; window.__phaseLog.push([performance.timeOrigin + performance.now(), a.phase, a.route]); } }, 20); });
await sleep(1500);
await film().click('.chronicles-overlay button');
await sleep(1500);

async function goToGameWait(stopId, maxMs = 150000) {
  const t = Date.now(); let ff = 0;
  while (Date.now() - t < maxMs) {
    const s = await filmState();
    if (!s) { await sleep(300); continue; }
    if (s.id === stopId && s.phase === 'game_wait') return s;
    if (s.id !== stopId && s.phase !== 'end') { await host.keyboard.press('PageDown'); await sleep(500); continue; }
    if ((s.phase === 'host' || s.phase === 'game_done') && s.overlay) { await film().click('.chronicles-overlay button'); await sleep(400); continue; }
    if (['handoff', 'game_intro', 'reaction'].includes(s.phase) && Date.now() - ff > 2500) { await host.keyboard.press('l'); ff = Date.now(); }
    await sleep(250);
  }
  throw new Error(`film did not reach game_wait of ${stopId}`);
}

// ---------- vote round analysis ----------
const hostRecords = () => host.evaluate(() => (window.__live.pub.length ? window.__live.pub.map((r) => [r[0], r[1], r[2], r[3], r[4]]) : window.__live.sse.map((r) => [r[0], r[1], r[2], r[3], r[4]])));
async function voteRound(name, { leaveIdx = [], hardIdx = [], resolveTimeoutMs = 60000 } = {}) {
  const waitAt = (await film().evaluate(() => window.__phaseLog.filter((p) => p[1] === 'game_wait').at(-1)?.[0]));
  // Options reach the players (300 ms host poll → sync_embedded_game → broadcast).
  const live = botIds.map((_, i) => i).filter((i) => !leaveIdx.includes(i) && !hardIdx.includes(i));
  let optionsAt = [];
  for (let k = 0; k < 100; k++) {
    const snaps = await bots.snaps();
    optionsAt = live.map((i) => snaps[i].find((s) => s[0] >= waitAt && s[9] === 1)?.[0] ?? null);
    if (optionsAt.every(Boolean)) break; await sleep(100);
  }
  const phoneOptionsAt = await phone.waitForSelector('[data-opt]', { timeout: 15000 }).then(() => now()).catch(() => null);
  for (const i of hardIdx) await bots.hardDrop(i);
  for (const i of leaveIdx) await bots.leave(i);
  if (hardIdx.length || leaveIdx.length) await sleep(1500);
  const bytes0 = await bots.bytes(), sent0 = await host.evaluate(() => [window.__live.sent, window.__live.sentBytes]);
  const recs0 = (await hostRecords()).length;
  const renders0 = await phone.evaluate(() => window.__renders.length);
  await setStep('vote:' + name);
  // Host votes on the film screen (keyboard B, intercepted by host.mjs), then everybody else.
  const hostVoteAt = now(); await host.keyboard.press('b');
  const votes = await Promise.all([
    ...live.map((i) => sleep(Math.round(((i * 7919) % 1000) / 1000 * SPREAD)).then(() => bots.vote(i, (i % 10) < 7 ? 'B' : 'ACD'[i % 3])).then((r) => ({ ...r, id: botIds[i], i }))),
    sleep(SPREAD / 2).then(async () => { const t = now(); await phone.click('[data-opt="B"]'); return { ok: true, sentAt: t, id: phoneId, i: 'phone' }; }),
  ]);
  const lastVoteAt = Math.max(hostVoteAt, ...votes.map((v) => v.sentAt));
  // Resolution: host decides, then clicks the winning answer inside the film.
  let resolvedHostAt = null, resolvedAllAt = null, filmLeftWaitAt = null;
  const deadline = Date.now() + resolveTimeoutMs;
  while (Date.now() < deadline) {
    const recs = await hostRecords();
    resolvedHostAt ??= recs.find((r) => r[0] >= lastVoteAt - 5 && r[2])?.[0] ?? null;
    const snaps = await bots.snaps();
    const firsts = live.map((i) => snaps[i].find((s) => s[0] >= hostVoteAt && s[5])?.[0] ?? null);
    if (firsts.every(Boolean)) resolvedAllAt = Math.max(...firsts);
    filmLeftWaitAt = await film().evaluate((t) => window.__phaseLog.find((p) => p[0] >= t && p[1] !== 'game_wait')?.[0] ?? null, hostVoteAt);
    if (resolvedAllAt && filmLeftWaitAt) break;
    await sleep(200);
  }
  await sleep(1000);
  await setStep('after:' + name);
  // Per-vote latency: send → host has it → every live player has it.
  const recs = (await hostRecords()).slice(recs0);
  const snaps = await bots.snaps();
  const toHost = [], toAll = [];
  for (const v of votes) {
    if (!v.ok) continue;
    const h = recs.find((r) => r[0] >= v.sentAt - 5 && r[1]?.includes(v.id));
    if (h) toHost.push(h[0] - v.sentAt);
    const seen = live.map((i) => snaps[i].find((s) => s[0] >= v.sentAt - 5 && s[3].includes(v.id))?.[0]);
    if (seen.every(Boolean)) toAll.push(Math.max(...seen) - v.sentAt);
  }
  const bytes1 = await bots.bytes(), sent1 = await host.evaluate(() => [window.__live.sent, window.__live.sentBytes]);
  const roundSnaps = live.map((i) => snaps[i].filter((s) => s[0] >= hostVoteAt).length);
  const finalHost = recs.at(-1);
  const lastBot = live.map((i) => snaps[i].at(-1));
  const res = {
    optionsToPlayersMs: lat(optionsAt.filter(Boolean).map((t) => t - waitAt)), optionsToPhoneMs: phoneOptionsAt ? Math.round(phoneOptionsAt - waitAt) : null,
    votes: votes.length + 1, failedVotes: votes.filter((v) => !v.ok).map((v) => v.error), voteToHostMs: lat(toHost), voteToAllPlayersMs: lat(toAll),
    resolveAfterLastVoteMs: { host: resolvedHostAt ? Math.round(resolvedHostAt - lastVoteAt) : null, allPlayers: resolvedAllAt ? Math.round(resolvedAllAt - lastVoteAt) : null, film: filmLeftWaitAt ? Math.round(filmLeftWaitAt - lastVoteAt) : null },
    fanout: {
      hostMessages: MODE === 'room' ? sent1[0] - sent0[0] : null, hostSentKB: MODE === 'room' ? Math.round((sent1[1] - sent0[1]) / 1024) : null,
      playersReceivedKB: Math.round(live.reduce((a, i) => a + bytes1[i] - bytes0[i], 0) / 1024), snapshotsPerPlayer: q(roundSnaps, 0.5), snapshotKB: +(q(live.map((i) => snaps[i].at(-1)?.[8] || 0), 0.5) / 1024).toFixed(2),
      hostStateWrites: MODE === 'room' ? recs.length : null,
    },
    phone: { renders: (await phone.evaluate(() => window.__renders.length)) - renders0 },
    converge: { hostVoted: finalHost?.[1]?.length ?? null, hostPlayers: finalHost?.[3] ?? null, botsVotedSet: [...new Set(lastBot.map((s) => s?.[3].length))], botsPlayersSet: [...new Set(lastBot.map((s) => s?.[1]))] },
  };
  res.converge.ok = res.converge.botsVotedSet.length === 1 && res.converge.botsVotedSet[0] === res.converge.hostVoted && res.converge.botsPlayersSet.length === 1 && res.converge.botsPlayersSet[0] === res.converge.hostPlayers;
  res.resolved = Boolean(resolvedAllAt);
  return res;
}

let filmPerf = null, hostPerf = null;
async function collectFilmPerf() {
  filmPerf = await film()?.evaluate(() => ({ vsync: window.__perf.vsync, longTasks: window.__perf.longTasks, loaf: window.__perf.loaf })).catch(() => null);
  hostPerf = await host.evaluate(() => ({ longTasks: window.__perf.longTasks, loaf: window.__perf.loaf })).catch(() => null);
}
R.rounds = {};
try {
  // Round 1: everybody online.
  await goToGameWait('NY-R1');
  R.rounds.r1 = await voteRound('r1');
  // Round 2: one player freezes (network gone, nothing closed), one closes the tab.
  await goToGameWait('NY-R3');
  R.rounds.r3_drop = await voteRound('r3', { hardIdx: [0], leaveIdx: [1], resolveTimeoutMs: 60000 });
  R.rounds.r3_drop.dropped = { hard: 1, closed: 1 };
  await collectFilmPerf();
  // Reconnect: a short network blip on player 2.
  await setStep('reconnect');
  const before = (await bots.snaps())[2].length, tBlip = now();
  await bots.blip(2);
  let back = null;
  for (let k = 0; k < 300 && !back; k++) { await sleep(100); const s = (await bots.snaps())[2]; back = s.slice(before).find((x) => x[0] > tBlip + 50)?.[0] ?? null; }
  R.reconnect = { firstSnapshotMs: back ? Math.round(back - tBlip) : null };
  // Host tab reload (room) / server restart (server).
  await setStep('restart');
  const rosterBefore = (await bots.snaps()).map((s) => s.at(-1)?.[6]);
  const tR = now();
  if (MODE === 'room') { await host.reload(); await host.waitForFunction(() => /LIVE/.test(document.querySelector('#modeBadgeText')?.textContent || ''), null, { timeout: 90000 }).catch(() => {}); }
  else { await stopServer(); await startServer(); }
  const hostBackMs = Math.round(now() - tR);
  let filmAfter = null;
  if (MODE === 'room') { await sleep(6000); filmAfter = await filmState(); }
  const alive = botIds.map((_, i) => i).filter((i) => i >= 2);
  let firsts = [];
  for (let k = 0; k < 600; k++) {
    const snaps = await bots.snaps();
    firsts = alive.map((i) => snaps[i].find((s) => s[0] > tR + 50)?.[0] ?? null);
    if (firsts.every(Boolean)) break; await sleep(100);
  }
  const snapsAfter = await bots.snaps();
  const phoneRegisterShown = await phone.evaluate(() => !document.getElementById('registerView').classList.contains('hidden'));
  R.restart = {
    what: MODE === 'room' ? 'host tab reload' : 'server.mjs restart', hostBackMs,
    playersBackMs: lat(firsts.filter(Boolean).map((t) => t - tR)), playersNotBack: firsts.filter((x) => !x).length,
    filmAfterRestart: filmAfter && { route: filmAfter.id, phase: filmAfter.phase }, filmPositionLost: MODE === 'room' ? !filmAfter || filmAfter.phase === 'idle' || filmAfter.id !== 'NY-R3' : null,
    rosterKept: alive.length ? alive.every((i) => snapsAfter[i].at(-1)?.[6] === rosterBefore[i] && rosterBefore[i] > 0) : null, playersAfter: snapsAfter[alive[0]]?.at(-1)?.[1] ?? null, phoneAskedToRegisterAgain: phoneRegisterShown,
  };
} catch (e) {
  R.failure = String(e?.message ?? e).slice(0, 400);
  await host.screenshot({ path: (out || 'live').replace(/\.json$/, '') + '.fail.png' }).catch(() => {});
}

// ---------- host tab and phone frame metrics ----------
if (!filmPerf) await collectFilmPerf();
const phonePerf = await phone.evaluate(() => ({ vsync: window.__perf.vsync, longTasks: window.__perf.longTasks, loaf: window.__perf.loaf, gl: window.__perf.gl })).catch(() => null);
const byStep = (vs, re) => summarizeFrames((vs || []).filter((v) => re.test(v[2])));
R.hostFilm = filmPerf && { voting: byStep(filmPerf.vsync, /^vote:r1$/), afterVote: byStep(filmPerf.vsync, /^after:r1$/), filmStart: byStep(filmPerf.vsync, /^film-start$/), longTasksVoting: summarizeTasks(filmPerf.longTasks.filter((l) => /^vote:r1$/.test(l[2]))), loafVoting: filmPerf.loaf.filter((l) => /^vote:r1$/.test(l[4])).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([, d, blk, , s, sc]) => ({ ms: d, blockingMs: blk, step: s, scripts: sc })) };
R.hostTab = hostPerf && { longTasks: summarizeTasks(hostPerf.longTasks), loafTop: hostPerf.loaf.sort((a, b) => b[1] - a[1]).slice(0, 6).map(([, d, blk, , s, sc]) => ({ ms: d, blockingMs: blk, step: s, scripts: sc })) };
R.phone = phonePerf && { cpu: PHONE_CPU, voting: byStep(phonePerf.vsync, /^vote:r1$/), longTasks: summarizeTasks(phonePerf.longTasks), loafTop: phonePerf.loaf.sort((a, b) => b[1] - a[1]).slice(0, 5).map(([, d, blk, , s, sc]) => ({ ms: d, blockingMs: blk, step: s, scripts: sc })), glContexts: phonePerf.gl.contexts, texUploads: phonePerf.gl.texUploads, texUploadMs: +phonePerf.gl.texUploadMs.toFixed(1), liveTexMB: +(phonePerf.gl.liveTexBytes / 1048576).toFixed(1) };
R.errors = Object.fromEntries(Object.entries(pageErrors).map(([k, v]) => [k, [...new Set(v)].slice(0, 15)]));
const r1 = R.rounds.r1, r3 = R.rounds.r3_drop;
R.invariants = {
  completed: !R.failure,
  countsConverge: r1 ? r1.converge.ok : false,
  roundResolves: r1 ? r1.resolved : false,
  noHangOnDroppedPlayer: r3 ? r3.resolved && (r3.resolveAfterLastVoteMs.allPlayers ?? Infinity) < 10000 : false,
  reconnectUnder10s: R.reconnect ? (R.reconnect.firstSnapshotMs ?? Infinity) < 10000 : false,
  restartKeepsRoster: R.restart ? R.restart.rosterKept : false,
  // favicon, the author-only project API and SSE streams cut by the restart test itself are expected.
  noPageErrors: Object.values(R.errors).every((v) => !v.some((e) => !/favicon|api\/chronicles|ERR_INCOMPLETE_CHUNKED_ENCODING @ \/api\/events/.test(e))),
};
R.wallSec = Math.round((Date.now() - T0) / 1000);
await browser.close();
await stopServer();
if (out) { fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true }); fs.writeFileSync(out, JSON.stringify(R, null, 1)); }
console.log(JSON.stringify({ label, failure: R.failure, join: R.join, r1: r1 && { voteToHostMs: r1.voteToHostMs, voteToAllPlayersMs: r1.voteToAllPlayersMs, resolve: r1.resolveAfterLastVoteMs, fanout: r1.fanout, phone: r1.phone, converge: r1.converge }, r3: r3 && { resolve: r3.resolveAfterLastVoteMs, resolved: r3.resolved }, reconnect: R.reconnect, restart: R.restart, hostFilm: R.hostFilm && { voting: R.hostFilm.voting }, phone: R.phone && { voting: R.phone.voting, longTasks: R.phone.longTasks.count }, invariants: R.invariants }, null, 1));
process.exit(R.failure ? 1 : 0);
