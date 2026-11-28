/** Audit the frozen player, including screenshots displayed outside its shot list. */
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadModules } from './restore_v1_music.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'repo/package.json'));
const ts = require('typescript');

export function readV1Screenshots() {
  const bytes = fs.readFileSync(path.join(root, 'game-previous.html'));
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  if (sha256 !== 'd7d8cae1e1d186a4aea52c35525bdcdfac6ff7429a3069bafe966b3e68d34240') throw new Error('Frozen V1 changed');
  const script = bytes.toString('utf8').match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)[1];
  const tree = ts.createSourceFile('v1.js', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  const keys = new Map();
  const add = (key, source) => keys.set(key, [...new Set([...(keys.get(key) ?? []), source])]);
  function visit(node) {
    if (ts.isPropertyAssignment(node)) {
      const name = node.name.getText(tree).replace(/[`'"]/g, '');
      if (['slackKey', 'slackScreenshotKey'].includes(name) && ts.isStringLiteralLike(node.initializer)) add(node.initializer.text, name);
    }
    if (ts.isArrayLiteralExpression(node) && node.elements.length === 4 && node.getText(tree).includes('01_jnghfdbk') && node.getText(tree).includes('triggerTime') === false) {
      for (const item of node.elements) if (ts.isObjectLiteralExpression(item)) {
        const key = item.properties.find(p => p.name?.getText(tree) === 'key')?.initializer;
        if (key && ts.isStringLiteralLike(key)) add(key.text, 'Gorin multi-card row');
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  return { sha256, keys: [...keys].sort().map(([key, sources]) => ({ key, sources })) };
}

export async function auditScreenshots(markdown) {
  const { parseProject, clipRange, activeClips, resolveTime } = await loadModules();
  const { project } = parseProject(markdown);
  const reference = readV1Screenshots();
  const used = new Map();
  for (const clip of project.clips.filter(c => c.kind === 'image' && c.enabled !== false)) {
    const asset = project.assets.find(a => a.id === clip.assetId);
    const range = clipRange(project, clip);
    if (asset?.key && range?.end > range.start) {
      const boundaries=[range.start,range.end];
      for(const frame of project.clips.filter(c=>c.sceneId===clip.sceneId&&c.kind==='frame')){
        const r=clipRange(project,frame);if(r)boundaries.push(r.start,r.end,r.start+(frame.cleanExposure??0));
      }
      const points=[...new Set(boundaries.filter(t=>t>=range.start&&t<=range.end))].sort((a,b)=>a-b),visible=[];
      for(let i=0;i<points.length-1;i++){
        const time=(points[i]+points[i+1])/2,frame=activeClips(project,clip.sceneId,time).filter(c=>c.kind==='frame').at(-1);
        if(frame&&time-(resolveTime(project,frame.sceneId,frame.start)??0)<(frame.cleanExposure??0))continue;
        visible.push({start:points[i],end:points[i+1]});
      }
      if(visible.length)used.set(asset.key,[...(used.get(asset.key)??[]),{id:clip.id,scene:clip.sceneId,...range,visible}]);
    }
  }
  // V1's subtitle metadata used the full thread; the cut list used its two crops.
  const replacements = { '14_feeling_zero': ['14a_feeling_zero', '14b_all_good'] };
  const screenshots = reference.keys.map(entry => {
    const keys = replacements[entry.key] ?? [entry.key];
    const clips = keys.flatMap(key => used.get(key) ?? []);
    return { ...entry, replacementKeys: keys, transferred: keys.every(key => used.has(key)), clips };
  });
  return { frozenV1Sha256: reference.sha256, total: screenshots.length, missing: screenshots.filter(s => !s.transferred).map(s => s.key), screenshots };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const report = await auditScreenshots(fs.readFileSync(path.join(root, 'repo/src/chronicles/default-project.md'), 'utf8'));
  const output = path.join(root, 'scratch/playback-fixes-20261119');
  fs.mkdirSync(output, { recursive: true });
  fs.writeFileSync(path.join(output, 'screenshot-parity.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ total: report.total, missing: report.missing }));
}
