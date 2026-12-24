import test from 'node:test';
import assert from 'node:assert/strict';
import {LYRICS,lyricClips} from '../../../tools/chronicles/oscar_concert_lyrics.mjs';
import {loadModules} from '../../../tools/chronicles/restore_v1_music.mjs';

const {subtitlePhraseStarts}=await loadModules();

test('the concert lines follow the song without overlaps and stay inside it',()=>{
  const clips=lyricClips('NY-CONCERT');
  assert.equal(clips.length,LYRICS.flatMap(x=>x[2]).length);
  assert.equal(new Set(clips.map(c=>c.id)).size,clips.length);
  let end=0;
  for(const c of clips){
    assert.ok(c.start.offset>=end-.001,c.text);
    assert.ok(c.duration>=1.2&&c.duration<7,c.text+' '+c.duration);
    end=c.start.offset+c.duration;
  }
  assert.ok(end<285.4);
});

test('phrase stepping includes every lyric line of the concert in playing order',()=>{
  const clips=lyricClips('NY-CONCERT');
  const project={
    tracks:[{id:'T1',kind:'subtitle',order:1}],
    assets:[],
    utterances:[],
    scenes:[{id:'NY-CONCERT',title:'Концерт ИИ-Лорда',kind:'song',utteranceIds:[],duration:285.4}],
    clips:[...clips,{id:'spoken.sub',sceneId:'NY-CONCERT',kind:'subtitle',trackId:'T1',utteranceId:'U1',text:'skip',start:{type:'scene',offset:1},duration:1}],
    stops:[],
    sequence:[{kind:'scene',sceneId:'NY-CONCERT'}],
  };
  const starts=subtitlePhraseStarts(project,'NY-CONCERT');
  assert.equal(starts.length,clips.length);
  assert.deepEqual(starts.map(s=>s.id),clips.map(c=>c.id));
  assert.equal(starts[0].time,clips[0].start.offset);
  assert.equal(starts[starts.length-1].time,clips[clips.length-1].start.offset);
});
