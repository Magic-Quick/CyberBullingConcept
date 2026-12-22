#!/usr/bin/env node
// Micro-benchmark of the per-frame timeline queries ChroniclesApp makes, on the real project
// (repo/src/chronicles/default-project.md) and the real repo/src/chronicles/timeline.ts (Node ≥ 23 strips TS types).
// Compares with a prototype that pre-indexes clips per scene with resolved ranges (what an optimisation would do).
//   node diag-timeline.mjs [--project repo/src/chronicles/default-project.md]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const argv = process.argv.slice(2);
const file = argv[argv.indexOf('--project') + 1] && argv.includes('--project') ? argv[argv.indexOf('--project') + 1] : path.join(repo, 'repo/src/chronicles/default-project.md');
const md = fs.readFileSync(file, 'utf8');
const json = md.slice(md.indexOf('```chronicles-config') + '```chronicles-config'.length, md.lastIndexOf('```'));
const project = JSON.parse(json);
const T = await import(pathToFileURL(path.join(repo, 'repo/src/chronicles/timeline.ts')).href);

// Prototype index: clips by scene with ranges resolved once; Map lookups for tracks.
function buildIndex(p) {
  const tracks = new Map(p.tracks.map((t) => [t.id, t]));
  const byScene = new Map();
  for (const c of p.clips) {
    const r = T.clipRange(p, c);
    if (!r) continue;
    (byScene.get(c.sceneId) || byScene.set(c.sceneId, []).get(c.sceneId)).push({ c, r, order: tracks.get(c.trackId)?.order ?? 0 });
  }
  for (const list of byScene.values()) list.sort((a, b) => a.order - b.order);
  const duration = new Map(p.scenes.map((s) => [s.id, T.sceneDuration(p, s.id)]));
  const kind = new Map(p.scenes.map((s) => [s.id, s.kind]));
  return {
    activeClips(sceneId, time, event) {
      const out = [], game = kind.get(sceneId) === 'game';
      for (const { c, r } of byScene.get(sceneId) || []) {
        if (c.enabled === false || (c.event && c.event !== event && game)) continue;
        const t = tracks.get(c.trackId);
        if (t?.hidden || (t?.muted && (c.kind === 'voice' || c.kind === 'audio' || c.kind === 'sfx'))) continue;
        if (r.end > r.start && time >= r.start && time < r.end) out.push(c);
      }
      return out;
    },
    sceneDuration: (id) => duration.get(id),
  };
}

const bench = (fn, ms = 400) => { let n = 0; const t0 = performance.now(); while (performance.now() - t0 < ms) { fn(n); n++; } return (performance.now() - t0) / n; };
const scenes = project.scenes.filter((s) => s.utteranceIds.length).slice(0, 12);
const tIdx0 = performance.now(); const idx = buildIndex(project); const indexMs = performance.now() - tIdx0;
const rows = [];
for (const s of scenes) {
  const d = T.sceneDuration(project, s.id);
  const at = (n) => (n * 0.0167) % Math.max(1, d);
  const a = bench((n) => T.activeClips(project, s.id, at(n)));
  const b = bench((n) => idx.activeClips(s.id, at(n)));
  const sd = bench(() => T.sceneDuration(project, s.id));
  // Equality check: the prototype must return the same clips.
  const same = [0.1, 0.4, 0.8].every((f) => T.activeClips(project, s.id, d * f).map((c) => c.id).join() === idx.activeClips(s.id, d * f).map((c) => c.id).join());
  rows.push({ scene: s.id, clipsInScene: project.clips.filter((c) => c.sceneId === s.id).length, activeClipsUs: +(a * 1000).toFixed(1), indexedUs: +(b * 1000).toFixed(2), sceneDurationUs: +(sd * 1000).toFixed(1), same });
}
const med = (k) => rows.map((r) => r[k]).sort((x, y) => x - y)[Math.floor(rows.length / 2)];
// Per frame the player calls activeClips once, sceneDuration ≥ 1× (tick) and up to 3× via globalTime→stopTimelineDuration in stops,
// plus audio.sync re-resolving clipRange for every eligible clip. This estimate counts only activeClips + 1 sceneDuration.
console.log(JSON.stringify({
  project: { id: project.id, clips: project.clips.length, scenes: project.scenes.length, utterances: project.utterances.length, assets: project.assets.length },
  indexBuildMs: +indexMs.toFixed(1),
  medianPerFrameUs: { activeClips: med('activeClipsUs'), sceneDuration: med('sceneDurationUs'), indexedActiveClips: med('indexedUs') },
  perFrameAtCpu4Ms: +((med('activeClipsUs') + med('sceneDurationUs')) * 4 / 1000).toFixed(2),
  rows,
}, null, 1));
