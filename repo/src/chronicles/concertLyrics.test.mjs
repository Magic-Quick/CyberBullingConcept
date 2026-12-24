import test from 'node:test';
import assert from 'node:assert/strict';
import {LYRICS,lyricClips} from '../../../tools/chronicles/oscar_concert_lyrics.mjs';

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
