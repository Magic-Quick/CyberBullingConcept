#!/usr/bin/env node
// The fixed review suite. Runs every scenario sequentially (never in parallel: runs disturb each other),
// writes one JSON per run plus summary.json into --out.
//   node run-suite.mjs --out results/2026-12-18-baseline
//   node run-suite.mjs --out results/my-build --only film --builds game          (subset)
//   node run-suite.mjs --out results/quick --quick                                 (smoke: ~8 min)
// Flags: --runs N (film runs per point, medians in summary; default 1) --port 8891 (static) --live-port 8892
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSummary } from './lib/summary.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const flag = (k) => argv.includes(k);
const out = path.resolve(opt('--out', `results/${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}`));
const quick = flag('--quick'), only = opt('--only'), runs = Number(opt('--runs', '1'));
const PORT = Number(opt('--port', '8891')), LIVE_PORT = opt('--live-port', '8892');
const pick = (opt('--builds') || '').split(',').filter(Boolean);
fs.mkdirSync(out, { recursive: true });

// Builds under test. «previous» is the v1.0 baseline, «game» the published v2.x, «newyear» what the live game embeds.
const BUILDS = [
  { key: 'previous', url: '/game-previous.html', scenario: 'scenarios/film-legacy.mjs' },
  { key: 'game', url: '/game.html', scenario: 'scenarios/film-chronicles.mjs' },
  { key: 'newyear', url: '/repo/dist-new-year/index.html', scenario: 'scenarios/film-chronicles.mjs' },
].filter((b) => !pick.length || pick.includes(b.key));
const film = [];
for (const b of BUILDS) {
  for (const cpu of quick ? [1] : b.key === 'previous' ? [1] : [1, 4]) film.push({ ...b, cpu });
}
const live = quick ? [{ mode: 'server', players: 10 }, { mode: 'room', players: 10 }]
  : [{ mode: 'server', players: 10 }, { mode: 'server', players: 40 }, { mode: 'room', players: 10 }, { mode: 'room', players: 40 }];

const run = (args, logFile) => new Promise((resolve) => {
  const p = spawn(process.execPath, args, { cwd: here, stdio: ['ignore', 'pipe', 'pipe'] });
  const log = fs.createWriteStream(logFile);
  p.stdout.pipe(log); p.stderr.on('data', (d) => { log.write(d); process.stderr.write(d); });
  p.on('exit', (code) => resolve(code));
});

// Static server for the film builds (Range support for audio). Its own port, its own process.
const server = spawn(process.execPath, [path.join(repo, 'interactive_game/server.mjs')], { env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
for (let i = 0; i < 50; i++) { try { if ((await fetch(`http://127.0.0.1:${PORT}/api/health`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 100)); }
const manifest = { started: new Date().toISOString(), host: process.platform, node: process.version, git: null, runs: [] };
try { manifest.git = (await new Promise((r) => { const g = spawn('git', ['rev-parse', '--short', 'HEAD'], { cwd: repo }); let s = ''; g.stdout.on('data', (d) => (s += d)); g.on('exit', () => r(s.trim())); })); } catch {}

try {
  if (only !== 'live') for (const f of film) for (let r = 1; r <= runs; r++) {
    const name = `film-${f.key}-cpu${f.cpu}${runs > 1 ? `-r${r}` : ''}`;
    console.error(`\n=== ${name}`);
    const args = ['film-bench.mjs', '--url', `http://127.0.0.1:${PORT}${f.url}`, '--label', name, '--scenario', f.scenario, '--cold', '--cpu', String(f.cpu), '--out', path.join(out, name + '.json'), '--silent'];
    if (quick) args.push('--quick', '--segment', '5');
    const code = await run(args, path.join(out, name + '.log'));
    manifest.runs.push({ name, code });
  }
  if (only !== 'film') for (const l of live) {
    const name = `live-${l.mode}-${l.players}`;
    console.error(`\n=== ${name}`);
    const code = await run(['live-bench.mjs', '--mode', l.mode, '--players', String(l.players), '--port', LIVE_PORT, '--out', path.join(out, name + '.json')], path.join(out, name + '.log'));
    manifest.runs.push({ name, code });
  }
} finally { server.kill(); }
manifest.finished = new Date().toISOString();
fs.writeFileSync(path.join(out, 'manifest.json'), JSON.stringify(manifest, null, 1));
const summary = buildSummary(out);
fs.writeFileSync(path.join(out, 'summary.json'), JSON.stringify(summary, null, 1));
console.error(`\nsummary: ${path.join(out, 'summary.json')}`);
console.log(JSON.stringify(summary.invariants, null, 1));
