// Rebuild the rehearsal without overwriting the voiced New Year source.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { oscarScript } from './oscar_script.mjs';
import { lyricClips } from './oscar_concert_lyrics.mjs';
import { createHash } from 'node:crypto';
import { convert, writeMarkdown } from './apply_questions.mjs';
import { hasVoice, layoutScene, readingSeconds, prepareSilentLines } from '../../repo/src/chronicles/voiceLayout.mjs';

const root = new URL('../../', import.meta.url);
const read = file => readFileSync(new URL(file, root), 'utf8');
const base = 'repo/src/chronicles/';
// Recordings of record_oscar_voice.py, by the hash of the text they say.
const VOICE = 'media/interactive/new_year_2027/oscar-voice.json';
const voices = new Map(Object.values(existsSync(new URL(VOICE, root)) ? JSON.parse(read(VOICE)).clips : {})
  .filter(r => r.words?.length && existsSync(new URL(r.file, root)))
  .map(r => [r.text_sha256, { words: r.words, asset: { id: 'audio:ny.'+r.text_sha256.slice(0,24), kind: 'audio', path: r.file, duration: r.duration, sha256: r.audio_sha256 } }]));
/** Give the line its recording, if there is one; every change of its length is laid out by the caller. */
function speak(u) {
  const voice = !hasVoice(p, { ...u, duration: 1 }) && voices.get(u.textHash);
  if (!voice) return;
  if (!p.assets.some(a => a.id === voice.asset.id)) p.assets.push(voice.asset);
  Object.assign(u, { audioAssetId: voice.asset.id, audioTextHash: u.textHash, words: voice.words, duration: voice.asset.duration });
}
// Matching questions must not import old story cues or change the Oscar round IDs.
// Takes edited for the ceremony, matched by the hash of their text.
const recordings = JSON.parse(read('tools/chronicles/oscar_recordings.json'));
const result = convert(read(base+'new-year-project.md'), read('docs/guardians_edition/OSCAR_2027.csv'), { recordings, reuseStops: false });
if (result.errors.length) throw Error(JSON.stringify(result.errors));
const p = result.project;
p.title = 'Новогодний Оскар Playbox';
// Ten of sixteen take the Oscar; one short of it, the Lord appeals.
const SCORED = 16, AWARD = 10;
p.awardShare = AWARD/SCORED;
p.nearMissScore = AWARD-1;
// Skipped questions do not count: three of five take the Oscar when only the first game was played.
p.shortAward = {right:3,of:5};
// The audience reads the button labels; record_oscar_voice.py knows how they are pronounced.
for (const {game} of p.stops) {
  const options = p.utterances.find(u=>game.introIds.includes(u.id) && u.id.endsWith('.ВАРИАНТЫ'));
  if (!options) continue;
  options.text = game.options.map(o=>o.id+' — '+o.text).join('. ')+'.';
  options.textHash = createHash('sha256').update(options.text).digest('hex');
}
const panel = read('game-portal/scenarios.html').split('id="panel-oscar"')[1].split('</section>')[0];
const speech = [...panel.matchAll(/<p>(.*?)<\/p>/gs)].map(m=>m[1].replace(/<[^>]*>/g,'').trim());
const applause = {short:2.43,warm:4.05,chuckle_full:4.15,chuckle_short:3.05,smirk:3.29,ooh:3.58};
for (const [take,duration] of Object.entries(applause)) {
  const path = 'media/interactive/new_year_2027/sfx/blue_light_applause_'+take+'.mp3';
  const isLaugh = take !== 'short' && take !== 'warm';
  p.assets.push({id:'audio:oscar.applause.'+take,kind:'audio',path,duration,label:(isLaugh?'Огонёк · Смех и аплодисменты ':'Огонёк · Аплодисменты ')+take,
    sha256:createHash('sha256').update(readFileSync(new URL(path,root))).digest('hex')});
}
const scenes = new Map(p.scenes.map(s=>[s.id,s]));
const replace = new Set(['NY-INTRO','NY-LORD','NY-END-GOOD','NY-END-NEUTRAL','NY-END-BAD']);
const old = new Set([...replace].flatMap(id=>scenes.get(id).utteranceIds));
p.utterances = p.utterances.filter(u=>!old.has(u.id));
p.clips = p.clips.filter(c=>!replace.has(c.sceneId));

function scene(sceneId, title, lines) {
  const s = scenes.get(sceneId);
  s.title = title;
  s.utteranceIds = [];
  let offset = 0;
  // A line moved from another scene keeps its ID: comments and picture variants of the art brief refer to it.
  for (const [image,text,take,movedId,videoBreak] of lines) {
    const id = movedId ?? 'OSCAR.'+sceneId+'.'+(s.utteranceIds.length+1);
    const u = {id,text,speakerId:'lord',duration:readingSeconds(text),textHash:createHash('sha256').update(text).digest('hex')};
    speak(u);
    const { duration } = u;
    s.utteranceIds.push(id);
    p.utterances.push(u);
    const edge = edge=>({type:'utterance',utteranceId:id,edge,offset:0});
    const clip = (kind,trackId,props)=>p.clips.push({id:id+'.'+kind,sceneId,kind,trackId,...props});
    const hold = take ? applause[take] + .15 : 0;
    clip('frame','V1',{assetId:image.includes(':')?image:'image:'+image,start:{type:'scene',offset},duration:duration+hold});
    if (take) {
      const isLaugh = take !== 'short' && take !== 'warm';
      clip('sfx','A6',{label:isLaugh?'Смех и аплодисменты · Огонёк':'Аплодисменты · Огонёк',assetId:'audio:oscar.applause.'+take,
        start:edge('end'),duration:applause[take],sourceIn:0,sourceOut:applause[take],gain:isLaugh?.46:.55,fadeOut:.12});
    }
    clip('voice','A1',{utteranceId:id,...(u.audioAssetId&&{assetId:u.audioAssetId}),start:{type:'scene',offset},duration});
    clip('subtitle','T1',{utteranceId:id,start:edge('start'),end:edge('end'),duration});
    offset += duration + hold;
    if (videoBreak) {
      const breakDur = 10;
      p.clips.push({id:'oscar.videobreak.'+id,sceneId,kind:'frame',trackId:'V1',assetId:videoBreak,start:{type:'scene',offset},duration:breakDur});
      offset += breakDur;
    }
  }
  s.duration = offset;
  p.clips.push({id:'oscar.music.'+sceneId,sceneId,kind:'audio',trackId:'A2',assetId:'audio:ny.jingle-bells-waltz',start:{type:'scene',offset:0},duration:offset,loop:true,gain:.24,fadeIn:.5,fadeOut:1});
}

const useStoryboards = process.env.OSCAR_STORYBOARDS !== '0';
const sb = (name, fallback) => {
  if (!useStoryboards) return fallback;
  const id = 'sb.' + name;
  const fullId = 'image:' + id;
  if (!p.assets.some(a => a.id === fullId)) {
    p.assets.push({ id: fullId, kind: 'image', path: 'media/interactive/new_year_2027/storyboards/' + name + '.svg', label: name });
  }
  return id;
};

const cyberArt = (name, file, label) => {
  const id = 'ny.' + name;
  const fullId = 'image:' + id;
  if (!p.assets.some(a => a.id === fullId)) {
    p.assets.push({ id: fullId, kind: 'image', path: 'media/interactive/new_year_2027/graphics/' + file, label });
  }
  return id;
};
const artTunnel = cyberArt('cyber_cable_tunnel', 'ny_cyber_cable_tunnel.jpg', 'Кабельный туннель подземелья');
const artSantaFax = cyberArt('cyber_santa_fax', 'ny_cyber_santa_fax.jpg', 'Факс-станция Санты');
const artNyVault = cyberArt('cyber_ny_vault', 'ny_cyber_ny_vault.jpg', 'Хранилище «Это на Новый год»');
const artRamTree = cyberArt('cyber_ram_tree', 'ny_cyber_ram_tree.jpg', 'Ёлка из планок RAM');

const lordWide = cyberArt('oscar_lord_wide', 'ny_oscar_lord_wide.jpg', 'ИИ-Лорд · Общий план зала');
const lordMedium = cyberArt('oscar_lord_medium', 'ny_oscar_lord_medium.jpg', 'ИИ-Лорд · Средний план на троне');
const lordCards = cyberArt('oscar_lord_cards', 'ny_oscar_lord_cards.jpg', 'ИИ-Лорд · С папкой ведущего');
const lordEnvelope = cyberArt('oscar_lord_envelope', 'ny_oscar_lord_envelope.jpg', 'ИИ-Лорд · Вскрывает конверт с итогами');
const lordCloseup = cyberArt('oscar_lord_closeup', 'ny_oscar_lord_closeup.jpg', 'ИИ-Лорд · Крупный портрет');
const lordEyes = cyberArt('oscar_lord_eyes', 'ny_oscar_lord_eyes.jpg', 'ИИ-Лорд · Макро лица и глаз');

const lordCrossed = cyberArt('oscar_lord_wide_crossed', 'ny_oscar_lord_wide_crossed.jpg', 'ИИ-Лорд · На троне, нога на ногу');
const lordToast = cyberArt('oscar_lord_wide_toast', 'ny_oscar_lord_wide_toast.jpg', 'ИИ-Лорд · Царский тост на троне');
const lordFingers = cyberArt('oscar_lord_med_fingers', 'ny_oscar_lord_med_fingers.jpg', 'ИИ-Лорд · Складывает пальцы');
const lordAccepted = cyberArt('oscar_lord_med_accepted', 'ny_oscar_lord_med_accepted.jpg', 'ИИ-Лорд · Ответ принят');
const lordCall = cyberArt('oscar_lord_med_call', 'ny_oscar_lord_med_call.jpg', 'ИИ-Лорд · Праздничный призыв');
const lordFacepalm = cyberArt('oscar_lord_med_facepalm', 'ny_oscar_lord_med_facepalm.jpg', 'ИИ-Лорд · Фейспалм на троне');

const award01Alien = cyberArt('oscar_award_01_alien', 'ny_oscar_award_01_alien.jpg', 'Статуэтка · Инопланетянин (Ворон)');
const award02Moebius = cyberArt('oscar_award_02_moebius', 'ny_oscar_award_02_moebius.jpg', 'Статуэтка · Лента Мёбиуса (Фаундеры)');
const award03Tape = cyberArt('oscar_award_03_tape', 'ny_oscar_award_03_tape.jpg', 'Статуэтка · Рулетка (Ник Егоров)');
const award04Tongue = cyberArt('oscar_award_04_tongue', 'ny_oscar_award_04_tongue.jpg', 'Статуэтка · Язык (Алексей Горин)');
const award05Sheep = cyberArt('oscar_award_05_sheep', 'ny_oscar_award_05_sheep.jpg', 'Статуэтка · Овца (Владимир Хаецкий)');
const award06Mask = cyberArt('oscar_award_06_mask', 'ny_oscar_award_06_mask.jpg', 'Статуэтка · Театральная маска (Кирилл Берёзкин)');
const award07Ab = cyberArt('oscar_award_07_ab', 'ny_oscar_award_07_ab.jpg', 'Статуэтка · A/B (Даниил Шалагин)');
const award08Explosion = cyberArt('oscar_award_08_explosion', 'ny_oscar_award_08_explosion.jpg', 'Статуэтка · Взрыв (Иван Коваленко)');
const award09Typewriter = cyberArt('oscar_award_09_typewriter', 'ny_oscar_award_09_typewriter.jpg', 'Статуэтка · Печатная машинка (Егор Ткачёв)');
const award10Binder = cyberArt('oscar_award_10_binder', 'ny_oscar_award_10_binder.jpg', 'Статуэтка · Папка концептов (Эдуард Левин)');
const award11Coin = cyberArt('oscar_award_11_coin', 'ny_oscar_award_11_coin.jpg', 'Статуэтка · Маленькая монета (Евгений Рубин)');
const award12Camera = cyberArt('oscar_award_12_camera', 'ny_oscar_award_12_camera.jpg', 'Статуэтка · Кинокамера (Ева Аксёнова)');
const award13Clock = cyberArt('oscar_award_13_clock', 'ny_oscar_award_13_clock.jpg', 'Статуэтка · Часы (Максим Соколов)');
const award14Atom = cyberArt('oscar_award_14_atom', 'ny_oscar_award_14_atom.jpg', 'Статуэтка · 17 кругов правок (Виктория Фесенко)');
const award15Delorean = cyberArt('oscar_award_15_delorean', 'ny_oscar_award_15_delorean.jpg', 'Статуэтка · DeLorean (Лекс Блэквуд)');
const award16Oops = cyberArt('oscar_award_16_oops', 'ny_oscar_award_16_oops.jpg', 'Статуэтка · OOPS (Кристиан)');
const award17Scissors = cyberArt('oscar_award_17_scissors', 'ny_oscar_award_17_scissors.jpg', 'Статуэтка · Ножницы (Павел Самойленко)');
const award18Burst = cyberArt('oscar_award_18_burst', 'ny_oscar_award_18_burst.jpg', 'Статуэтка · Микро-артефакт (Артём Хухро)');
const award19Monkeys = cyberArt('oscar_award_19_monkeys', 'ny_oscar_award_19_monkeys.jpg', 'Статуэтка · Три обезьянки (Миша Core)');
const award20Oscar = cyberArt('oscar_award_20_oscar', 'ny_oscar_award_20_oscar.jpg', 'Статуэтка · Оскар в цилиндре (Максим Мамусин)');
const award21Karate = cyberArt('oscar_award_21_karate', 'ny_oscar_award_21_karate.jpg', 'Статуэтка · Карате (Ярослав Филимонов)');
const award22Popcorn = cyberArt('oscar_award_22_popcorn', 'ny_oscar_award_22_popcorn.jpg', 'Статуэтка · Попкорн (Виталий Хачанов)');
const award23Vhs = cyberArt('oscar_award_23_vhs', 'ny_oscar_award_23_vhs.jpg', 'Статуэтка · VHS (Александр Панков)');

const tolyaHost = cyberArt('oscar_tolya', 'ny_oscar_tolya.jpg', 'Анатолий Щербаков · На сцене');
const tolyaTable = cyberArt('oscar_tolya_table', 'ny_oscar_tolya_table.jpg', 'Анатолий Щербаков · За столиком в зале');
const evaTable = cyberArt('oscar_eva', 'ny_oscar_eva.jpg', 'Ева Аксёнова · За столиком в зале');
const gorinTable = cyberArt('oscar_gorin', 'ny_oscar_gorin.jpg', 'Алексей Горин · За столиком в зале');
const egorTable = cyberArt('oscar_egor', 'ny_oscar_egor.jpg', 'Егор Ткачёв · За столиком в зале');
const eduardTable = cyberArt('oscar_eduard', 'ny_oscar_eduard.jpg', 'Эдуард Левин · За столиком в зале');
const vikaTable = cyberArt('oscar_vika', 'ny_oscar_vika.jpg', 'Виктория Фесенко · За столиком в зале');
const maksimTable = cyberArt('oscar_maksim', 'ny_oscar_maksim.jpg', 'Максим Мамусин · За столиком в зале');
const voronTable = cyberArt('oscar_voron', 'ny_oscar_voron.jpg', 'Александр Ворон · За столиком в зале');
const vladimirTable = cyberArt('oscar_vladimir', 'ny_oscar_vladimir.jpg', 'Владимир Хаецкий · За столиком в зале');
const ivanTable = cyberArt('oscar_ivan', 'ny_oscar_ivan.jpg', 'Иван Коваленко · За столиком в зале');
const pavelTable = cyberArt('oscar_pavel', 'ny_oscar_pavel.jpg', 'Павел Самойленко · За столиком в зале');
const artemTable = cyberArt('oscar_artem', 'ny_oscar_artem.jpg', 'Артём Хухро · За столиком в зале');
const daniilTable = cyberArt('oscar_daniil', 'ny_oscar_daniil.jpg', 'Даниил Шалагин · За столиком в зале');
const lexTable = cyberArt('oscar_lex', 'ny_oscar_lex.jpg', 'Лекс Блэквуд · За столиком в зале');
const mishaTable = cyberArt('oscar_misha', 'ny_oscar_misha.jpg', 'Миша (Core) · За столиком в зале');
const yaroslavTable = cyberArt('oscar_yaroslav', 'ny_oscar_yaroslav.jpg', 'Ярослав Филимонов · За столиком в зале');
const introHallDeadline = cyberArt('oscar_intro_02', 'ny_oscar_intro_02.jpg', 'Вступление · Панорама зала и дедлайн');
const introVoronEdik = cyberArt('oscar_intro_03', 'ny_oscar_intro_03.jpg', 'Вступление · Ворон, Эдик и инопланетянин');
const endGoodCookie = cyberArt('oscar_end_good_2', 'ny_oscar_end_good_2.jpg', 'Хорошая концовка · Золотой Оскар с Печенькой');
const endNeuTrophy = cyberArt('oscar_end_neu_4', 'ny_oscar_end_neu_4.jpg', 'Нейтральная концовка · Утешительный приз');
const endBadTrophy = cyberArt('oscar_end_bad_2', 'ny_oscar_end_bad_2.jpg', 'Плохая концовка · Приз за провал');
const toastPavelPhone = cyberArt('oscar_toast_03', 'ny_oscar_toast_03.jpg', 'Тост · Павел пишет в чат про iPhone 17');
const toastMaksimDad = cyberArt('oscar_toast_06', 'ny_oscar_toast_06.jpg', 'Тост · Максим и батя с 17 Pro Max');
const poster2027 = cyberArt('oscar_poster_2027', 'ny_oscar_poster_2027.jpg', 'С Новым 2027 годом! · ИИ-Лорд и Бокси');
const lordArenaBeating = cyberArt('oscar_lord_arena_beating', 'ny_oscar_lord_arena_beating.jpg', 'Файтинг Ярослава · ИИ-Лорд, Мамусин и Горин на арене');
const cyberVideo = (name, file, label, poster) => {
  const fullId = 'video:ny.' + name;
  if (!p.assets.some(a => a.id === fullId)) {
    p.assets.push({ id: fullId, kind: 'video', path: 'media/interactive/new_year_2027/video/' + file, label, ...(poster ? { poster } : {}) });
  }
  return fullId;
};
const lordArenaBeatingVideo = cyberVideo('oscar_lord_arena_beating', 'lord-arena-beating-oscar.mp4', 'Файтинг Ярослава · Видео арены (Veo 3, без искр, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_lord_arena_beating.jpg');
const r21BoxieVaultVideo = cyberVideo('oscar_r21_boxie_vault', 'oscar-r21-boxie-vault.mp4', 'R21 · Boxie вскрыл сейф и робот-Клод (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r21_boxie_vault.jpg');
const p3SheepBottleVideo = cyberVideo('oscar_p3_sheep_bottle', 'oscar-p3-sheep-bottle.mp4', 'Номинация Владимира · Овца-бутылка (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_p3_sheep_bottle.jpg');
const p6PhysicsExplosionVideo = cyberVideo('oscar_p6_physics_explosion', 'oscar-p6-physics-explosion.mp4', 'Номинация Ивана · Взрыв физики в зале (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_p6_physics_explosion.jpg');
const r13MatrixCatVideo = cyberVideo('oscar_r13_matrix_cat', 'oscar-r13-matrix-cat.mp4', 'R13 · Двойной чёрный кот (Матрица, Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r13_matrix_cat.jpg');
const r14MissionImpossibleVideo = cyberVideo('oscar_r14_mission_impossible', 'oscar-r14-mission-impossible.mp4', 'R14 · Самоуничтожающееся ТЗ (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r14_mission_impossible.jpg');
const r19OppenheimerVideo = cyberVideo('oscar_r19_oppenheimer_publish', 'oscar-r19-oppenheimer.mp4', 'R19 · Кнопка «Опубликовать» и вспышка (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r19_oppenheimer_publish.jpg');
const r23BoxieToxieVideo = cyberVideo('oscar_r23_boxie_toxie', 'oscar-r23-boxie-toxie.mp4', 'R23 · Boxie и злой брат Toxie (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r23_boxie_toxie.jpg');
const r26KuklodingVideo = cyberVideo('oscar_r26_kukloding', 'oscar-r26-kukloding.mp4', 'R26 · С детства куклод (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_puppets.jpg');
const r28GosuslugiVideo = cyberVideo('oscar_r28_gosuslugi', 'oscar-r28-gosuslugi.mp4', 'R31 · Кибер-орёл Госуслуг и Клод (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r28_gosuslugi.jpg');
const r31ClaudeFlirtVideo = cyberVideo('oscar_r31_claude_flirt', 'oscar-r31-claude-flirt.mp4', 'R36 · Две сессии Клода в женском роде (Veo 3, со звуком)', 'media/interactive/new_year_2027/graphics/ny_oscar_r31_claude_flirt.jpg');
const artR11SmileSuffer = cyberArt('oscar_r11_smile_suffer', 'ny_oscar_r11_smile_suffer.jpg', 'R11 · Улыбаюсь и страдаю');
const artR15SawRevisions = cyberArt('oscar_r15_saw_revisions', 'ny_oscar_r15_saw_revisions.jpg', 'R15 · Пила (правки и таймер)');
const lordPainting = cyberArt('oscar_lord_painting', 'ny_oscar_lord_painting.jpg', 'ИИ-Лорд · Пишет горящий домик за мольбертом');
const lordCanvas = cyberArt('oscar_lord_canvas', 'ny_oscar_lord_canvas.jpg', 'ИИ-Лорд · У большого холста для рисунков зала');

scene('NY-INTRO','Церемония',[
  [artTunnel,speech[0]],[introHallDeadline,speech[1]],
  [introVoronEdik,speech[2],'short'],
]);
// Keep the greeting as one uninterrupted line. Cut on phrase boundaries.
const greeting = scenes.get('NY-INTRO').utteranceIds[0];
const firstFrame = p.clips.findIndex(c=>c.id===greeting+'.frame');
const openingShots = [
  [artTunnel,'Громче музыку'],
  [artRamTree,'Год, в котором'],
  [artNyVault,'и снова доказали'],
  [artSantaFax,'На пороге'],
];
const cuts = openingShots.map(([,phrase])=>{
  const index = speech[0].indexOf(phrase);
  if (index<0) throw Error('Нет фразы для смены кадра: '+phrase);
  if (index===0) return {type:'utterance',utteranceId:greeting,edge:'start',offset:0};   // the first word may begin after a breath
  return {type:'word',utteranceId:greeting,wordIndex:(speech[0].slice(0,index).match(/\S+/g)??[]).length,edge:'start',offset:0};
});
p.clips.splice(firstFrame,1,...openingShots.map(([image],i)=>({
  id:greeting+'.frame'+(i?'.'+i:''),sceneId:'NY-INTRO',kind:'frame',trackId:'V1',
  assetId:'image:'+image,start:cuts[i],end:cuts[i+1]??{type:'utterance',utteranceId:greeting,edge:'end',offset:0},
})));
// Tolya's own deck: whole, after the opening jokes and before the Lord explains the evening.
// It opens by itself when the Lord gives him the floor; «Дальше» returns to the film.
{
  const add = (id,extra,title,lines)=>{
    const entry = {id,kind:'epilogue',...extra};
    scenes.set(id,entry);
    p.scenes.push(entry);
    scene(id,title,lines);
    p.sequence.splice(p.sequence.findIndex(n=>n.sceneId==='NY-LORD'),0,{kind:'scene',sceneId:id});
  };
  add('NY-TOLYA-INTRO',{htmlClip:{src:'media/interactive/new_year_2027/clips/New_Year_2027.html',parts:Array(18).fill(20),live:true}},'Толя · Про 26-й и 27-й',[
    [lordMedium,'Толя — единственный человек в этом зале, который досматривает мобильную рекламу до конца.'],
    [lordEyes,'А потом ещё выясняет, какого хуя заказали не у нас.'],
    [tolyaHost,'Толь, расскажи залу пару моментов про двадцать шестой и двадцать седьмой. Только без обещаний на январь, я записываю.','short'],
  ]);
  addHostContinueApplause('NY-TOLYA-INTRO');
  add('NY-TOLYA-THANKS',{},'После презентации',[
    [lordCards,'Спасибо, Толя. Я же просил без обещаний на январь. Записал: сто пятьдесят плейблов.','smirk'],
  ]);
}
const FOUNDERS = 'За создание вселенной, из которой не выйдешь: Егор, Паша, Толя!';
scene('NY-LORD','Номинации',[
  [lordWide,speech.find(line=>line.includes('Новогодний Оскар Playbox'))],
  [lordCards,'Я изучил ваши переписки, отчёты, созвоны и историю переносов дедлайнов. У меня остался один вопрос.'],
  [lordEyes,'Как вы, блядь, при всём этом умудряетесь выпускать игры? Сегодня выясним.','smirk'],
  [lordMedium,'Сегодня вручим персональные премии Киноакадемии Playbox за заслуги перед студией, выберем фильм года, порисуем на пультах и выясним, кому из актёров можно доверить мою роль.'],
  [lordCrossed,'И начнём мы с тех, без кого вы бы сейчас сидели в нормальных компаниях.'],
  [award02Moebius,FOUNDERS,'warm'],
  [lordEyes,'Премия одна на всех. Вы фаундеры, доли делить умеете.','smirk'],
  [voronTable,'За выдающийся вклад в исследование внеземных форм жизни — Ворон!','short'],
  [lordEyes,'Ворон, отпусти его нахуй, иди за наградой.','chuckle_short'],
]);
// One award for three: each of them is on the screen from the word that names him.
{
  const i = p.clips.findIndex(c=>c.sceneId==='NY-LORD' && c.kind==='frame' && p.utterances.find(u=>c.id===u.id+'.frame')?.text===FOUNDERS);
  const frame = p.clips[i], utteranceId = frame.id.replace(/\.frame$/,'');
  const end = {type:'scene',offset:frame.start.offset+frame.duration};
  const at = name=>({type:'word',utteranceId,wordIndex:FOUNDERS.split(' ').findIndex(w=>w.startsWith(name)),edge:'start',offset:0});
  const { duration, ...shot } = frame;
  p.clips.splice(i,1,{...shot,end:at('Егор')},
    ...[['Егор',egorTable,at('Паша')],['Паша',pavelTable,at('Толя')],['Толя',tolyaTable,end]]
      .map(([name,image,till],n)=>({...shot,id:frame.id+'.'+(n+1),assetId:'image:'+image,start:at(name),end:till})));
}

// Keep all score readings in the source. Playback and seeking select exactly one.
const comments = [
  [0, 'У меня один вопрос к отделу кадров. На собеседовании вы им тоже сами подсказывали?'],
  [1, 'Больше половины вопросов были про вас — и вы всё равно ничего не выдали. Вот это я понимаю, режим секретности.'],
  [6, 'Знаю я такой результат. Обычно под ним пишут: «В целом ок, но есть пара комментариев».'],
  [AWARD-1, 'Одного не хватило. Слышу, как по всему залу пошло «а я ведь говорил». Ну вот сейчас-то вы все, блядь, знатоки.'],
  [AWARD, 'Ровно столько, сколько было в техническом задании. Ещё полбалла — и пришлось бы объяснять, за чей счёт.'],
  [AWARD+1, 'Больше, чем просили. Клиенту только не показывайте. Он решит, что так можно всегда.'],
  [SCORED, 'Проверил, кто голосовал. Проверил, кто писал вопросы. Теперь проверяю, кто дал вам доступ к моему конверту.'],
];
const readings = ['Ноль','Одно очко','Два очка','Три очка','Четыре очка','Пять очков','Шесть очков','Семь очков','Восемь очков','Девять очков','Десять очков','Одиннадцать очков','Двенадцать очков','Тринадцать очков','Четырнадцать очков','Пятнадцать очков','Шестнадцать']
  .map((count,score) => [count+' из шестнадцати.', comments.findLast(([from])=>score>=from)[1]]);
const beforeAward = p.sequence.findIndex(n=>n.sceneId?.startsWith('NY-END-'));
if (beforeAward<0) throw Error('Нет сцены награждения');
const results = readings.map(([count,comment],scoreFor)=>{
  const id = 'NY-SCORE-'+scoreFor;
  const entry = {id,kind:'verdict'};
  scenes.set(id,entry);
  p.scenes.push(entry);
  scene(id,'Итоги вечера',[
    [lordFingers,'Итак, общий результат Playbox. '+count],
    [lordEyes,comment],
    [lordEnvelope,'Конверт, пожалуйста. Кто оставил на нём комментарий «можно ещё вариант»?'],
  ]);
  return {kind:'scene',sceneId:id,scoreFor};
});
const portraitId='NY-PORTRAIT';
const portraitScene={id:portraitId,kind:'verdict'};
scenes.set(portraitId,portraitScene);
p.scenes.push(portraitScene);
scene(portraitId,'Портрет студии',[
  [lordCards,'Вот он, коллективный портрет Playbox.'],
  [lordMedium,'Учитывал только тех, кто нажимал кнопки. Остальные, видимо, до сих пор «сейчас посмотрят и отпишутся».'],
  [lordCloseup,'Я думал, соберу статистику и наконец вас пойму. Не помогло.'],

]);
// With skipped questions the number is not read aloud: the Lord comments on the result right away.
for (const [verdictFor,score] of [['ZERO',0],['LOW',1],['NEAR',AWARD-1],['EXACT',AWARD],['OVER',AWARD+1],['FULL',SCORED]]) {
  const id = 'NY-SCORE-SHORT-'+verdictFor, entry = {id,kind:'verdict'};
  scenes.set(id,entry);
  p.scenes.push(entry);
  scene(id,'Итоги вечера',[
    [lordFingers,'Итак, общий результат Playbox.'],
    [lordEyes,comments.find(([from])=>from===score)[1]],
    [lordEnvelope,'Конверт, пожалуйста. Кто оставил на нём комментарий «можно ещё вариант»?'],
  ]);
  results.push({kind:'scene',sceneId:id,verdictFor});
}
p.sequence.splice(beforeAward,0,...results);
const firstScored = p.stops.find(s=>!s.game.groups);
const finalBlock = p.sequence.findIndex(n=>n.kind==='stop' && n.stopId===firstScored?.id);
if(finalBlock<0) throw Error('Нет финального игрового блока');
const mem1Id='NY-MEM-1', mem2Id='NY-MEM-2', mem1OutId='NY-MEM-1-OUT', mem2OutId='NY-MEM-2-OUT';
const mem1Scene={id:mem1Id,kind:'epilogue',htmlClip:{src:'media/interactive/new_year_2027/clips/Episode0_Dildo_Origin_2026-11-20.html',startSlide:2,parts:[34.1,77,97.8]}};
const mem2Scene={id:mem2Id,kind:'epilogue',htmlClip:{src:'media/interactive/new_year_2027/clips/Mikhail_Diss_Clip_2026-11-27_2.html',startSlide:2,parts:[26.3,107.7,29.2]}};
scenes.set(mem1Id,mem1Scene); p.scenes.push(mem1Scene);
scenes.set(mem2Id,mem2Scene); p.scenes.push(mem2Scene);
for(const id of [mem1OutId,mem2OutId]){const out={id,kind:'epilogue'};scenes.set(id,out);p.scenes.push(out);}
scene(mem1Id,'Архив прожарок · Часть 1',[
  [lordCrossed,'Раз уж речь зашла о пятничных прожарках — я поднял архив.'],
  [lordCloseup,'Напомню, с какого вообще клиента началась одна очень важная традиция студии. Внимание на экран.'],
]);
scene(mem2Id,'Архив прожарок · Часть 2',[
  [lordFingers,'По правилам «Что? Где? Когда?» знатокам положена музыкальная пауза.'],
  [lordCards,'Помните заказчика, с которого началась наша традиция? Я записал ему официальный ответ студии. На кассету. Ставлю.'],
]);
scene(mem1OutId,'Возвращение к церемонии',[
  [lordEyes,'Вот так, блядь, и рождаются традиции. Едем дальше.'],
]);
// «Без обид» answers the customer's message in the first clip.
scene(mem2OutId,'Возвращение к игре',[
  [lordEyes,'Ну всё. Без обид. Знатоки, за стол.'],
]);
p.sequence.splice(finalBlock,0,{kind:'scene',sceneId:portraitId});
function appendScene(id,title,lines) {
  const entry = {id,kind:'epilogue',title,utteranceIds:[],duration:0};
  scenes.set(id,entry);
  p.scenes.push(entry);
  p.sequence.push({kind:'scene',sceneId:id});
  if (lines.length) scene(id,title,lines);
  return entry;
}

scene('NY-END-GOOD','Вручение награды',[
  [lordCards,'Вскрываю. В номинации «Лучший актёрский ансамбль» Золотой Оскар получает… вся студия Playbox!','warm'],
  [endGoodCookie,'В руках у него Особая Новогодняя Печенька. Да, одна. На всю студию. Вы бюджет одного плейбла на столько специалистов делить умудряетесь. Уж печеньку как-нибудь поделим.','chuckle_short'],
  [lordCloseup,'Так. Я сейчас сказал «поделим»? Ладно. Оставьте мне крошку.'],
]);
scene('NY-END-NEUTRAL','Вручение награды',[
  [lordFingers,'Секунду. До Оскара одно очко. А если округлить? Нет. А переработки вы учли?'],
  [lordCards,'Слушайте, давайте поставим задаче «Готово», а недостающее очко перенесём на январь. Я у вас в Notion такое видел.'],
  [lordFacepalm,'Отклонили. Впервые в жизни я спорил с бухгалтерией на вашей стороне.'],
  [endNeuTrophy,'Утешительный приз студии Playbox — Золотое Дилдо!','warm'],
  [lordCloseup,'А заявку на Оскар я всё-таки оставлю открытой.'],
]);
scene('NY-END-BAD','Вручение награды',[
  [lordCards,'Я трижды проверил результаты. Потом правильные ответы. Потом список людей, которым мы разослали ссылку на игру.'],
  [endBadTrophy,'Всё сходится. За выдающиеся достижения в области провала студии Playbox вручается Золотое Дилдо!','warm'],
  [lordEyes,'Бухгалтерия просит до понедельника решить, на чей баланс его ставить. Ворон, Эдик, руки опустите. Я ещё помню начало вечера.'],
]);

appendScene('NY-TOAST','Слово Лорда',[
  [lordCrossed,'Подождите. Я ведь в начале вечера задал вам один вопрос. Как вы, блядь, при всём этом умудряетесь выпускать игры? Кажется, я нашёл ответ.'],
  [lordCards,'В сентябре Павел Самойленко написал в общий чат. Нужно проверить, как игра выглядит на новом айфоне.'],
  [toastPavelPhone,'Павел Самойленко: «у нас есть бояре с iPhone 17?»'],
  [maksimTable,'Через шесть минут Максим Мамусин уже отписался: «Хз, на 17 про макс тоже вроде ок».'],
  [lordCloseup,'Паша просит ещё кое-что посмотреть. И тут выясняется, что у Макса вообще нет семнадцатого айфона.'],
  [toastMaksimDad,'Максим Мамусин: «А я не смогу, я батю просил)) у меня тапок 12 про макс»'],
  [lordEyes,'Понимаете? Человек мог просто написать «у меня нет». А вместо этого у нас в отделе тестирования успел поработать его батя.'],
  [lordCloseup,'Который, кстати, очень похож на Толю. Почему это так, предполагайте сами.','chuckle_full'],
  [lordMedium,'Я весь вечер пытался понять, кто с кем в одной группе. А тут у вас человек даже в студии не числится. И всё равно помог.'],
  [lordToast,'Вот как у вас это работает. Кто-то пишет в пустоту «народ, есть минутка?». И у кого-то она находится. Даже когда её, блядь, нет.'],
  [poster2027,'В следующем году я вас ещё прожарю. А сегодня просто спасибо. За тех, кто откликается. За вас. С Новым годом, Playbox! Вы охуенные.'],
  [poster2027,'Но всё равно не такие, как я.'],
]);
appendScene('NY-TOLYA','Слово Толе · Новый год',[
  [tolyaHost,'Толь, план на двадцать седьмой мы слышали, цифры я записал. Теперь скажи что-нибудь без графиков. Тебе слово.','short'],
]);
function addHostContinueApplause(sceneId, take = 'short') {
  p.clips.push({
    id: 'oscar.host-continue.' + sceneId,
    sceneId,
    kind: 'sfx',
    trackId: 'A6',
    label: 'Аплодисменты · После речи Толи',
    assetId: 'audio:oscar.applause.' + take,
    start: { type: 'scene', offset: 0 },
    duration: applause[take],
    sourceIn: 0,
    sourceOut: applause[take],
    gain: .55,
    fadeOut: .12,
    playToEnd: true,
    pauseSpeech: true,
    speechResumeAfter: 1.8,
    voiceDuck: .35,
    event: 'HOST_CONTINUE',
  });
}
addHostContinueApplause('NY-TOLYA');
appendScene('NY-WISH','После тоста',[
  [lordAccepted,'Толь, только одна просьба. Когда будешь загадывать желание под бой курантов, помни, пожалуйста, что исполнять его потом нам.','smirk'],
]);
// The Lord sings after Tolya's toast. Multi-camera concert cuts synced to the song stanzas (no spoken intro).
const concertSong={id:'audio:ny.concert',kind:'audio',path:'media/interactive/new_year_2027/music/est-minutka-concert.mp3',duration:285.4,label:'ИИ-Лорд · «Есть минутка?»'};
concertSong.sha256=createHash('sha256').update(readFileSync(new URL(concertSong.path,root))).digest('hex');
p.assets.push(concertSong);
const concertApplause={id:'audio:ny.concert.applause',kind:'audio',path:'media/interactive/new_year_2027/sfx/concert_applause_outro.mp3',duration:16.0,label:'Концерт · Бурные аплодисменты зала'};
concertApplause.sha256=createHash('sha256').update(readFileSync(new URL(concertApplause.path,root))).digest('hex');
p.assets.push(concertApplause);
const concert=appendScene('NY-CONCERT','Концерт ИИ-Лорда',[]);
concert.kind='song';
concert.duration=292.8;
p.clips.push(...lyricClips(concert.id));
const concertWide    = 'image:'+cyberArt('oscar_concert',         'ny_oscar_concert.jpg',         'ИИ-Лорд · Концерт на сцене (общий план)');
const concertOts     = 'image:'+cyberArt('oscar_concert_ots',     'ny_oscar_concert_ots.jpg',     'ИИ-Лорд · Концерт (из-за плеча в зал)');
const concertHero    = 'image:'+cyberArt('oscar_concert_hero',    'ny_oscar_concert_hero.jpg',    'ИИ-Лорд · Концерт (крупно у микрофона)');
const concertCrane   = 'image:'+cyberArt('oscar_concert_crane',   'ny_oscar_concert_crane.jpg',   'ИИ-Лорд · Концерт (пролёт крана сверху)');
const concertProfile = 'image:'+cyberArt('oscar_concert_profile', 'ny_oscar_concert_profile.jpg', 'ИИ-Лорд · Концерт (профиль в луче прожектора)');
const concertDolly   = 'image:'+cyberArt('oscar_concert_dolly',   'ny_oscar_concert_dolly.jpg',   'ИИ-Лорд · Концерт (пролёт сквозь столы)');
// Track timestamps (seconds of original track minus SONG_CUT=24), synced to LYRICS stanzas & musical beats.
const concertCuts = [
  [0,     concertWide,    'Интро · Общий план зала'],
  [3.6,   concertDolly,   'Куплет 1 · Наезд сквозь столы'],
  [9.7,   concertHero,    'Куплет 1 · Крупно у микрофона'],
  [16.5,  concertProfile, 'Куплет 1 · Профиль в прожекторе'],
  [22.9,  concertOts,     'Куплет 1 · Из-за плеча в зал'],
  [30.1,  concertHero,    'Подъём 1 · «Я спрашивал: как?!»'],
  [35.1,  concertProfile, 'Стоп 1 · Горин и Макс'],
  [44.6,  concertOts,     'Припев 1 · «Народ, есть минутка?»'],
  [48.1,  concertHero,    'Припев 1 · Крупный план Лорда'],
  [54.5,  concertCrane,   'Припев 1 · Пролёт крана над залом'],
  [61.1,  concertDolly,   'Припев 1 · Зал и ёлка из ОЗУ'],
  [67.4,  concertWide,    'Проигрыш 1 · Общий план сцены'],
  [71.0,  concertProfile, 'Куплет 2 · Заказчик и правка'],
  [77.2,  concertHero,    'Куплет 2 · Семнадцатый круг Данте'],
  [83.9,  concertDolly,   'Куплет 2 · «Верните как было»'],
  [90.3,  concertOts,     'Куплет 2 · Побайтная сверка'],
  [97.9,  concertHero,    'Подъём 2 · «Я думал: ну всё»'],
  [104.6, concertProfile, 'Стоп 2 · Поздний вечер Артёма'],
  [112.5, concertWide,    'Стоп 2 · «Меня не посчитали»'],
  [117.3, concertOts,     'Припев 2 · «Народ, есть минутка?»'],
  [120.7, concertCrane,   'Припев 2 · Высокий кран'],
  [127.2, concertHero,    'Припев 2 · Крупно у микрофона'],
  [133.9, concertDolly,   'Припев 2 · Пролёт над столами'],
  [141.0, concertProfile, 'Бридж · «Как Деду Морозу»'],
  [150.8, concertHero,    'Бридж · «А мне — никто»'],
  [157.5, concertOts,     'Бридж · Вторая половина'],
  [164.1, concertCrane,   'Бридж · «Кто смог — тот помог»'],
  [171.0, concertWide,    'Соло-проигрыш · Общий план'],
  [178.5, concertDolly,   'Соло-проигрыш · Наезд к сцене'],
  [185.8, concertHero,    'Куплет 3 · «Желаю вам тишины»'],
  [192.1, concertProfile, 'Куплет 3 · «Кривой, без ТЗ»'],
  [198.9, concertOts,     'Куплет 3 · «На скотче, на мате»'],
  [206.0, concertDolly,   'Куплет 3 · «В ту же горящую яму»'],
  [214.2, concertHero,    'Подъём 3 · «Я понял, блядь, как!»'],
  [220.1, concertProfile, 'Стоп 3 · «Двадцать три пятьдесят девять»'],
  [226.6, concertCrane,   'Финальный припев · Высокий кран'],
  [234.3, concertOts,     'Финальный припев · Из-за плеча в зал'],
  [240.5, concertHero,    'Финальный припев · «Есть! Есть две!»'],
  [247.3, concertDolly,   'Финальный припев · Зал ликует'],
  [255.0, concertCrane,   'Куранты · Эпический облет зала'],
  [266.3, concertHero,    'После курантов · «С Новым годом»'],
  [272.6, concertOts,     'После курантов · «Я вас, блядь, вижу»'],
  [277.8, concertWide,    'Финал концерта · Общий план'],
];
concertCuts.forEach(([startSec, assetId, label], i) => {
  const endSec = concertCuts[i + 1]?.[0] ?? concert.duration;
  p.clips.push({
    id: `oscar.concert.cut.${String(i + 1).padStart(2, '0')}`,
    sceneId: concert.id,
    kind: 'frame',
    trackId: 'V1',
    assetId,
    label,
    start: { type: 'scene', offset: startSec },
    end: { type: 'scene', offset: endSec },
    duration: Math.round((endSec - startSec) * 100) / 100,
    cleanExposure: 0,
  });
});
p.clips.push({id:'oscar.concert.song',sceneId:concert.id,kind:'audio',trackId:'A2',label:'ИИ-Лорд · «Есть минутка?»',assetId:concertSong.id,start:{type:'scene',offset:0},duration:concertSong.duration,sourceIn:0,sourceOut:concertSong.duration,gain:.85});
p.clips.push({id:'oscar.concert.applause',sceneId:concert.id,kind:'sfx',trackId:'A6',label:'Концерт · Бурные аплодисменты зала',assetId:concertApplause.id,start:{type:'scene',offset:276.8},duration:concertApplause.duration,sourceIn:0,sourceOut:concertApplause.duration,gain:.78,fadeOut:1.5});
const credits=appendScene('NY-CREDITS','Титры',[]);
credits.duration=20;
p.clips.push({id:'oscar.music.credits',sceneId:credits.id,kind:'audio',trackId:'A2',assetId:'audio:ny.jingle-melodic-2',start:{type:'scene',offset:0},duration:20});
const post=appendScene('NY-POST','После титров',[
  [lordEyes,'Так…'],
  [lordEyes,'А кто, блядь, первого января поставил дейлик?'],
]);
p.clips=p.clips.filter(c=>c.sceneId!==post.id||!['audio','frame'].includes(c.kind));
for(const clip of p.clips.filter(c=>c.sceneId===post.id&&c.kind==='voice')){
  clip.start.offset+=clip.utteranceId.endsWith('.1')?5:6;
}
post.duration=15;
// Live breaks belong to the following poll. The last sixteen stops are scored.
const breaks = new Map([[9,'После рисования']]);
const shows = { millionaire:'Миллионер', pole_chudes:'Слово по буквам', chgk:'ЧГК' };
const gameScreenshots = new Map([
  [21, 'r1blur'],
  [22, 'r22blur'],
  [23, 'r23blur'],
  [24, 'r24blur'],
  [25, 'r25blur'],
  [26, 'r2blur'],
  [31, 'r3blur'],
  [35, 'r35blur'],
  [36, 'r36blur'],
]);
for (const [key, label] of [
  ['r22blur', 'R22 · Slack #all-plbx (рабочее имя маскота)'],
  ['r23blur', 'R23 · Slack #fun (тайный брат Boxie)'],
  ['r24blur', 'R24 · Slack #all-plbx (команда Ярослава)'],
  ['r25blur', 'R25 · Slack #fun (торт-рыба Эдика)'],
  ['r35blur', 'R35 · Slack #fun (заявление Максима)'],
  ['r36blur', 'R36 · Slack #fun (сессии Клода)'],
]) cyberArt(key, key + '.webp', label);
const lordCycle = [lordMedium, lordCards, lordCrossed, lordCloseup, lordWide, lordEyes];
// Prompts and places: docs/guardians_edition/OSCAR_NEW_AWARDS_ART_TZ.md
const nickTable = cyberArt('oscar_nick', 'ny_oscar_nick.jpg', 'Ник Егоров · За столиком в зале');
const kirillTable = cyberArt('oscar_kirill', 'ny_oscar_kirill.jpg', 'Кирилл Берёзкин · За столиком в зале');
const rubinTable = cyberArt('oscar_rubin', 'ny_oscar_rubin.jpg', 'Евгений Рубин · За столиком в зале');
const sokolovTable = cyberArt('oscar_sokolov', 'ny_oscar_sokolov.jpg', 'Максим Соколов · За столиком в зале');
const kristianTable = cyberArt('oscar_kristian', 'ny_oscar_kristian.jpg', 'Кристиан · За столиком в зале');
const pankovTable = cyberArt('oscar_pankov', 'ny_oscar_pankov.jpg', 'Александр Панков · За столиком в зале');
const khachanovTable = cyberArt('oscar_khachanov', 'ny_oscar_khachanov.jpg', 'Виталий Хачанов · За столиком в зале');
// Play once after the round and its story, before the next live handoff.
const interludes = new Map([
  [1,[
    [lordCrossed,'Ник Егоров сделал первую версию плейбла за двое суток и шесть часов.'],
    [lordCards,'Чтобы понять, меньше ли это двух с половиной суток, позвали троих взрослых людей и одну нейросеть. Сошлось.'],
    [nickTable,'Премия за лучший короткий метр — Ник Егоров!','short'],
    [lordEyes,'Но советую тебе не говорить девушкам, что он у тебя короткий.'],
  ]],
  [2,[
    [lordCards,'Секундочку. Мне Лёша Горин написал. Так… Сейчас…'],
    [gorinTable,'Премия за лучший иностранный язык — Алексей Горин!','short'],
    [lordCards,'Лёша, поздравляю. Я знаю все языки мира, кроме одного: твоего, когда ты забыл переключить раскладку.'],
    [lordEyes,'Ghbdtn, говоришь ты. А я сижу и думаю, это угроза или заявка на отпуск.'],
  ]],
  [3,[
    [lordMedium,'Володь, когда заказчик попросил скрестить овцу с бутылкой, ты единственный в этой студии не задал вопроса «Зачем?».',undefined,undefined,p3SheepBottleVideo],
    [lordFacepalm,'А зря.'],
    [vladimirTable,'За лучшую экранизацию фразы «Да хуй с ним, давайте попробуем» — Владимир Хаецкий!','chuckle_full'],
  ]],
  [4,[
    [lordMedium,'Погодите с оливье. Павел тут спросил, не слишком ли жирно мы тратим на анализ плейблов.'],
    [lordCloseup,'Кирилл ответил: «Всегда так думал».'],
    [lordEyes,'Кирилл. А сказать?'],
    [kirillTable,'Премия за лучший внутренний монолог — Кирилл Берёзкин!','smirk'],
  ]],
  [5,[
    [lordCards,'Даниил попросил пока не объявлять победителя в его номинации.'],
    [lordCloseup,'Сначала он хочет проверить, как зал отреагирует на остальные три варианта.'],
    [daniilTable,'Премия за лучшее А/Б-тестирование — Даниил Шалагин!','warm'],
    [lordCall,'Хуёво хлопаете. Давайте второй вариант.','smirk'],
  ]],
  [6,[
    [lordMedium,'Вань, а как ты сделал вот этот охуенный эффект, когда всё разлетается в разные стороны?',undefined,undefined,p6PhysicsExplosionVideo],
    [lordFacepalm,'В смысле «уже починил»?!'],
    [ivanTable,'Премия за лучшие спецэффекты — Иван Коваленко!','short'],
    [lordCloseup,'Верни, блядь.'],
  ]],
  [7,[
    [lordCrossed,'Егор, я попросил тебя придумать новогодний конкурс.'],
    [lordCloseup,'Ты прислал мне ссылку на чужой корпоратив и написал «Вот почти дословно, только с нашими ассетами».'],
    [egorTable,'За лучший, блядь, оригинальный сценарий — Егор Ткачёв!','ooh'],
  ]],
  [8,[
    [lordMedium,'Эдик, тебе нужно просто нарисовать одну простую картинку.'],
    [lordCloseup,'Нет, декомпозиция не нужна. Нет, референсы тоже.'],
    [lordFacepalm,'Блядь, откуда у тебя уже три концепта?!'],
    [eduardTable,'За лучшую подготовку к работе, которую уже можно было закончить, — Эдуард Левин!','smirk'],
  ]],
  [9,[
    [lordMedium,'Ева, убери Ноушен. Там ответы.'],
    [lordEyes,'Хотя погоди… Там же половина задач без описания. Ладно, пользуйся.'],
    [evaTable,'Премия за лучший документальный фильм о событиях, которые хуй найдёшь в документации, — Ева Аксёнова!','chuckle_short'],
  ]],
  [10,[
    [lordAccepted,'Кстати, о сроках. Макс Соколов спросил у продакшна, хватит ли на первую версию от трёх до пяти дней. Ева ответила: «Пять даже много».'],
    [sokolovTable,'За единственный случай, когда сроки сбили не клиенты, а сам продакшн, — Максим Соколов!','chuckle_full'],
    [lordEyes,'Не знаю, как ты это провернул, но в следующем году ходи на все оценки ты.'],
  ]],
  [11,[
    [lordMedium,'Вика, у людей праздник. Давай хотя бы сегодня обойдёмся одним кругом правок.'],
    [lordFacepalm,'В смысле «давай сначала посмотрим»?'],
    [vikaTable,'За лучший дубль после семнадцатого круга правок — Виктория Фесенко!','chuckle_full'],
    [lordEyes,'Нет, Вика. Статуэтка уже отлита.'],
    [lordToast,'Вика, с днём рождения! Пусть всё, что ты загадаешь, сбудется с первого раза. А если что — переделаем.'],
  ]],
  [12,[
    [lordCrossed,'Лекс однажды спросил в Слаке: «Что там люди делали до агентов? Куда запросы писать, чтобы кто-то делал мою работу?»'],
    [lordEyes,'Лекс, раньше мы писали это друг другу.'],
    [lexTable,'Премия за лучшую адаптацию к будущему — Лекс Блэквуд!','short'],
    [lordCloseup,'Будущее наступило три месяца назад. Человек уже не помнит, как работал.'],
  ]],
  [13,[
    [lordFingers,'На сервере нашли триста сорок шесть копий одного и того же пакета. Двадцать два гигабайта. Кристиан, есть что сказать?'],
    [lordFacepalm,'«Oops».'],
    [kristianTable,'За лучший сценарий в четыре буквы — Кристиан!','chuckle_short'],
    [lordCloseup,'Благодарственную речь можешь не говорить. Мы её уже слышали.'],
  ]],
  [14,[
    [lordCrossed,'Этот человек способен посмотреть на восемьсот строк кода и задать один вопрос.'],
    [lordEyes,'«А нахуя?»'],
    [lordAccepted,'После чего остаётся двенадцать.'],
    [pavelTable,'Премия за лучший монтаж — Павел Самойленко!','smirk'],
  ]],
  [15,[
    [lordMedium,'Артём способен найти артефакт на изображении, пока оно ещё загружается.'],
    [artemTable,'За лучший визуальный эффект, который, кроме него, вообще никто, блядь, не заметил, — Артём Хухро!','short'],
    [lordEyes,'Нет, исходники статуэтки я тебе не дам.'],
  ]],
  [16,[
    [lordFingers,'Миш, как вам удалось добиться такой стабильности движка?'],
    [lordEyes,'А… Вы его не трогали.'],
    [mishaTable,'Премия за выдающийся вклад в разработку путём полного в неё невмешательства — Миша из команды Core!','chuckle_short'],
    [lordAccepted,'Миша, сиди. Ничего не трогай. Я сам принесу.'],
  ]],
  [17,[
    [lordCrossed,'Жюри долго не могло определиться, кому вручить награду — Максиму Мамусину или Клоду.'],
    [lordCloseup,'В итоге мы спросили у Клода.'],
    [maksimTable,'За лучшую мужскую роль и костюм Киркорова — Максим Мамусин!','smirk'],
    [lordCall,'Максим, выйди, пожалуйста, лично. Хоть за наградой.'],
  ]],
  [18,[
    [lordArenaBeatingVideo,'Ярослав, ты создал игру, в которой любой сотрудник мог безнаказанно отпиздить меня.'],
    [yaroslavTable,'За лучшую постановку боевых сцен с участием руководства — Ярослав Филимонов!','ooh'],
    [lordCloseup,'И небольшая поправочка.'],
    [lordEyes,'Я нигде не говорил, что безнаказанно. Статистику я сохранил.'],
  ]],
  [19,[
    [lordMedium,'С фильмом года закончили. Остались те, у кого кино не заканчивается.'],
    [lordCards,'А Виталий Хачанов за четыре рабочих дня раз десять прислал в чат одно и то же слово. «Обновил».',undefined,'OSCAR.NY-PERSONAL-19.5'],
    [khachanovTable,'За лучший сериал с самым коротким описанием серий — Виталий Хачанов!','warm','OSCAR.NY-PERSONAL-19.6'],
    [lordFacepalm,'И ни один человек в чате так и не решился спросить, что именно.',undefined,'OSCAR.NY-PERSONAL-19.7'],
  ]],
  // Right after «Ёлки последние», which were not the last ones either.
  [34,[
    [lordCards,'Александр Панков однажды описал целый жанр: «Когда дают плейбл и говорят, что он на один промт».',undefined,'OSCAR.NY-PERSONAL-19.2'],
    [lordEyes,'Саш, а сейчас какой по счёту?',undefined,'OSCAR.NY-PERSONAL-19.3'],
    [pankovTable,'За лучшее продолжение фильма, который должен был закончиться в первой серии, — Александр Панков!','chuckle_short','OSCAR.NY-PERSONAL-19.4'],
  ]],
]);
for (const [round,lines] of interludes) {
  const id = 'NY-PERSONAL-'+round;
  const entry = {id,kind:'room'};
  scenes.set(id,entry);
  p.scenes.push(entry);
  scene(id,'Церемония',lines);
  const index = p.sequence.findIndex(n=>n.stopId===p.stops[round].id);
  if(index<0) throw Error('Нет следующего раунда после '+round);
  p.sequence.splice(index,0,{kind:'scene',sceneId:id});
}
const scoredLordFrames = [lordMedium, lordCards, lordCrossed, lordCloseup, lordWide];
let scored = 0, surveyed = 0, storyShotIdx = 0;
// Sparse event cutaways only for concrete themed moments; all other narration stays on cinematic Lord shots.
const roundCyberFrames = new Map([
  [3, artRamTree],
  [4, artSantaFax],
  [6, artNyVault],
]);
const breath = 1.5; // seconds between the last joke and the next question
p.stops.forEach((s,i)=>{
  const n = i+1;
  const lordShot = s.game.groups ? lordCycle[surveyed++ % lordCycle.length] : scoredLordFrames[scored++ % scoredLordFrames.length];
  s.label = s.game.groups ? 'Опрос зала '+surveyed : n===p.stops.length ? 'Финальный вопрос' : shows[s.game.show];
  // The film waits for «Продолжить» only where a living person speaks or acts; other questions start after a short breath.
  if (breaks.has(n)) s.hostCue = n===9 ? 'Пиксель-арт · Продолжить после голосования' : breaks.get(n)+' · Продолжить';
  else { s.autoStart = true; delete s.hostCue; }
  const frame = p.clips.find(c=>c.id==='ny.frame.'+s.id+'.game');
  if (frame) {
    const customFrame = roundCyberFrames.get(n);
    frame.assetId = 'image:' + (customFrame ?? lordShot);
  }
  const screenshot = gameScreenshots.get(n);
  if (screenshot) {
    const assetId = 'image:ny.' + screenshot;
    s.game.contextAssetId = assetId;
    const existing = p.clips.find(c=>c.id==='context.'+s.id);
    if (existing) existing.assetId = assetId;
    else p.clips.push({
      id: 'context.' + s.id,
      sceneId: s.gameSceneId,
      kind: 'image',
      trackId: 'V2',
      assetId,
      start: { type: 'utterance', utteranceId: 'R' + n + '.ВОПРОС', edge: 'start', offset: 0 },
      layout: 'screenshot',
      transform: { x: 0.5, y: 0.44, width: 0.68 },
    });
  }
  const handFrame = p.clips.find(c=>c.id==='ny.frame.'+s.id+'.hand');
  if (handFrame && n === 9) { handFrame.assetId = 'image:' + lordCanvas; s.holdHandoffFrame = true; }
  if (s.autoStart) {
    if (scenes.get(s.handoffSceneId).utteranceIds.length || !handFrame) throw Error('Передача слова не пуста: '+s.id);
    scenes.get(s.handoffSceneId).duration = handFrame.duration = breath;
    for (const c of p.clips) if (c.sceneId===s.handoffSceneId && c.end) c.end = {type:'scene',offset:breath};
  }
  const storyFrame = p.clips.find(c=>c.id==='ny.frame.'+s.id+'-STORY');
  if (storyFrame) {
    storyFrame.assetId = 'image:' + lordCycle[(storyShotIdx++ + 1) % lordCycle.length];
    // The Lord paints while he announces the drawing contest; its stage then opens on his big canvas.
    if (n === 8) storyFrame.assetId = 'image:' + lordPainting;
  }
});
// The Lord sums up the contest with a joke, no pause for Tolya. The award for the contest's author closes it: it opens the next question, right after «Продолжить».
{
  const stop = p.stops[8], game = scenes.get(stop.gameSceneId), id = 'NY-AFTER-DRAWING';
  scenes.set(id,{id});
  scene(id,'Церемония',[
    [lordMedium,'Толь, помнишь, ты мечтал, что однажды искусственный интеллект возьмёт на себя всю рутинную работу?'],
    [lordCloseup,'Ну вот. Я веду корпоратив, а сорок человек вручную закрашивали пиксели.'],
    [tolyaHost,'Мы к этому шли, блядь?','smirk'],
    [lordCards,'А теперь найдём виновного в этих условиях. Жень, ты придумал конкурс или случайно переслал нам реальный бриф от клиента?',undefined,'OSCAR.NY-PERSONAL-8.5'],
    [award11Coin,'За лучший адаптированный сценарий с самым маленьким бюджетом.',undefined,'OSCAR.NY-PERSONAL-8.7'],
    [lordEyes,'Но не таким маленьким, как у Лорда.',undefined,'OSCAR.NY-PERSONAL-8.8'],
    [rubinTable,'Это Евгений Рубин!','warm','OSCAR.NY-PERSONAL-8.6'],
  ]);
  const award = scenes.get(id);
  scenes.delete(id);
  // Scenes share one start mark, so a moved one is a copy.
  for (const c of p.clips) if (c.sceneId===game.id) for (const edge of ['start','end'])
    if (c[edge]?.type==='scene') c[edge] = {...c[edge],offset:c[edge].offset+award.duration};
  p.clips = p.clips.filter(c=>c.id!=='oscar.music.'+id);
  for (const c of p.clips) if (c.sceneId===id) c.sceneId = game.id;
  game.duration += award.duration;
  game.utteranceIds.unshift(...award.utteranceIds);
  stop.game.introIds.unshift(...award.utteranceIds);
  // The joke says that people have drawn: it is left out when the contest ends without a single work.
  stop.game.drawnIntroIds = award.utteranceIds.slice(0,3);
}
// Reaction visual cutaways (strictly bound to reaction utterances — zero spoilers during questions).
const reactionVisuals = [
  [11, ['ГРУППА.B'], 'image:' + artR11SmileSuffer],
  [13, ['ГРУППА.B'], r13MatrixCatVideo, 'before'],
  [14, ['ГРУППА.A'], r14MissionImpossibleVideo, 'before'],
  [15, ['ГРУППА.A'], 'image:' + artR15SawRevisions],
  [19, ['ГРУППА.A'], r19OppenheimerVideo, 'before'],
  [21, ['ВЕРНО', 'ОШИБКА.'], r21BoxieVaultVideo],
  [23, ['ВЕРНО', 'ОШИБКА.'], r23BoxieToxieVideo],
  // These two videos are the answers themselves: they comment on the finished quiz, after the Lord names the answer.
  [31, ['ВЕРНО', 'РАСКРЫТИЕ_ОТВЕТА'], r28GosuslugiVideo],
  [36, ['ВЕРНО', 'РАСКРЫТИЕ_ОТВЕТА'], r31ClaudeFlirtVideo],
];
const preVideoGaps = new Map();
for (const [roundNum, suffixes, assetId, placement] of reactionVisuals) {
  const stop = p.stops[roundNum - 1];
  const gScene = stop && scenes.get(stop.gameSceneId);
  if (!gScene) continue;
  const isVideo = assetId.startsWith('video:');
  const before = isVideo && placement === 'before';
  for (const uid of gScene.utteranceIds) {
    if (!suffixes.some(sfx => uid.includes('.' + sfx))) continue;
    if (isVideo) {
      if (before) preVideoGaps.set(uid, 10);
      p.clips.push({
        id: 'oscar.videobreak.' + uid,
        sceneId: gScene.id,
        kind: 'frame',
        trackId: 'V1',
        assetId,
        event: uid,
        start: before
          ? { type: 'utterance', utteranceId: uid, edge: 'start', offset: -10 }
          : { type: 'utterance', utteranceId: uid, edge: 'end', offset: 0 },
        duration: 10,
      });
    } else {
      p.clips.push({
        id: 'oscar.reaction.frame.' + uid,
        sceneId: gScene.id,
        kind: 'frame',
        trackId: 'V1',
        assetId,
        start: { type: 'utterance', utteranceId: uid, edge: 'start', offset: 0 },
        end: { type: 'utterance', utteranceId: uid, edge: 'end', offset: 0 },
      });
    }
  }
}
// Replace any remaining legacy dark New Year Lord frames with the unified Oscar Lord host shots.
const legacyLordMap = new Map([
  ['image:ny.throne', 'image:' + lordMedium],
  ['image:ny.book', 'image:' + lordCards],
  ['image:ny.face', 'image:' + lordCloseup],
  ['image:ny.eyes', 'image:' + lordEyes],
]);
for (const clip of p.clips) {
  if (clip.assetId && legacyLordMap.has(clip.assetId)) {
    clip.assetId = legacyLordMap.get(clip.assetId);
  }
}
if (scored!==SCORED || surveyed!==20 || p.stops.some((s,i)=>Boolean(s.game.groups)!==(i<20))) throw Error('Сверьте число номинаций и опросов');
const introTrack = (() => {
  const id = 'audio:ny.intro-legionnaire';
  const file = 'media/interactive/new_year_2027/music/scott-buckley-legionnaire.mp3';
  const asset = { id, kind: 'audio', path: file, duration: 184.03, label: 'Открытие · Legionnaire (Scott Buckley)', sha256: createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex') };
  if (!p.assets.some(a => a.id === id)) p.assets.push(asset);
  return asset;
})();
const lordMusicPool = [
  ['audio:ny.jingle-melodic-2', 'media/interactive/new_year_2027/music/jingle-bells-melodic-02-orchestral.mp3', 125.23, 'Jingle Bells (Cinematic Orchestral)'],
  ['audio:ny.jingle-melodic-3', 'media/interactive/new_year_2027/music/jingle-bells-melodic-03-chill.mp3', 120.74, 'Jingle Bells (Melodic Chill)'],
  ['audio:ny.jingle-melodic-5', 'media/interactive/new_year_2027/music/jingle-bells-melodic-05-techno.mp3', 156.87, 'Jingle Bells (Melodic Techno)'],
  ['audio:ny.jingle-melodic-6', 'media/interactive/new_year_2027/music/jingle-bells-melodic-06-acoustic.mp3', 116.56, 'Jingle Bells (Acoustic Harp & Guitar)'],
].map(([id, file, duration, label]) => {
  const asset = { id, kind: 'audio', path: file, duration, label, sha256: createHash('sha256').update(readFileSync(new URL(file, root))).digest('hex') };
  if (!p.assets.some(a => a.id === id)) p.assets.push(asset);
  return asset;
});
let lordTrackIdx = 0;
for (const clip of p.clips) {
  if (clip.kind !== 'audio' || clip.trackId !== 'A2') continue;
  if (!clip.id.startsWith('oscar.music.') && !clip.id.startsWith('ny.music.')) continue;
  if (clip.sceneId === 'NY-INTRO') {
    clip.assetId = introTrack.id;
    clip.sourceIn = 0;
    clip.sourceOut = introTrack.duration;
    clip.loop = true;
    clip.locked = true;
    clip.gain = .58;
    clip.voiceDuck = .55;
    clip.fadeIn = .4;
    clip.fadeOut = 2.5;
    continue;
  }
  const track = clip.sceneId==='NY-TOAST' ? lordMusicPool[3]
    : clip.sceneId==='NY-CREDITS' ? lordMusicPool[0]
    : lordMusicPool[lordTrackIdx++ % lordMusicPool.length];
  clip.assetId = track.id;
  clip.sourceIn = 0;
  clip.sourceOut = track.duration;
  clip.loop = true;
  clip.gain = .36;
  clip.voiceDuck = .45;
  if (clip.sceneId === 'NY-LORD') {
    clip.start = { type: 'scene', offset: 0 };
    delete clip.duration;
    clip.end = { type: 'scene', offset: scenes.get('NY-LORD').duration };
    clip.fadeIn = 1.2;
    clip.fadeOut = 1;
  } else {
    clip.fadeIn = .5;
    clip.fadeOut = 1;
  }
}
// Lines of the questions: they come from the table, so their scenes are laid out again around the recordings.
for (const { gameSceneId, roomSceneId } of p.stops) for (const sceneId of [gameSceneId, roomSceneId].filter(Boolean)) {
  for (const id of scenes.get(sceneId).utteranceIds) {
    const u = p.utterances.find(x => x.id === id);
    speak(u);
    if (u.audioAssetId) p.clips.find(c => c.sceneId === sceneId && c.kind === 'voice' && c.utteranceId === id).assetId = u.audioAssetId;
  }
  layoutScene(p, sceneId);
  // Reserve a clean gap before any reaction utterance preceded by a video setup (e.g. R13 cat, R14 MI, R19 Oppenheimer).
  let shifted = 0;
  for (const id of scenes.get(sceneId).utteranceIds) {
    const gap = preVideoGaps.get(id) ?? 0;
    if (gap) shifted += gap;
    if (shifted) {
      const voice = p.clips.find(c => c.sceneId === sceneId && c.kind === 'voice' && c.utteranceId === id && c.enabled !== false);
      if (voice?.start?.type === 'scene') voice.start = { ...voice.start, offset: voice.start.offset + shifted };
    }
  }
  if (shifted) layoutScene(p, sceneId);
}
prepareSilentLines(p);

// Approved Oscar stills. Cut on spoken cues, never on a quiz prompt.
{
  const art = (name,label) => 'image:'+cyberArt('oscar_'+name,'ny_oscar_'+name+'.jpg',label);
  const frame = id => p.clips.find(c=>c.id===id);
  function cut(id,uid,steps){
    const c=frame(id);
    const words=p.utterances.find(u=>u.id===uid).words;
    const end=c.end ?? {type:'scene',offset:c.start.offset+c.duration};
    const starts=steps.map(([cue])=>{
      if(!cue)return c.start;
      const wordIndex=words.findIndex(w=>cue.test(w.text));
      if(wordIndex<1)throw Error('Missing Oscar cue '+uid+' '+cue);
      return {type:'word',utteranceId:uid,wordIndex,edge:'start',offset:0};
    });
    const {duration,...base}=c;
    p.clips.splice(p.clips.indexOf(c),1,...steps.map(([,assetId],i)=>({
      ...base,id:i?id+'.cut'+i:id,assetId:assetId??c.assetId,start:starts[i],end:starts[i+1]??end
    })));
  }
  const movie=(name,label,poster=name)=>cyberVideo('oscar_'+name,'oscar-'+name+'-silent.mp4',label,
    'media/interactive/new_year_2027/graphics/ny_oscar_'+poster+'.jpg');
  frame('OSCAR.NY-INTRO.1.frame').assetId=movie('tunnel','Пролёт под сводами');
  // Keep the kick and approach on one decoder. The impact is 4.24 s after «На пороге».
  const entrance=frame('OSCAR.NY-INTRO.1.frame.3');
  entrance.assetId=movie('lord_entry','Дверь и подлёт к ИИ-Лорду','door_front');
  const hall=frame('OSCAR.NY-INTRO.2.frame');
  const second='OSCAR.NY-INTRO.2';
  const hallWord=p.utterances.find(u=>u.id===second).words.findIndex(w=>/^зал/i.test(w.text));
  if(hallWord<1)throw Error('Missing hall cue');
  const pause=4.18;
  for(const c of p.clips.filter(c=>c.sceneId==='NY-INTRO')){
    if(c.start.type==='scene' && c.start.offset>0)c.start.offset+=pause;
    if(c.id==='oscar.music.NY-INTRO')c.duration+=pause;
  }
  scenes.get('NY-INTRO').duration+=pause;
  hall.end={type:'scene',offset:hall.start.offset+hall.duration};
  delete hall.duration;
  hall.start=entrance.end={type:'word',utteranceId:second,wordIndex:hallWord,edge:'start',offset:0};
  cut('ny.frame.NY-R13-STORY','R13.ИСТОРИЯ',[[null],[/^открыл/i,art('playbo','Выбор имени')],[/^Так$/]]);
  // Award statues: Lord holds each custom Oscar statue while announcing the nomination, then cuts to the winner.
  for (const [uid, awardId, winnerCue] of [
    ['OSCAR.NY-LORD.8', award01Alien, /^Ворон/i],
    ['OSCAR.NY-PERSONAL-1.3', award03Tape, /^Ник/i],
    ['OSCAR.NY-PERSONAL-2.2', award04Tongue, /^Алексей/i],
    ['OSCAR.NY-PERSONAL-3.3', award05Sheep, /^Владимир/i],
    ['OSCAR.NY-PERSONAL-4.4', award06Mask, /^Кирилл/i],
    ['OSCAR.NY-PERSONAL-5.3', award07Ab, /^Даниил/i],
    ['OSCAR.NY-PERSONAL-6.3', award08Explosion, /^Иван/i],
    ['OSCAR.NY-PERSONAL-7.3', award09Typewriter, /^Егор/i],
    ['OSCAR.NY-PERSONAL-8.4', award10Binder, /^Эдуард/i],
    ['OSCAR.NY-PERSONAL-9.3', award12Camera, /^Ева/i],
    ['OSCAR.NY-PERSONAL-10.2', award13Clock, /^Максим/i],
    ['OSCAR.NY-PERSONAL-11.3', award14Atom, /^Виктория/i],
    ['OSCAR.NY-PERSONAL-12.3', award15Delorean, /^Лекс/i],
    ['OSCAR.NY-PERSONAL-13.3', award16Oops, /^Кристиан/i],
    ['OSCAR.NY-PERSONAL-14.4', award17Scissors, /^Павел/i],
    ['OSCAR.NY-PERSONAL-15.2', award18Burst, /^Артём/i],
    ['OSCAR.NY-PERSONAL-16.3', award19Monkeys, /^Миша/i],
    ['OSCAR.NY-PERSONAL-17.3', award20Oscar, /^Максим/i],
    ['OSCAR.NY-PERSONAL-18.2', award21Karate, /^Ярослав/i],
    ['OSCAR.NY-PERSONAL-19.6', award22Popcorn, /^Виталий/i],
    ['OSCAR.NY-PERSONAL-19.4', award23Vhs, /^Александр/i],
  ]) {
    cut(uid + '.frame', uid, [[null, 'image:' + awardId], [winnerCue]]);
  }
  frame('OSCAR.NY-PORTRAIT.1.frame').assetId=art('group','Коллективный портрет');
  cut('ny.frame.NY-R26-STORY','R26.ИСТОРИЯ',[[null,art('puppets','С детства куклод')],[/^Максим/]]);
  {
    const story26 = scenes.get('NY-R26-STORY');
    const breakStart = story26.duration;
    story26.duration += 10;
    p.clips.push({
      id: 'oscar.videobreak.R26.ИСТОРИЯ',
      sceneId: 'NY-R26-STORY',
      kind: 'frame',
      trackId: 'V1',
      assetId: r26KuklodingVideo,
      start: { type: 'scene', offset: breakStart },
      duration: 10,
    });
  }
  frame('ny.frame.NY-R35-STORY').assetId=art('opg','Пустой штаб');
  cut('ny.frame.NY-R36-STORY','R36.ИСТОРИЯ',[[null],[/флиртовать/i,art('servers','Этичные коллеги')],[/^(Ответы|Что)$/]]);
  cut('OSCAR.NY-END-NEUTRAL.1.frame','OSCAR.NY-END-NEUTRAL.1',[[null],[/^А$/,art('appeal','Последнее заседание')]]);
  function still(sceneId,assetId,offset,duration){
    p.clips.push({id:sceneId+'.still.'+offset,sceneId,kind:'frame',trackId:'V1',assetId,start:{type:'scene',offset},duration});
  }
  still('NY-POST',art('morning','Утро первого января'),0,12);
  for(const [round,...frames] of [
    [21,art('boxie','Цена имени')],[25,art('cake','Рыба в разрезе')],
    [27,art('repaint','До изменения цвета'),art('repaint_hot','Температура правки')],
    [29,art('validator','Проверка билда')]
  ]){
    const index=p.sequence.findIndex(x=>x.stopId==='NY-R'+round);
    if(index<0)throw Error('Missing round '+round);
    const id='NY-INSERT-'+round;
    const scene={id,kind:'epilogue',title:'После раунда '+round,utteranceIds:[],duration:frames.length*3};
    p.scenes.push(scene);
    scenes.set(id,scene);
    p.sequence.splice(index+1,0,{kind:'scene',sceneId:id});
    frames.forEach((asset,i)=>still(id,asset,i*3,3));
  }
  // Show the AI-generated fish cake first (2.5s clean reveal), then overlay the real photo from Slack #fun (4s),
  // then play the Veo video of the fondant fish-cake swimming in a river and eating a falling chunk of mango (10s).
  {
    const cakeScene = scenes.get('NY-INSERT-25');
    const cakeStill = frame('NY-INSERT-25.still.0');
    cakeStill.duration = 6.5;
    cakeScene.duration = 16.5;
    p.clips.push({
      id: 'NY-INSERT-25.real',
      sceneId: 'NY-INSERT-25',
      kind: 'image',
      trackId: 'V2',
      assetId: art('cake_real', 'Настоящий торт-рыба Эдика (Slack #fun)'),
      start: { type: 'scene', offset: 2.5 },
      duration: 4,
      layout: 'screenshot',
      transform: { x: 0.5, y: 0.5, width: 0.55 },
    });
    p.clips.push({
      id: 'NY-INSERT-25.video',
      sceneId: 'NY-INSERT-25',
      kind: 'frame',
      trackId: 'V1',
      assetId: cyberVideo(
        'oscar_r25_fish_cake_river',
        'oscar-r25-fish-cake-river.mp4',
        'R25 · Торт-рыба в реке ест манго (Veo, со звуком)',
        'media/interactive/new_year_2027/graphics/ny_oscar_cake_river.jpg'
      ),
      start: { type: 'scene', offset: 6.5 },
      duration: 10,
    });
  }
}
// The Lord himself shows the disclaimer: a film with its own music in place of the old typed screen.
{
  const id='NY-OPENING', duration=16.6;
  const opening=scenes.get(id);
  delete opening.opening;
  Object.assign(opening,{title:'Дисклеймер',duration});
  p.clips=p.clips.filter(c=>c.sceneId!==id);
  p.clips.push({id:id+'.video',sceneId:id,kind:'frame',trackId:'V1',start:{type:'scene',offset:0},duration,
    assetId:cyberVideo('oscar_disclaimer','oscar-disclaimer.mp4','Дисклеймер ИИ-Лорда (со звуком)','media/interactive/new_year_2027/graphics/ny_oscar_disclaimer.jpg')});
}
// The clips of the archive break the two longest runs of one format: the polls after the drawing and the sixteen questions
// of the final. The first follows the question about the roasts, the second is the musical pause before «Что? Где? Когда?».
for (const [after,...ids] of [['NY-PERSONAL-12',mem1Id,mem1OutId],['NY-R30',mem2Id,mem2OutId]]) {
  const index=p.sequence.findIndex(n=>(n.stopId??n.sceneId)===after);
  if(index<0) throw Error('Нет места для архива: '+after);
  p.sequence.splice(index+1,0,...ids.map(sceneId=>({kind:'scene',sceneId})));
}
const skeleton = '# '+p.title+'\n\n```chronicles-config\n{}\n```\n';
writeFileSync(new URL(base+'oscar-project.md',root),writeMarkdown(skeleton,skeleton,p));
writeFileSync(new URL('docs/guardians_edition/OSCAR_2027_SCRIPT.md',root),oscarScript(p));
console.log(p.stops.length,'раундов,',p.utterances.length,'реплик');
