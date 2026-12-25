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

const OSCAR_KINDS=[...Array(5).fill('choice'),...Array(5).fill('word'),...Array(6).fill('free')];
test('Oscar keeps sixteen scored TV questions and twenty polls',async()=>{
  const p=film.parseProject(await read('repo/src/chronicles/oscar-project.md')).project;
  assert.deepEqual(film.scoredStops(p).map(s=>s.game.kind),OSCAR_KINDS);
  for (const s of p.stops) {
    const clips=p.clips.filter(c=>c.sceneId===s.gameSceneId);
    const tv=clips.some(c=>/millionaire|pole_chudes|chgk/.test(c.assetId));
    if (s.game.groups) continue;
    assert.ok(tv && s.game.graphics);
    assert.doesNotMatch(s.game.question,/семья Кевина|попытка снять тот же кадр|список имён в конце/i);
  }
});

test('Oscar rehearsal: live breaks, caption timing and three endings',async()=>{
  const p=film.parseProject(await read('repo/src/chronicles/oscar-project.md')).project;
  prepareSilentLines(p);
  assert.deepEqual(errors(p),[]);
  assert.equal(film.scoredStops(p).length,16);
  const groups=p.stops.filter(s=>s.game.groups);
  assert.equal(groups.length,20);
  assert.deepEqual(p.stops.slice(-16).map(s=>s.game.kind),OSCAR_KINDS);
  for (const [round, cue] of [[4,/за стол/],[8,/визуальные эффекты/],[20,/портрет/],[36,/оглашайте результат/]]) {
    assert.match(p.utterances.find(u=>u.id==='R'+round+'.ИСТОРИЯ').text,cue);
  }
  // Дисклеймер один: ролик с Лордом стоит вместо прежнего экрана с текстом.
  assert.deepEqual(p.sequence.slice(0,2).map(n=>n.sceneId),['NY-OPENING','NY-INTRO']);
  assert.ok(p.scenes.every(s=>!s.opening));
  assert.equal(p.assets.find(a=>a.id===p.clips.find(c=>c.sceneId==='NY-OPENING').assetId).path,'media/interactive/new_year_2027/video/oscar-disclaimer.mp4');
  const links=film.viewerTimeline(p).chapters.filter(c=>c.stopId);
  assert.equal(new Set(links.map(c=>c.topic)).size,36);
  assert.ok(links.every(c=>c.gameStart > c.start && c.gameStart < c.start+c.duration));
  const finalIntros = new Set(p.stops.slice(-16).flatMap(s=>s.game.introIds));
  for (const u of p.utterances.filter(u=>finalIntros.has(u.id))) {
    assert.doesNotMatch(u.text,/кто хочет стать миллионером|поле чудес|что\? где\? когда/i);
  }
  links.forEach((c,i)=>{
    const stop=p.stops[i];
    assert.ok(c.topic && c.title.startsWith('№'+(i+1)+' · ') && c.title.endsWith(c.topic));
    assert.ok(!c.title.includes(stop.game.question));
    if(stop.game.answer) assert.ok(!c.topic.toLowerCase().includes(stop.game.answer.toLowerCase()));
  });
  assert.equal(new Set(groups.map(s=>s.game.question)).size,20);
  const responses=new Set();
  for(const {game} of groups){
    assert.equal(game.options.length,3);
    for(const option of game.options){
      assert.ok(option.nickname);
      const ids=game.reactions['group.'+option.id];
      assert.equal(ids.length,1);
      responses.add(p.utterances.find(u=>u.id===ids[0]).text);
    }
  }
  assert.equal(responses.size,60);
  assert.deepEqual(film.scoredStops(p).map(s=>s.id),Array.from({length:16},(_,i)=>'NY-R'+(21+i)));
  assert.deepEqual(p.stops.filter(s=>s.game.kind==='word').map(s=>s.game.maxWrong),[4,4,4,4,4]);
  assert.deepEqual(p.stops.filter(s=>s.holdHandoffFrame).map(s=>s.id),['NY-R9']);
  // «Продолжить» waits only for living people; the other questions start by themselves after a breath.
  for(const s of p.stops){
    assert.equal(Boolean(s.autoStart),!s.holdHandoffFrame);
    if(s.autoStart) assert.equal(film.sceneDuration(p,s.handoffSceneId),1.5);
  }
  // Презентация Толи идёт целиком: после шуток вступления и до правил вечера.
  assert.deepEqual(p.sequence.slice(1,5).map(n=>n.sceneId),['NY-INTRO','NY-TOLYA-INTRO','NY-TOLYA-THANKS','NY-LORD']);
  const deck=p.scenes.find(s=>s.id==='NY-TOLYA-INTRO');
  assert.match(await read(deck.htmlClip.src),/__memoryBridge/);
  assert.equal(p.clips.filter(c=>c.sceneId===deck.id&&c.kind==='frame').at(-1).assetId,'image:ny.oscar_tolya');
  assert.equal(p.clips.filter(c=>c.sceneId===deck.id&&c.event==='HOST_CONTINUE').length,1);
  // Кнопки фильма управляют открытой презентацией: пауза, листание, ползунок по слайдам.
  const app=await read('repo/src/chronicles/ChroniclesApp.ts');
  assert.ok(app.includes('this.memoriesBridge?.()?.next()')&&app.includes('bridge?.prev()'));
  // Клик, пауза и громкость у всех вставок общие с фильмом.
  const inserts=p.scenes.filter(s=>s.htmlClip);
  assert.equal(inserts.length,3);
  for(const s of inserts){
    const page=await read(s.htmlClip.src);
    assert.ok(page.indexOf('src="insert.js"')<page.indexOf('<style'),s.id);
    assert.match(page,/__memoryBridge/);
    assert.ok(s.htmlClip.parts.every(n=>n>0));
  }
  assert.ok(app.includes('insert?.freeze(!this.playing)')&&app.includes('insert?.mix(on*this.audio.voiceVolume'));
  assert.match(await read('repo/src/chronicles/chronicles.css'),/\.insert iframe \{\s*pointer-events: none/);
  // Под слайдами тихо играет музыка сцены, как на остальных паузах для живой речи.
  assert.ok(p.clips.some(c=>c.sceneId===deck.id&&c.kind==='audio'&&c.loop&&c.trackId==='A2'));
  assert.ok(app.includes('if(live)this.audio.holdAmbience(this.project,this.sceneId);'));
  // Слайды занимают свой отрезок основной шкалы, а метка стоит на первом из них.
  const line=film.viewerTimeline(p),deckAt=p.sequence.findIndex(n=>n.sceneId===deck.id),part=line.chapters.find(c=>c.id===deck.id);
  const {parts}=deck.htmlClip,count=parts.length,seconds=parts[0];
  assert.equal((await read(deck.htmlClip.src)).match(/<section [^>]*class="s"/g).length,count);
  assert.equal(line.routeDurations[deckAt],film.sceneDuration(p,deck.id)+count*seconds);
  assert.equal(part.liveStart,part.start+film.sceneDuration(p,deck.id));
  // Клик по дорожке внутри любой вставки ведёт в это место, а не к метке главы.
  for(const id of [deck.id,'NY-MEM-1','NY-MEM-2']){const c=line.chapters.find(c=>c.id===id);assert.equal(c.insertStart,c.start+film.sceneDuration(p,id));}
  assert.equal(deck.htmlClip.live,true);
  // Окно ведущего закрыли другим окном: Толя говорит дальше, его часы не останавливаются.
  assert.ok(app.includes('if(document.hidden){if(this.slidesOpen)return;'));
  // Пока открыта вставка, часы фильма стоят: иначе следующий кадр закрывает её и уходит дальше.
  assert.match(await read('repo/src/chronicles/ChroniclesApp.ts'),/else if\(this\.playing&&!this\.memoriesModal&&/);
  // Слово Толе передаётся два раза: на презентации и на тосте в конце.
  for(const n of [1,10,21]) assert.doesNotMatch(p.utterances.find(u=>u.id==='R'+n+'.ВХОД').text,/Спасибо, Толя/);
  assert.match(p.stops[8].hostCue,/Пиксель-арт/);
  const rounds=[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,34];
  const personal=p.sequence.filter(n=>n.sceneId?.startsWith('NY-PERSONAL-'));
  assert.deepEqual(personal.map(n=>n.sceneId),rounds.map(n=>'NY-PERSONAL-'+n));
  for (const [i,node] of personal.entries()){
    const at=p.sequence.indexOf(node);
    assert.equal(p.sequence.slice(0,at).filter(n=>n.stopId).at(-1).stopId,'NY-R'+rounds[i]);
    assert.equal(p.clips.filter(c=>c.sceneId===node.sceneId&&c.assetId?.startsWith('audio:oscar.applause.')).length,rounds[i]===5?2:1); // Даниил просит второй вариант аплодисментов; две премии подряд не вручаем
  }
  // Премия Толи — до слов «Все двадцать опросов позади», которые ведут к портрету.
  const tolya=p.sequence.findIndex(n=>n.sceneId==='NY-PERSONAL-20');
  assert.deepEqual(p.sequence.slice(tolya-1,tolya+3).map(n=>n.stopId??n.sceneId),['NY-R20','NY-PERSONAL-20','NY-R20-STORY','NY-PORTRAIT']);
  // Шутка о пикселях и премия автору конкурса звучат после «Продолжить», перед вопросом № 9.
  const nine=p.stops[8].game;
  assert.match(p.utterances.find(u=>u.id===nine.introIds[2]).text,/Мы к этому шли/);
  assert.deepEqual(nine.drawnIntroIds,nine.introIds.slice(0,3)); // без рисунков шутка пропускается
  assert.deepEqual(nine.introIds.slice(3,7),['OSCAR.NY-PERSONAL-8.5','OSCAR.NY-PERSONAL-8.7','OSCAR.NY-PERSONAL-8.8','OSCAR.NY-PERSONAL-8.6']);
  const [award,first]=film.utteranceRanges(p,p.stops[8].gameSceneId).slice(6,8);
  assert.equal(first.id,nine.introIds[7]);
  assert.ok(first.start-award.end>4);
  const shots=p.clips.filter(c=>c.kind==='frame'&&c.start.utteranceId==='OSCAR.NY-INTRO.1');
  assert.deepEqual(shots.map(c=>c.assetId),['video:ny.oscar_tunnel','image:ny.cyber_ram_tree','image:ny.cyber_ny_vault','video:ny.oscar_lord_entry']);
  let end=0;
  for(const shot of shots){
    const r=film.clipRange(p,shot);
    assert.equal(r.start,end);
    assert.ok(r.end-r.start>=3);
    end=r.end;
  }
  assert.equal(end,film.clipRange(p,p.clips.find(c=>c.id==='OSCAR.NY-INTRO.2.frame')).start);
  assert.ok(end-film.clipRange(p,shots.at(-1)).start<10.875);
  // После ролика с орлом в №31 второго видео подряд нет.
  assert.ok(!p.sequence.some(n=>n.sceneId==='NY-INSERT-31'));
  assert.ok(p.utterances.every(u=>(!u.audioAssetId || (hasVoice(p,u) && u.audioTextHash===u.textHash)) && u.text.trim() && u.words.length && u.duration>0));
  // Первый ролик архива идёт сразу за вопросом о прожарке, до премии Лекса и блока «Большое кино».
  const order=p.sequence.map(n=>n.stopId??n.sceneId),archive=order.indexOf('NY-MEM-1');
  assert.deepEqual(order.slice(archive-1,archive+4),['NY-R12','NY-MEM-1','NY-MEM-1-OUT','NY-PERSONAL-12','NY-R13']);
  for(let score=0;score<=16;score++){
    const ending=score>=10?'NY-END-GOOD':score===9?'NY-END-NEUTRAL':'NY-END-BAD';
    const timeline=film.viewerTimeline(p,score);
    assert.deepEqual(timeline.chapters.map(c=>c.stopId??c.id).filter(id=>!/^NY-(INSERT|PERSONAL)-/.test(id)).slice(-27),['NY-PORTRAIT',...film.scoredStops(p).flatMap(s=>s.id==='NY-R30'?[s.id,'NY-MEM-2','NY-MEM-2-OUT']:[s.id]),'NY-SCORE-'+score,ending,'NY-TOAST','NY-TOLYA','NY-WISH','NY-CONCERT','NY-CREDITS','NY-POST']);
    assert.deepEqual(p.sequence.filter((n,i)=>n.scoreFor!==undefined&&timeline.routeDurations[i]>0).map(n=>n.scoreFor),[score]);
    assert.equal(film.projectEnding(p,score,16),ending);
    assert.deepEqual(film.viewerTimeline(p,score).chapters.filter(c=>film.isEnding(c.id)).map(c=>c.id),[ending]);
  }
  // Пропущенные вопросы не считаются: пять сыгранных — нужно три, весь набор — по-прежнему десять.
  const scored=film.scoredStops(p),after=p.sequence.length;
  const five=new Set(scored.slice(0,5).map(s=>s.id));
  assert.equal(film.countedQuestions(p,five,after),5);
  assert.equal(film.countedQuestions(p,new Set(),0),16);
  assert.equal(film.countedQuestions(p,new Set(),after),16);
  assert.equal(film.countedQuestions(p,new Set(scored.map(s=>s.id)),after),16);
  const short=(score,total)=>film.viewerTimeline(p,score,undefined,undefined,total).chapters.map(c=>c.id).filter(id=>/^NY-(SCORE|END)-/.test(id)).map(id=>id.replace(/^NY-(SCORE-SHORT|END)-/,''));
  assert.deepEqual([0,1,2,3,4,5].map(n=>short(n,5)),[['ZERO','BAD'],['LOW','BAD'],['NEAR','NEUTRAL'],['EXACT','GOOD'],['OVER','GOOD'],['FULL','GOOD']]);
  assert.deepEqual([short(8,15),short(9,15),short(1,1)],[['NEAR','NEUTRAL'],['EXACT','GOOD'],['FULL','GOOD']]);
});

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

test('the lord’s comments and the cards of the game page are part of the timeline',async()=>{
  const p=film.parseProject(await read('repo/src/chronicles/oscar-project.md')).project;prepareSilentLines(p);
  const hosted=stop=>film.plannedComments(p,stop,true);
  const {chapters,total}=film.viewerTimeline(p,0,undefined,hosted);
  const poll=p.stops.find(s=>s.game.groups),jokes=poll.game.options.map(o=>film.spokenSeconds(p,film.groupLines(poll.game,o.id)));
  assert.ok(Math.abs(hosted(poll)-(jokes.reduce((a,b)=>a+b)+3*3.7+8))<1e-6);
  // A group nobody chose is neither named nor counted.
  assert.ok(Math.abs(hosted(poll)-film.groupTalkSeconds(p,poll.game,poll.game.options.slice(1).map(o=>o.id),true)-jokes[0]-3.7)<1e-6);
  for(const c of chapters.filter(c=>c.stopId))assert.ok(c.gameStart<c.voteStart&&c.voteStart<c.start+c.interactiveDuration);
  const exact=film.viewerTimeline(p,0,undefined,stop=>stop===poll?0:hosted(stop));
  assert.ok(Math.abs(total-exact.total-hosted(poll))<1e-6);
});

test('the sleigh button is the same in the lobby and in the film, and a press cannot shift it',async()=>{
  const film=await read('repo/src/chronicles/chronicles.css'),host=await read('interactive_game/shared/playbox-host.css');
  const player=await read('interactive_game/shared/playbox-player.mjs');
  for(const [css,button] of [[film,'.chronicles-shell .chronicles-overlay.sleigh-splash .primary'],[host,'.intro-splash-continue']]){
    const rule=css.replaceAll('\r\n','\n').split('\n'+button+' {')[1].split('}')[0];
    assert.match(rule,/translate: -50% 0;/);
    assert.doesNotMatch(rule,/\n\s*transform:/);
  }
  // The host's own look for film buttons must leave the splash alone.
  assert.doesNotMatch(player,/\.chronicles-overlay button/);
});

test('every typed answer of an Oscar word round gets a voice, or a line on the screen',async()=>{
  const p=film.parseProject(await read('repo/src/chronicles/oscar-project.md')).project;
  const words=p.stops.filter(s=>s.game.kind==='word');
  assert.equal(words.length,5);
  for(const {game} of words){
    const round=new film.GameRound(game),good=game.answer[0],bad=[...'ЪЫЭЮ'].find(c=>!game.answer.includes(c));
    const say=raw=>{round.draft.clear();round.draft.update(raw);const result=round.submit(raw);
      return film.reactionCandidates(game,result).length?'voice':film.answerNotice(round,result,raw);};
    assert.match(say(game.answer.slice(0,2)),/^В слове \d+ букв/);
    // The Lord answers the other attempts aloud since the error reactions were recorded.
    for(const raw of ['','A',bad.toLowerCase(),bad,good,'Щ'.repeat(game.answer.length)])
      assert.equal(say(raw),'voice',`${game.id}: «${raw}»`);
    assert.equal(say(game.answer),'voice');
  }
});

test('videos that give an answer away play only after the Lord names that answer',async()=>{
  const p=film.parseProject(await read('repo/src/chronicles/oscar-project.md')).project;
  for(const [asset,stopId] of [['oscar_r28_gosuslugi','NY-R31'],['oscar_r31_claude_flirt','NY-R36']]){
    const {game,gameSceneId}=p.stops.find(s=>s.id===stopId),shots=p.clips.filter(c=>c.assetId==='video:ny.'+asset);
    assert.equal(shots.length,2);
    for(const shot of shots){
      assert.equal(shot.sceneId,gameSceneId);
      assert.ok([...game.reactions.correct,...game.reactions.reveal].includes(shot.start.utteranceId));
      assert.equal(shot.start.edge,'end');
    }
  }
});
