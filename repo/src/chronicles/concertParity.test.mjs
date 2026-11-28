import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {readV1Concert} from '../../../tools/chronicles/restore_v1_concert.mjs';
import {loadModules} from '../../../tools/chronicles/restore_v1_music.mjs';

const {parseProject,activeClips,clipRange}=await loadModules();
const p=parseProject(await readFile(new URL('./default-project.md',import.meta.url),'utf8')).project;
const reference=readV1Concert();

test('every concert frame switches at the exact frozen V1 boundary',()=>{
  assert.equal(p.scenes.find(s=>s.id==='SONG').duration,reference.song.duration);
  const keyAt=time=>activeClips(p,'SONG',time).filter(c=>c.kind==='frame').map(c=>p.assets.find(a=>a.id===c.assetId)?.key);
  reference.cuts.forEach((cut,i)=>{
    assert.deepEqual(keyAt(cut.time+.0001),[cut.texKey],`cut ${i} at ${cut.time}`);
    if(i)assert.deepEqual(keyAt(cut.time-.0001),[reference.cuts[i-1].texKey],`before cut ${i}`);
  });
});

test('karaoke uses all original V1 stanzas and their exact timings',()=>{
  const cues=p.clips.filter(c=>c.sceneId==='SONG'&&c.kind==='subtitle').map(c=>{const r=clipRange(p,c);return {start:r.start,end:r.end,text:c.text};});
  assert.deepEqual(cues,reference.song.cues.map(({start,end,text})=>({start,end,text})));
});
