/** Restore the audible V1 score at the corresponding words of the V2 narration.
 * Read-only by default; --apply is an explicit, repeatable music-only migration.
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const require = createRequire(path.join(root, 'repo/package.json'));
const ts = require('typescript');
const expectedV1 = 'd7d8cae1e1d186a4aea52c35525bdcdfac6ff7429a3069bafe966b3e68d34240';
const projectPath = path.join(root, 'repo/src/chronicles/default-project.md');
const digest = text => createHash('sha256').update(text).digest('hex');
const clone = value => JSON.parse(JSON.stringify(value));
const rounded = n => Math.round(n * 1e6) / 1e6;
const sceneRef = offset => ({ type: 'scene', offset });
const utteranceRef = id => ({ type: 'utterance', utteranceId: id, edge: 'start', offset: 0 });

// User-approved changes after V1 restoration must survive a repeated restoration.
export const APPROVED_MUSIC_OVERRIDES = {
  cue_1793975649566: { key: 'trailer_dissonant_warp_stinger', label: 'Варп-стингер · карантинный купол', duration: 4.05 },
};

export async function loadModules() {
  const load = async file => {
    const source = fs.readFileSync(path.join(root, 'repo/src/chronicles', file), 'utf8');
    const js = ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText;
    return import('data:text/javascript;base64,' + Buffer.from(js).toString('base64'));
  };
  return { ...await load('markdown.ts'), ...await load('timeline.ts') };
}

export function readV1Reference() {
  const bytes = fs.readFileSync(path.join(root, 'game-previous.html'));
  if (digest(bytes) !== expectedV1) throw new Error('Frozen V1 fingerprint differs; do not use another build as reference.');
  const script = bytes.toString('utf8').match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)[1];
  const tree = ts.createSourceFile('v1.js', script, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  let cues;
  function visit(node) {
    if (ts.isObjectLiteralExpression(node) && node.properties.some(p => p.name?.getText(tree).replace(/[`'"]/g, '') === 'prologue_space') && node.getText(tree).includes('cue_prologue_warp_daemon_screamer')) {
      cues = vm.runInNewContext('(' + node.getText(tree) + ')');
    }
    ts.forEachChild(node, visit);
  }
  visit(tree);
  if (!cues) throw new Error('The audible PremiereAudioDirector score is missing from V1.');
  return { sha256: expectedV1, cues };
}

// Words, not old seconds: the text has been rewritten and several stories moved.
const mappings = [
  ['cue_prologue_warp_daemon_screamer', 'PROLOGUE', 'PROLOGUE.P014'],
  ['cue_prologue_shutters_slam_screamer', 'PROLOGUE', 'PROLOGUE.P019'],
  ['cue_act1_drug', 'INTRO', 'INTRO.P003'],
  ['cue_act1_zombie_screamer', 'INTRO', 'INTRO.P005', 'парализованной'],
  ['cue_act1_fleet_salvo_screamer', 'INTRO', 'INTRO.P007', 'Клиентархи-правконосцы'],
  ['cue_act2_terror_drop', 'ROOM-I', 'ROOM-I.P008'],
  ['cue_act2_space_freeze_screamer', 'ROOM-I', 'ROOM-I.P009'],
  ['cue_1793975211161', 'ROOM-I', 'ROOM-I.P018'],
  ['cue_act2_mickey_reveal_screamer', 'ROOM-I', 'ROOM-I.P021'],
  ['cue_1793975454323', 'ROOM-I', 'ROOM-I.P022'],
  ['cue_act3_corpse_screamer', 'ROOM-II', 'ROOM-II.P007'],
  ['cue_act3_peace_edik', 'ROOM-II', 'ROOM-II.P013'],
  ['cue_act4_morlock_march', 'ROOM-III', 'ROOM-III.КАТАСТРОФА', 'жуткую'],
  ['cue_act4_teeth_horror_screamer', 'ROOM-III', 'ROOM-III.КАТАСТРОФА', 'один'],
  ['cue_act4_facehuggers_screamer', 'ROOM-III', 'ROOM-III.КАТАСТРОФА', 'Когда'],
  ['cue_1793975649566', 'SHARED-I-03', 'I-03.ИСТОРИЯ.ХУХРО.05'],
  ['cue_act4_khukhro_peace', 'SHARED-I-03', 'I-03.ИСТОРИЯ.ХУХРО.05', '«Хухро'],
  ['cue_act5_siege_drop', 'ROOM-IV', 'ROOM-IV.P001'],
  ['cue_act5_autopsy_screamer', 'SHARED-I-02', 'I-02.ИСТОРИЯ.1', 'вивисекцию'],
  ['cue_act5_invasion_terror', 'SHARED-I-02', 'I-02.ИСТОРИЯ.1', 'вивисекцию'],
  ['cue_act5_morlock_march', 'SHARED-I-04', 'I-04.ОБЩЕЕ_ПРОДОЛЖЕНИЕ'],
  ['cue_act5_mavis_crawl_screamer', 'ROOM-IV', 'ROOM-IV.P012'],
  ['cue_act5_nightmare_drop', 'ROOM-IV', 'ROOM-IV.P012'],
  ['cue_act6_rust_bone', 'VERDICT', 'VERDICT.P003'],
  ['cue_act6_tribunal_teeth_screamer', 'VERDICT', 'VERDICT.P004'],
  ['cue_act6_punishment_march', 'VERDICT', 'VERDICT.P007'],
  ['cue_act6_catacombs_screamer', 'VERDICT', 'VERDICT.P009'],
  ['cue_act6_cookie_grace', 'VERDICT', 'VERDICT.P012'],
  ['cue_act6_needle_drop', 'VERDICT', 'VERDICT.P019'],
  ['cue_act6_needle_slam_screamer', 'VERDICT', 'VERDICT.P019'],
  ['cue_act8_outro_terror', 'EPILOGUE', 'EPILOGUE.P007', 'найду,'],
];
const omitted = {
  cue_act3_chronoreactor: 'In V1 its entire 112–120 s interval is masked by the earlier peace cue (first matching cue wins).',
  cue_1793975649568: 'Duplicate cello at the same time/key; V1 plays the first screamer only.',
};

export async function restoreScore(markdown) {
  const { parseProject, serializeProject, resolveTime, clipRange } = await loadModules();
  const p = parseProject(markdown).project, before = clone(p);
  const reference = readV1Reference();
  const byId = new Map(Object.values(reference.cues).flat().map(c => [c.id, c]));
  const durations = JSON.parse(fs.readFileSync(path.join(root, 'data/director/v1_music_source_durations.json'), 'utf8'));
  const normSource = fs.readFileSync(path.join(root, 'repo/src/AmbientManager.ts'), 'utf8');
  const normalizations = new Map([...normSource.matchAll(/^\s*(\w+):\s*\{\s*targetVol:\s*([.\d]+),\s*fadeInSec:\s*([.\d]+),\s*duckAmbientTo:\s*([.\d]+)/gm)].map(m => [m[1], { gain: +m[2], fadeIn: +m[3], duck: +m[4] }]));
  const at = (id, word) => {
    const ref = utteranceRef(id);
    if (word) {
      const u = p.utterances.find(u => u.id === id);
      const index = u?.words.findIndex(w => w.text === word);
      if (index === undefined || index < 0) throw new Error('Unresolved music word: ' + id + ' / ' + word);
      ref.type = 'word'; ref.wordIndex = index;
    }
    return ref;
  };
  const asset = key => {
    let a = p.assets.find(a => a.kind === 'audio' && a.key === key);
    if (!a) { a = { id: 'audio:' + key, kind: 'audio', key }; p.assets.push(a); }
    if (durations[key]) a.duration = durations[key];
    return a.id;
  };
  const narrative = new Set(p.scenes.filter(s => !/^(GAME|HANDOFF)/.test(s.id) && s.id !== 'SONG').map(s => s.id));
  p.clips = p.clips.filter(c => !narrative.has(c.sceneId) || !['A2', 'A3', 'A4', 'A6'].includes(c.trackId));
  const report = [];
  const add = c => { p.clips.push(c); return c; };
  const endOf = id => sceneRef(p.scenes.find(s => s.id === id).duration);
  const trackGain = { titan_forge: 1, desolate_cry: 1.05, rust_and_bone: 1.15, absolute_blackout: 1.1, chronicles_ambient: 1 };
  const base = (id, scene, key, start = sceneRef(0), end = endOf(scene), factor = .28, sourceIn = 0, fadeIn = .8, fadeOut = .8) => add({
    id, sceneId: scene, trackId: 'A2', kind: 'audio', assetId: asset(key), label: 'Атмосфера · v1', start, end,
    loop: true, sourceIn, gain: rounded(factor * trackGain[key]), voiceDuck: .5, fadeIn, fadeOut,
  });
  const opening = p.scenes.find(s => s.id === 'OPENING');
  Object.assign(opening.opening, { trackKey: 'titan_forge', logoDisperseTime: 18, logoFadeOutTime: 21, titleDropTime: 24, titleFadeOutTime: 33.5, cycleStartTime: 35.5, cycleFadeOutTime: 40.5, introEndTime: 45.5 });
  add({ id: 'opening.music', sceneId: 'OPENING', trackId: 'A2', kind: 'audio', assetId: asset('titan_forge'), label: 'Исходная музыка заставки · v1', start: sceneRef(0), duration: 45.5, gain: 1, fadeIn: 1.5, fadeOut: 0 });
  const ship = at('PROLOGUE.P002', 'ковчег-цитадель');
  base('legacyMusic.prologue.carry', 'PROLOGUE', 'titan_forge', sceneRef(0), { ...ship, offset: 5 }, .28, 45.5, 0, 5);
  base('legacyMusic.prologue.ark', 'PROLOGUE', 'rust_and_bone', ship, endOf('PROLOGUE'), .28, 15, 5);
  for (const [scene, key, factor] of [
    ['INTRO', 'absolute_blackout', .25], ['SHARED-I-04', 'rust_and_bone', .28], ['ROOM-I', 'desolate_cry', .28],
    ['ROOM-II', 'rust_and_bone', .28], ['SHARED-I-03', 'titan_forge', .28], ['ROOM-III', 'titan_forge', .28],
    ['SHARED-I-02', 'rust_and_bone', .28], ['ROOM-IV', 'rust_and_bone', .28], ['SHARED-I-05', 'rust_and_bone', .28],
    ['ROOM-V', 'rust_and_bone', .28], ['EPILOGUE', 'desolate_cry', .28],
  ]) base('legacyMusic.base.' + scene, scene, key, sceneRef(0), endOf(scene), factor);
  const reward = at('VERDICT.P012');
  base('legacyMusic.base.VERDICT', 'VERDICT', 'rust_and_bone', sceneRef(0), reward);
  base('legacyMusic.base.REWARD', 'VERDICT', 'chronicles_ambient', reward, endOf('VERDICT'));

  for (let [sourceId, scene, uid, word] of mappings) {
    // Keep V1's actual files and order: the shield accent is later than "care".
    const dome = ['cue_1793975649566','cue_act4_khukhro_peace'].includes(sourceId);
    if (dome) {
      uid = p.utterances.find(u => u.text.startsWith('Горин проявил заботу')).id;
      scene = p.scenes.find(s => s.utteranceIds.includes(uid)).id;
      word = sourceId === 'cue_1793975649566'?'защитный':'«Хухро';
    }
    const cue = byId.get(sourceId); if (!cue) throw new Error('Missing reference cue ' + sourceId);
    const n = normalizations.get(cue.cueKey); if (!n) throw new Error('Uncalibrated cue ' + cue.cueKey);
    const screamer = cue.type === 'screamer';
    const clip = add({ id: 'legacyMusic.' + sourceId, event: 'V1:' + sourceId, sceneId: scene, trackId: screamer ? 'A6' : cue.type === 'peace' ? 'A4' : 'A3', kind: screamer ? 'sfx' : 'audio', assetId: asset(cue.cueKey), label: cue.title.replace(/^[^\p{L}]+/u, ''), start: at(uid, word), end: endOf(scene), duration: cue.duration, sourceIn: 0, loop: false,
      gain: rounded(n.gain * (cue.type === 'peace' ? 1 : 1.25) * (cue.customGain ?? 1) / (screamer ? .85 : 1)), fadeIn: screamer ? .02 : n.fadeIn, fadeOut: .35,
      ...(screamer ? { voiceDuck: .45 } : { duckBaseTo: n.duck }),
    });
    const override = APPROVED_MUSIC_OVERRIDES[sourceId];
    if (override) { clip.assetId = asset(override.key); clip.label = override.label; clip.duration = Math.min(cue.duration, override.duration); }
    if (dome) {
      const ids=p.scenes.find(s=>s.id===scene).utteranceIds, last=ids[ids.indexOf(uid)+2];
      clip.end={...utteranceRef(last),edge:'end'};
    }
    if (sourceId === 'cue_1793975211161') clip.end = { ...at('ROOM-I.P022'), offset: -.4 };
    if (sourceId === 'cue_act4_morlock_march') clip.end = at('ROOM-III.КРИСТИАН');
    if (['cue_act4_teeth_horror_screamer','cue_act4_facehuggers_screamer'].includes(sourceId)) clip.end=clone(p.clips.find(c=>c.id==='ROOM-III.L772').start);
    if (sourceId === 'cue_act6_rust_bone') clip.end = at('VERDICT.P007');
    if (sourceId === 'cue_act6_punishment_march') clip.end = reward;
    if (sourceId === 'cue_act6_cookie_grace') clip.end = at('VERDICT.P019');
    report.push({ sourceId, sourceAct: cue.actId, key: override?.key ?? cue.cueKey, ...(override ? { originalKey: cue.cueKey } : {}), type: cue.type, scene, anchor: { uid, word }, ...clipRange(p, clip) });
  }
  // Newly written results have no V1 counterpart: retain their approved warm track,
  // entering on the achievement, not while the preceding disaster is described.
  add({ id: 'legacyMusic.new.results', sceneId: 'ROOM-V', trackId: 'A4', kind: 'audio', assetId: asset('peace_06_chronicles_playbox_warm_culmination_25s'), label: 'Итог месяца · передышка после победы', start: at('ROOM-V.P003'), end: endOf('ROOM-V'), duration: 25, gain: .26, fadeIn: .4, fadeOut: .35, duckBaseTo: 0 });
  // Only new chapter entries receive transitions. Their sound follows the matching
  // V1 story; moved intra-chapter stories do not acquire an extra transition.
  for (const [scene, key] of [
    ['INTRO', 'trailer_tension_riser_to_brutal_cut'], ['ROOM-I', 'trailer_braam_sub_drop'],
    ['ROOM-II', 'melodic_tension_mournful_vocal_drone'], ['ROOM-III', 'trailer_braam_sub_drop'],
    ['ROOM-IV', 'trailer_tension_riser_to_brutal_cut'], ['ROOM-V', 'trailer_tension_riser_to_brutal_cut'],
    ['VERDICT', 'trailer_braam_sub_drop'], ['EPILOGUE', 'trailer_braam_sub_drop'],
  ]) add({ id: 'transition.' + scene, sceneId: scene, trackId: 'A6', kind: 'sfx', assetId: asset(key), label: 'Звук оптического перехода', start: sceneRef(0), duration: Math.min(8, durations[key]), gain: .7 });
  const unaccounted = [...byId.keys()].filter(id => !mappings.some(m => m[0] === id) && !omitted[id]);
  if (unaccounted.length) throw new Error('Unaccounted V1 cues: ' + unaccounted.join(', '));
  const next = serializeProject(p, markdown);
  if (JSON.stringify(before.utterances) !== JSON.stringify(p.utterances)) throw new Error('Music migration changed narration.');
  const protectedClips = x => x.clips.filter(c => !narrative.has(c.sceneId) || !['A2', 'A3', 'A4', 'A6'].includes(c.trackId));
  if (JSON.stringify(protectedClips(before)) !== JSON.stringify(protectedClips(p))) throw new Error('Music migration changed a game, picture or speech clip.');
  return { markdown: next, project: p, report: { baselineSHA256: reference.sha256, restored: report, omitted }, before };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const source = fs.readFileSync(projectPath, 'utf8');
  const result = await restoreScore(source);
  if (process.argv.includes('--apply')) {
    if (fs.readFileSync(projectPath, 'utf8') !== source) throw new Error('Project changed during migration.');
    fs.writeFileSync(projectPath, result.markdown);
    fs.writeFileSync(path.join(root, 'data/director/v1_music_parity.json'), JSON.stringify(result.report, null, 2) + '\n');
  } else if (result.markdown !== source.replace(/\r\n?/g, '\n')) {
    throw new Error('Current score differs from the V1 restoration. Run with --apply only for an intentional restoration.');
  }
  console.log(JSON.stringify({ restored: result.report.restored.length, omitted: result.report.omitted, applied: process.argv.includes('--apply') }, null, 2));
}
