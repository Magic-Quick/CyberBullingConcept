// Flattens the per-run JSON files of one suite run into summary.json: {metrics: {key: number}, invariants: {key: bool}}.
// Repeated runs of the same point (…-r1, …-r2) are reduced to their median.
import fs from 'node:fs';
import path from 'node:path';

const med = (a) => { const s = a.filter((x) => typeof x === 'number' && Number.isFinite(x)).sort((x, y) => x - y); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

// Local-only noise: the author's project API answers only on 127.0.0.1, browsers always ask for favicon.ico.
const EXPECTED_CONSOLE = /api\/chronicles\/project|favicon\.ico/;

function filmMetrics(r) {
  const minutes = Math.max(0.1, (r.frames.frames || 0) / (r.frames.fps || 60) / 60); // measured playback time
  const perMin = (v) => (typeof v === 'number' ? +(v / minutes).toFixed(1) : null);
  return {
    'frames.jankMsPerMin': perMin(r.frames.jankMs), 'frames.over50PerMin': perMin(r.frames.over50), 'frames.over100PerMin': perMin(r.frames.over100), 'longTasks.totalMsPerMin': perMin(r.longTasks.totalMs),
    'startup.firstPaintMs': r.startup.firstPaintMs, 'startup.readyMs': r.startup.readyMs, 'startup.loadLongestTaskMs': r.startup.loadLongestTaskMs,
    'frames.p95': r.frames.p95, 'frames.p99': r.frames.p99, 'frames.max': r.frames.max, 'frames.over50': r.frames.over50, 'frames.over100': r.frames.over100, 'frames.jankMs': r.frames.jankMs, 'frames.jsP99': r.frames.jsP99, 'frames.jsMax': r.frames.jsMax,
    'longTasks.count': r.longTasks.count, 'longTasks.totalMs': r.longTasks.totalMs, 'longTasks.worstMs': r.longTasks.worstMs,
    'gpu.contexts': r.gpu.contexts, 'gpu.programsAfterReady': r.gpu.programsAfterReady, 'gpu.texUploadMs': r.gpu.texUploadMs, 'gpu.texUploadWorstMs': r.gpu.texUploadWorstMs, 'gpu.toDataURLMs': r.gpu.toDataURLMs, 'gpu.toDataURLWorstMs': r.gpu.toDataURLWorstMs, 'gpu.peakTexMB': r.gpu.peakTexMB,
    'memory.heapGrowthMB': r.memory.heapGrowthMB, 'memory.nodesGrowth': r.memory.nodesGrowth, 'memory.listenersGrowth': r.memory.listenersGrowth, 'memory.texGrowthMB': r.memory.texGrowthMB, 'memory.endHeapMB': r.memory.end?.heapMB ?? null,
    'sync.driftP95Ms': r.sync?.driftMs?.p95 ?? null, 'sync.driftMaxMs': r.sync?.driftMs?.max ?? null, 'sync.pictureLagP95Ms': r.sync?.pictureLagMs?.p95 ?? null, 'sync.pictureLagMaxMs': r.sync?.pictureLagMs?.max ?? null,
    'errors.console': r.errors.console.filter((e) => !EXPECTED_CONSOLE.test(e)).length, 'errors.unexpected404': r.errors.unexpected404.length,
  };
}
function liveMetrics(r) {
  const r1 = r.rounds?.r1, r3 = r.rounds?.r3_drop;
  return {
    'join.registerP95Ms': r.join?.registerMs?.p95 ?? null, 'join.connectP95Ms': r.join?.connectMs?.p95 ?? null, 'join.hostRosterMs': r.join?.hostRosterMs ?? null,
    'r1.optionsToPlayersP95Ms': r1?.optionsToPlayersMs?.p95 ?? null, 'r1.voteToHostP95Ms': r1?.voteToHostMs?.p95 ?? null, 'r1.voteToAllP95Ms': r1?.voteToAllPlayersMs?.p95 ?? null, 'r1.voteToAllMaxMs': r1?.voteToAllPlayersMs?.max ?? null,
    'r1.resolveAllPlayersMs': r1?.resolveAfterLastVoteMs?.allPlayers ?? null, 'r1.resolveFilmMs': r1?.resolveAfterLastVoteMs?.film ?? null,
    'r1.snapshotsPerPlayer': r1?.fanout?.snapshotsPerPlayer ?? null, 'r1.snapshotKB': r1?.fanout?.snapshotKB ?? null, 'r1.playersReceivedKB': r1?.fanout?.playersReceivedKB ?? null, 'r1.hostSentKB': r1?.fanout?.hostSentKB ?? null, 'r1.phoneRenders': r1?.phone?.renders ?? null,
    'r3drop.resolveAllPlayersMs': r3?.resolveAfterLastVoteMs?.allPlayers ?? null,
    'reconnect.firstSnapshotMs': r.reconnect?.firstSnapshotMs ?? null, 'restart.playersBackP95Ms': r.restart?.playersBackMs?.p95 ?? null,
    'hostFilm.voting.max': r.hostFilm?.voting?.max ?? null, 'hostFilm.voting.over50': r.hostFilm?.voting?.over50 ?? null, 'hostFilm.voting.jankMs': r.hostFilm?.voting?.jankMs ?? null,
    'phone.voting.max': r.phone?.voting?.max ?? null, 'phone.longTasks': r.phone?.longTasks?.count ?? null, 'phone.longTasksWorstMs': r.phone?.longTasks?.worstMs ?? null,
  };
}

export function buildSummary(dir) {
  const groups = {};
  for (const f of fs.readdirSync(dir).filter((f) => /^(film|live)-.*\.json$/.test(f))) {
    const r = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
    const point = f.replace(/\.json$/, '').replace(/-r\d+$/, '');
    (groups[point] ||= []).push(r);
  }
  const metrics = {}, invariants = {}, info = {};
  for (const [point, list] of Object.entries(groups)) {
    const m = list.map((r) => (r.kind === 'film' ? filmMetrics(r) : liveMetrics(r)));
    for (const k of Object.keys(m[0])) metrics[`${point}.${k}`] = med(m.map((x) => x[k]));
    for (const r of list) for (const [k, v] of Object.entries(r.invariants || {})) if (v !== null) invariants[`${point}.${k}`] = (invariants[`${point}.${k}`] ?? true) && v;
    const r0 = list[0];
    info[point] = { runs: list.length, renderer: r0.renderer ?? null, chrome: r0.chrome ?? null, completed: list.every((r) => r.completed !== false && !r.failure) };
  }
  return { dir: path.basename(dir), created: new Date().toISOString(), info, invariants, metrics };
}
