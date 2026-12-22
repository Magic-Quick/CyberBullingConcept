import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {loadSources} from './filmSources.testutil.mjs';
import {hasVoice,layoutScene,prepareSilentLines,readingSeconds} from './voiceLayout.mjs';
import {convert} from '../../../tools/chronicles/apply_questions.mjs';
const film=await loadSources('timeline','viewerTimeline','picturePreload','markdown','../interactive/wordGuessModel.ts','../interactive/wordGuessDraft.ts','gameRound');
const read=file=>readFile(new URL('../../../'+file,import.meta.url),'utf8');
const markdown=await read('repo/src/chronicles/new-year-project.md');
const example=await read('tools/chronicles/testdata/questions_example_6.csv');
const original=()=>film.parseProject(markdown).project;
const six=()=>film.parseProject(convert(markdown,example).markdown).project;
const questions=n=>film.parseProject(convert(markdown,'Тип,Вопрос,Ответ\n'+Array.from({length:n},(_,i)=>`ЧГК,Вопрос ${i+1}?,ответ`).join('\n')).markdown).project;
const errors=p=>film.validateProject(p).filter(d=>d.severity==='error');

test('three questions keep their endings: all right, none, anything between',()=>{
  assert.deepEqual([0,1,2,3].map(n=>film.newYearEnding(n,3)),['NY-END-BAD','NY-END-NEUTRAL','NY-END-NEUTRAL','NY-END-GOOD']);
});
for(const total of [1,3,6,15])test(`${total} questions: the endings, the timeline and the picture order`,()=>{
  const p=questions(total);prepareSilentLines(p);
  assert.equal(film.questionStops(p).length,total);
  for(let score=0;score<=total;score++){
    const ending='NY-END-'+(score===total?'GOOD':score?'NEUTRAL':'BAD');
    assert.equal(film.newYearEnding(score,total),ending);
    const {chapters,routeDurations,total:length}=film.viewerTimeline(p,score);
    assert.deepEqual(chapters.map(c=>c.id).filter(id=>film.isEnding(id)),[ending]);
    assert.equal(chapters.filter(c=>c.stopId).length,total);
    assert.ok(Math.abs(routeDurations.reduce((a,b)=>a+b)-length)<1e-6);
  }
  assert.ok(film.sceneOrder(p).every(id=>p.scenes.some(s=>s.id===id)));
  assert.deepEqual(errors(p),[]);
});

test('two endings without the neutral one: one share for both',()=>{
  const half={GOOD:.5,BAD:.5};
  for(let total=1;total<=15;total++)for(let score=0;score<=total;score++)
    assert.equal(film.newYearEnding(score,total,half),score*2>=total?'NY-END-GOOD':'NY-END-BAD');
});
test('«Лорд делит на группы» first, twice in a row and last: no points, no share in the ending',async()=>{
  const p=film.parseProject(convert(markdown,await read('tools/chronicles/testdata/questions_groups_6.csv')).markdown).project;
  prepareSilentLines(p);
  assert.deepEqual(errors(p),[]);
  assert.equal(film.questionStops(p).length,6);
  assert.deepEqual(film.scoredStops(p).map(s=>s.id),['NY-R2','NY-R5']);
  for(const [score,ending] of [[0,'BAD'],[1,'NEUTRAL'],[2,'GOOD']])
    assert.deepEqual(film.viewerTimeline(p,score).chapters.map(c=>c.id).filter(id=>film.isEnding(id)),['NY-END-'+ending]);
  for(const {game} of p.stops.filter(s=>s.game.groups)){
    const round=new film.GameRound(game),result=round.submit('B');
    assert.deepEqual(result,{event:'reveal_all',final:true,optionId:'B'});
    assert.deepEqual(film.reactionCandidates(game,result),game.reactions['group.B']);
    for(const {id} of game.options)assert.ok(film.groupLines(game,id).length,game.id+id);
  }
});

test('a film with every voice in place is not touched',()=>{
  const p=original(),before=JSON.stringify(p);
  prepareSilentLines(p);
  for(const scene of p.scenes)layoutScene(p,scene.id);
  assert.equal(JSON.stringify(p),before);
});
test('silent lines last as long as calm reading and follow one another without gaps',()=>{
  const p=six();prepareSilentLines(p);
  assert.deepEqual(errors(p),[]);
  const silent=p.utterances.filter(u=>!u.audioAssetId);
  assert.equal(silent.length,38);
  for(const u of silent){
    assert.equal(u.duration,readingSeconds(u.text));
    assert.ok(u.text.length/u.duration<=13,'never faster than the lord speaks');
    assert.equal(u.words.map(w=>w.text).join(' '),u.text);
  }
  for(const stop of p.stops)for(const id of [stop.gameSceneId,stop.roomSceneId].filter(Boolean)){
    const ranges=film.utteranceRanges(p,id);
    ranges.forEach((r,i)=>assert.ok(Math.abs(r.start-(ranges[i-1]?.end??0))<1e-9&&r.end>r.start,r.id));
    for(const c of p.clips.filter(c=>c.sceneId===id)){const r=film.clipRange(p,c);assert.ok(r&&r.end>r.start,c.id);}
    // The background outlives the speech, so the last moment is never black.
    assert.ok(film.activeClips(p,id,ranges.at(-1).end).some(c=>c.kind==='frame'),id);
  }
  const u=silent[0];
  assert.equal(film.spokenCaption(u,0).length>0,true);
  assert.equal(film.spokenCaption(u,u.duration-.01).length>0,true);
});
test('the tool and the film agree on every second',()=>{
  const p=six(),before=p.scenes.map(s=>[s.id,s.duration]);
  prepareSilentLines(p);
  assert.deepEqual(p.scenes.map(s=>[s.id,s.duration]),before);
});
test('a voice that says another text is dropped, the scene and its music stretch with the new one',()=>{
  const p=original(),story=p.utterances.find(u=>u.id==='R1.ИСТОРИЯ'),scene=()=>p.scenes.find(s=>s.id==='NY-R1-STORY').duration;
  const old=scene(),music=p.clips.find(c=>c.id==='ny.music.NY-R1-STORY');
  story.text='Совсем другая история. '.repeat(40).trim();story.textHash='another';
  assert.equal(hasVoice(p,story),false);
  prepareSilentLines(p);
  assert.ok(scene()>old);
  assert.equal(music.end.offset,scene());
  assert.equal(story.audioAssetId,undefined);
  assert.ok(p.clips.filter(c=>c.utteranceId===story.id).every(c=>!c.assetId));
  assert.deepEqual(errors(p),[]);
  // Lines before and other scenes keep their recordings.
  assert.equal(p.utterances.filter(u=>!u.audioAssetId).length,1);
});
test('a shorter text leaves no word anchor hanging and keeps the endings with their tails',()=>{
  const p=original(),tail=id=>{const ranges=film.utteranceRanges(p,id);return p.scenes.find(s=>s.id===id).duration-ranges.at(-1).end;};
  const before=tail('NY-END-GOOD');
  for(const id of ['R1.ИСТОРИЯ','R1.ВХОД','END.GOOD.01']){const u=p.utterances.find(u=>u.id===id);u.text='Коротко.';u.textHash='another';}
  prepareSilentLines(p);film.invalidateTimelineCache(p);
  assert.deepEqual(errors(p),[]);
  assert.ok(Math.abs(tail('NY-END-GOOD')-before)<1e-6);
});
