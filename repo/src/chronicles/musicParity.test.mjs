import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { loadModules, readV1Reference, restoreScore, APPROVED_MUSIC_OVERRIDES } from '../../../tools/chronicles/restore_v1_music.mjs';

const { parseProject, resolveTime, clipRange, activeClips, validateProject } = await loadModules();
const markdown = await readFile(new URL('./default-project.md', import.meta.url), 'utf8');
const p = parseProject(markdown).project;
const at = (id, word) => {
  const u = p.utterances.find(u => u.id === id);
  const scene = p.scenes.find(s => s.utteranceIds.includes(id));
  return { scene: scene.id, time: resolveTime(p, scene.id, word ? { type: 'word', utteranceId: id, wordIndex: u.words.findIndex(w => w.text === word), offset: 0 } : { type: 'utterance', utteranceId: id, offset: 0 }) };
};
const musicAt = (id, word, offset = .75) => {
  const point = at(id, word);
  return activeClips(p, point.scene, point.time + offset).filter(c => c.kind === 'audio' && ['A3', 'A4'].includes(c.trackId)).map(c => p.assets.find(a => a.id === c.assetId)?.key);
};

test('the frozen V1 source accounts for every restored cue and is repeatable without changing speech', async () => {
  const reference = readV1Reference();
  const result = await restoreScore(markdown);
  const canonical=project=>({...project,clips:[...project.clips].sort((a,b)=>a.id.localeCompare(b.id))});
  assert.deepEqual(canonical(result.project),canonical(p));
  assert.equal((await restoreScore(result.markdown)).markdown,result.markdown);
  assert.deepEqual(validateProject(p).filter(d => d.severity === 'error'), []);
  for (const c of p.clips.filter(c => c.event?.startsWith('V1:'))) {
    const original = Object.values(reference.cues).flat().find(v => c.event === 'V1:' + v.id);
    assert.ok(original, c.id);
    assert.equal(p.assets.find(a => a.id === c.assetId)?.key, APPROVED_MUSIC_OVERRIDES[original.id]?.key ?? original.cueKey, c.id);
    assert.ok(c.duration <= original.duration, c.id + ': spilled beyond the original excerpt');
  }
  assert.equal(result.report.restored.length, 31);
});

test('warm moments and horror use the actual V1 tracks at their narrative reveals', () => {
  assert.deepEqual(musicAt('ROOM-II.P013'), ['peace_03_pin_drop_silence_gentle_resolution_25s']);
  const dome=p.utterances.find(u=>u.text.startsWith('Горин проявил заботу'));
  assert.deepEqual(musicAt(dome.id), []);
  assert.deepEqual(musicAt(dome.id,'«Хухро'), ['peace_03_pin_drop_silence_gentle_resolution_25s']);
  const shield=p.clips.find(c=>c.id==='legacyMusic.cue_1793975649566');
  assert.equal(shield.assetId,'audio:trailer_dissonant_warp_stinger');
  assert.equal(shield.duration,4.05);
  assert.equal(clipRange(p,shield).start,at(dome.id,'защитный').time);
  assert.deepEqual(musicAt('ROOM-III.КАТАСТРОФА', 'жуткую'), ['dread_10_predator_nightmare_drop_52s']);
  assert.deepEqual(musicAt('ROOM-III.КРИСТИАН'), []);
  assert.deepEqual(musicAt('ROOM-I.P018'), ['dread_10_predator_nightmare_drop_52s']);
  assert.deepEqual(musicAt('ROOM-I.P022'), ['dread_10_predator_nightmare_drop_52s']);
  assert.deepEqual(musicAt('ROOM-IV.P001'), ['dread_05_rust_and_bone_maximum_grimdark_25s']);
  assert.deepEqual(musicAt('ROOM-IV.P012'), ['dread_10_predator_nightmare_drop_52s']);
  assert.deepEqual(musicAt('I-02.ИСТОРИЯ.1', 'вивисекцию'), ['dread_03_predator_instant_terror_drop_25s']);
  assert.deepEqual(musicAt('I-04.ОБЩЕЕ_ПРОДОЛЖЕНИЕ'), ['dread_11_morlock_war_march_climax_50s']);
});

test('the sentence, grace and needle never exchange emotional scores', () => {
  assert.deepEqual(musicAt('VERDICT.P003'), ['dread_10_predator_nightmare_drop_52s']);
  assert.deepEqual(musicAt('VERDICT.P007'), ['dread_11_morlock_war_march_climax_50s']);
  assert.deepEqual(musicAt('VERDICT.P012'), ['peace_08_pin_drop_silence_reward_grace_60s']);
  assert.deepEqual(musicAt('VERDICT.P018'), ['peace_08_pin_drop_silence_reward_grace_60s']);
  assert.deepEqual(musicAt('VERDICT.P019', undefined, -.01), ['peace_08_pin_drop_silence_reward_grace_60s']);
  assert.deepEqual(musicAt('VERDICT.P019'), ['dread_03_predator_instant_terror_drop_25s']);
  assert.deepEqual(musicAt('EPILOGUE.P001'), []);
  assert.deepEqual(musicAt('EPILOGUE.P007', 'найду,'), ['trailer_braam_sub_drop']);
  assert.deepEqual(musicAt('ROOM-V.P002'), []);
  assert.deepEqual(musicAt('ROOM-V.P003'), ['peace_06_chronicles_playbox_warm_culmination_25s']);
});

test('only one emotional cue plays and all V1 cues stop at the story boundary', () => {
  for (const scene of p.scenes.filter(s => !/^(GAME|HANDOFF)/.test(s.id))) {
    const cues = p.clips.filter(c => c.sceneId === scene.id && c.event?.startsWith('V1:'));
    for (const c of cues) {
      const range = clipRange(p, c);
      assert.ok(range.end <= scene.duration + .001, c.id);
      assert.ok(range.end > range.start, c.id);
    }
    for (let time = .01; time < scene.duration; time += .5) {
      const active = activeClips(p, scene.id, time).filter(c => c.kind === 'audio' && ['A3', 'A4'].includes(c.trackId));
      assert.ok(active.length <= 1, `${scene.id} at ${time}: overlapping emotional scores`);
    }
  }
});

test('the opening carries Titan Forge into the prologue, then crossfades at the Ark reveal', () => {
  assert.equal(p.scenes.find(s => s.id === 'OPENING').opening.trackKey, 'titan_forge');
  const carry = p.clips.find(c => c.id === 'legacyMusic.prologue.carry');
  const ark = p.clips.find(c => c.id === 'legacyMusic.prologue.ark');
  assert.equal(carry.sourceIn, 45.5);
  assert.equal(p.assets.find(a => a.id === carry.assetId).key, 'titan_forge');
  assert.equal(p.assets.find(a => a.id === ark.assetId).key, 'rust_and_bone');
  assert.equal(ark.sourceIn, 15);
  assert.equal(clipRange(p, ark).start, at('PROLOGUE.P002', 'ковчег-цитадель').time);
  assert.equal(clipRange(p, carry).end - clipRange(p, ark).start, 5);
  assert.equal(p.assets.find(a => a.id === p.clips.find(c => c.sceneId === 'INTRO' && c.trackId === 'A2').assetId).key, 'absolute_blackout');
});
