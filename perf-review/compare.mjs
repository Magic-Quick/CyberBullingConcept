#!/usr/bin/env node
// Compare a suite run with a baseline and flag regressions by thresholds.json.
//   node compare.mjs baseline/2026-12-18 results/my-build                      same points, new build vs baseline
//   node compare.mjs baseline/2026-12-18 baseline/2026-12-18 --pair film-previous-cpu1:film-game-cpu1   v1.0 vs v2.0
// Options: --thresholds thresholds.json  --md report.md (also write the table)  --all (list unchanged metrics too)
// Exit code: 0 no regressions, 1 regressions or broken invariants, 2 usage error.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opt = (k, d = null) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : d; };
const pairs = argv.flatMap((a, i) => (a === '--pair' ? [argv[i + 1]] : []));
const positional = argv.filter((a, i) => !a.startsWith('--') && !argv[i - 1]?.startsWith('--'));
if (positional.length < 2) { console.error('usage: node compare.mjs <baseline dir|summary.json> <candidate dir|summary.json> [--pair A:B]… [--md out.md] [--all]'); process.exit(2); }
const load = (p) => JSON.parse(fs.readFileSync(fs.statSync(p).isDirectory() ? path.join(p, 'summary.json') : p, 'utf8'));
const base = load(positional[0]), cand = load(positional[1]);
const rules = JSON.parse(fs.readFileSync(opt('--thresholds', path.join(here, 'thresholds.json')), 'utf8')).rules.map((r) => ({ ...r, re: new RegExp(r.match) }));

const split = (key) => { const i = key.indexOf('.'); return [key.slice(0, i), key.slice(i + 1)]; };
const points = pairs.length ? pairs.map((p) => p.split(':')) : [...new Set(Object.keys(base.metrics).map((k) => split(k)[0]))].filter((p) => Object.keys(cand.metrics).some((k) => k.startsWith(p + '.'))).map((p) => [p, p]);

const rows = [], broken = [];
for (const [a, b] of points) {
  for (const [key, bv] of Object.entries(base.metrics)) {
    const [pt, metric] = split(key);
    if (pt !== a) continue;
    const nv = cand.metrics[`${b}.${metric}`];
    if (typeof bv !== 'number' || typeof nv !== 'number') continue;
    const rule = rules.find((r) => r.re.test(metric));
    const delta = nv - bv;
    let verdict = 'ok';
    if (rule) {
      const limit = Math.max(rule.abs, Math.abs(bv) * rule.rel);
      if (delta > limit) verdict = 'REGRESSION';
      else if (-delta > limit && delta !== 0) verdict = 'improved';
    }
    rows.push({ point: a === b ? a : `${a} → ${b}`, metric, base: bv, new: nv, delta: +delta.toFixed(1), verdict });
  }
  for (const [key, bv] of Object.entries(base.invariants)) {
    const [pt, inv] = split(key);
    if (pt !== a) continue;
    const nv = cand.invariants[`${b}.${inv}`];
    if (nv === undefined) continue;
    if (bv && !nv) broken.push({ point: a === b ? a : `${a} → ${b}`, invariant: inv, was: bv, now: nv, verdict: 'BROKEN' });
    else if (!bv && nv) broken.push({ point: a === b ? a : `${a} → ${b}`, invariant: inv, was: bv, now: nv, verdict: 'fixed' });
  }
}
// Invariants failing in the candidate regardless of the baseline (known bugs stay visible).
const failing = Object.entries(cand.invariants).filter(([, v]) => !v).map(([k]) => k);
const order = { REGRESSION: 0, improved: 1, ok: 2 };
rows.sort((x, y) => order[x.verdict] - order[y.verdict] || Math.abs(y.delta) - Math.abs(x.delta));
const shown = argv.includes('--all') ? rows : rows.filter((r) => r.verdict !== 'ok');
const regressions = rows.filter((r) => r.verdict === 'REGRESSION');
const brokenNow = broken.filter((b) => b.verdict === 'BROKEN');

const md = [
  `# Сравнение: ${base.dir} → ${cand.dir}`, '',
  `Регрессий: **${regressions.length}**, сломанных инвариантов: **${brokenNow.length}**, улучшений: ${rows.filter((r) => r.verdict === 'improved').length}, без изменений: ${rows.filter((r) => r.verdict === 'ok').length}.`, '',
  ...(broken.length ? ['## Инварианты', '', '| Точка | Инвариант | Было | Стало | |', '|---|---|---|---|---|', ...broken.map((b) => `| ${b.point} | ${b.invariant} | ${b.was} | ${b.now} | ${b.verdict} |`), ''] : []),
  ...(failing.length ? ['## Не выполняются в новом прогоне', '', ...failing.map((k) => `- \`${k}\``), ''] : []),
  '## Метрики', '', '| Точка | Метрика | База | Новое | Δ | Вердикт |', '|---|---|---|---|---|---|',
  ...shown.map((r) => `| ${r.point} | ${r.metric} | ${r.base} | ${r.new} | ${r.delta > 0 ? '+' : ''}${r.delta} | ${r.verdict} |`),
].join('\n');
console.log(md);
if (opt('--md')) fs.writeFileSync(opt('--md'), md + '\n');
process.exit(regressions.length || brokenNow.length ? 1 : 0);
