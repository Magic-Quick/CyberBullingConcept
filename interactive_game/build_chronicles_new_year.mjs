import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => fs.readFileSync(path.join(root, p), 'utf8');
const hash = text => crypto.createHash('sha256').update(text).digest('hex');
const script = read('docs/guardians_edition/NEW_YEAR_2027_SPECIAL_SCRIPT.md').replace(/\r/g, '');
const master = read('repo/src/chronicles/default-project.md').replace(/\r/g, '');
const original = JSON.parse(master.match(/\x60\x60\x60chronicles-config\s*([^]*?)\n\x60\x60\x60/)[1]);
const parseLines = text => {
  const result = {};
  const rows = text.split('\n');
  for (let i = 0; i < rows.length; i++) {
    const m = rows[i].match(/\[ГОЛОС ЛОРДА ([^\]]+)\]/);
    if (!m) continue;
    const body = [];
    for (let j = i + 1; j < rows.length && !rows[j].includes('[КОНЕЦ РЕПЛИКИ]'); j++) {
      const line = rows[j].replace(/^\s*\x60?\s*/, '').replace(/\s*\x60\s*$/, '').trim();
      if (line) body.push(line);
    }
    if (body.length) result[m[1]] = body.join(' ');
  }
  return result;
};
const lines = parseLines(script);
const originalLines = parseLines(master);
const originalByText = new Map(original.utterances.filter(u => u.speakerId === 'lord' && originalLines[u.id] && u.audioAssetId)
  .map(u => [originalLines[u.id], u]));
const project = { schemaVersion: 1, id: 'chronicles-new-year-2027', title: 'Хроники Продакшен-Ковчега · Новый год',
  tracks: original.tracks, assets: [], utterances: [], scenes: [], clips: [], stops: [], sequence: [], extras: [] };
const assets = new Map();
const addAsset = a => { if (!assets.has(a.id)) assets.set(a.id, a); return a.id; };
const originalAssets = new Map(original.assets.map(a => [a.id, a]));
const trailer = JSON.parse(read('repo/src/chronicles/trailer-project.md').match(/\x60\x60\x60chronicles-config\s*([^]*?)\n\x60\x60\x60/)[1]);
const trailerAssets = new Map(trailer.assets.map(a => [a.id, a]));
const trailerAudio = id => {
  const asset = trailerAssets.get(id) || originalAssets.get(id);
  if (!asset || asset.kind !== 'audio' || asset.path && !fs.existsSync(path.join(root, asset.path)))
    throw Error('Нет звука трейлера ' + id);
  return addAsset(asset);
};
const media = 'media/interactive/new_year_2027';
fs.mkdirSync(path.join(root, media, 'graphics'), { recursive: true });
const cacheFile = path.join(root, media, 'generated-voice.json');
const recordings = fs.existsSync(cacheFile) ? JSON.parse(fs.readFileSync(cacheFile, 'utf8')).clips : {};
const archive = JSON.parse(read(media + '/recap-archive.json'));
const recipe = JSON.parse(read('media/interactive/chronicles/voice-manifest.json'));
const image = (name, source) => {
  const target = media + '/graphics/' + name + path.extname(source);
  fs.copyFileSync(path.join(root, source), path.join(root, target));
  return addAsset({ id: 'image:ny.' + name, kind: 'image', path: target, label: name });
};
const lord = 'media/visual/generated/ИИ_Лорд/';
const art = 'media/visual/generated/NewYear2027/';
const shots = 'media/slack_screenshots/new_year_2027/';
const geminiClock = image('kurants_gemini', 'interactive_game/Gemini_Generated_Image_b701c41be704ec80.jpeg');
const pics = {
  throne: image('throne', lord + 'ai_lord_throne_room_grand_eyes_new_year.png'),
  book: image('book', lord + 'ai_lord_throne_book_reading_new_year.png'),
  face: image('face', lord + 'ai_lord_face_closeup_new_year.png'),
  eyes: image('eyes', lord + 'ai_lord_face_eyes_macro_new_year.png'),
  r2a: image('r2a', art + 'scene_r2a_mamusin_cuckchair.png'),
  r2b: image('r2b', art + 'scene_r2b_claude_at_mamusin_pc.png'),
  r3a: image('r3a', art + 'scene_r3a_claude_mascot_attack_v11.png'),
  r3b: image('r3b', art + 'scene_r3b_gosuslugi_devours_claude_v8.png'),
  end1: image('end1', art + 'end1_good_vr_corporate_party.png'),
  end2: image('end2', art + 'end2_neutral_toxie_last_supper.png'),
  end3: image('end3', art + 'end3_bad_reindeer_coders_sleigh.png'),
  intro: image('intro', shots + '01_intro_fun_fighting.webp'),
  r1blur: image('r1blur', shots + '02_r1_mascot_credits_blurred.webp'),
  r2blur: image('r2blur', shots + '03_r2_kukloding_blurred.webp'),
  r2clean: image('r2clean', shots + '03_r2_kukloding_clean.webp'),
  r3blur: image('r3blur', shots + '04_r3_gosuslugi_blurred.webp'),
  r3clean: image('r3clean', shots + '04_r3_gosuslugi_clean.webp'),
  toxie: image('toxie', shots + '05_end2_toxie_card.webp'),
  kurants: Array(10).fill(geminiClock),
};
const ref = (id, edge) => ({ type: 'utterance', utteranceId: id, edge, offset: 0 });
const wordRef = (id, word) => {
  const index = (recordings[id] || archive[id])?.words?.findIndex(w => w.text.toLocaleLowerCase('ru').replace(/[^а-яё]/gu, '') === word);
  return index >= 0 ? { type: 'word', utteranceId: id, wordIndex: index, edge: 'start', offset: 0 } : ref(id, 'start');
};
const reuseImage = key => {
  const asset = originalAssets.get('image:' + key);
  if (!asset) throw Error('Нет кадра Хроник ' + key);
  return addAsset(asset);
};
// Use the actual wide files for these portraits. Some Chronicle image keys
// exist only in the framing manifest and have no browser asset mapping.
const portraitFiles = {

  retro_film_artem_khukhro_guyver_gemini_v19: 'retro_film_artem_khukhro_guyver_gemini_v19_wide_20261119.webp',
  retro_film_vika_neural_corruption_v3: 'retro_film_vika_face_retouched_20261122.webp'
};
const portraitImage = key => {
  // The wide derivative contains an inset copy of the portrait. Use the clean original.
  if (key === 'retro_soviet_film_pavel_playbox_logo_gpt_v4')
    return addAsset({ id: 'image:ny.portrait.' + key, kind: 'image', key: 'retro_film_pavel', label: key });
  const file = 'media/visual/generated/Gui/framing/' + portraitFiles[key];
  if (!portraitFiles[key] || !fs.existsSync(path.join(root, file))) throw Error('Нет портрета ' + key);
  return addAsset({ id: 'image:ny.portrait.' + key, kind: 'image', path: file, label: key });
};
const leadIns = new Set(['INTRO.01']);
const atWord = (id, index) => {
  if (!(recordings[id] || archive[id])?.words?.[index]) throw Error('Нет слова ' + id + ':' + index);
  return { type: 'word', utteranceId: id, wordIndex: index, edge: 'start', offset: 0 };
};
const used = new Set();
function utterance(id) {
  if (used.has(id)) return;
  const archived = archive[id];
  const text = archived?.text || lines[id];
  if (!text) throw Error('Нет реплики ' + id);
  used.add(id);
  const old = originalByText.get(text);
  const u = { id, speakerId: 'lord', text, textHash: hash(text), duration: old?.duration || Math.max(2, text.length / 14) };
  const recorded = recordings[id];
  if (archived?.text_sha256 === u.textHash) {
    u.audioAssetId = addAsset({ id: 'audio:ny.' + u.textHash.slice(0, 24), kind: 'audio',
      path: archived.file, duration: archived.duration, sha256: archived.audio_sha256 });
    u.audioTextHash = u.textHash;
    u.duration = archived.duration;
    u.words = archived.words;
  } else if (recorded?.text_sha256 === u.textHash && recorded.voice_id === recipe.voice_id &&
      recorded.model_id === recipe.model_id && fs.existsSync(path.join(root, recorded.file))) {
    u.audioAssetId = addAsset({ id: 'audio:ny.' + u.textHash.slice(0, 24), kind: 'audio',
      path: recorded.file, duration: recorded.duration, sha256: recorded.audio_sha256 });
    u.audioTextHash = u.textHash;
    u.duration = recorded.duration;
    if (recorded.words?.length) u.words = recorded.words;
  } else if (old?.audioAssetId && originalAssets.has(old.audioAssetId)) {
    u.audioAssetId = addAsset(originalAssets.get(old.audioAssetId));
    u.audioTextHash = u.textHash;
    if (old.words) u.words = old.words;
  }
  project.utterances.push(u);
}
let clipNo = 0;
function scene(id, title, kind, ids, imageId, screens = []) {
  ids.forEach(utterance);
  const duration = ids.reduce((n, k) => n + project.utterances.find(u => u.id === k).duration + (leadIns.has(k) ? 2 : 0), 0);
  project.scenes.push({ id, title, kind, utteranceIds: ids, duration: Math.max(duration, 2) });
  const clip = (kind, trackId, data) => project.clips.push({ id: 'ny.clip.' + (++clipNo), sceneId: id, kind, trackId, ...data });
  clip('frame', 'V1', { assetId: imageId, start: { type: 'scene', offset: 0 }, duration: Math.max(duration, 2) + 1 });
  let offset = 0;
  for (const key of ids) {
    const u = project.utterances.find(x => x.id === key);
    if (leadIns.has(key)) offset += 2;
    clip('voice', 'A1', { utteranceId: key, assetId: u.audioAssetId, start: { type: 'scene', offset }, duration: u.duration });
    clip('subtitle', 'T1', { utteranceId: key, start: ref(key, 'start'), end: ref(key, 'end'), duration: u.duration });
    offset += u.duration;
  }
  for (const [key, pic, cleanExposure = 2, start, end] of screens) {
    clip('image', 'V2', { assetId: pic, start: start || ref(key, 'start'), end: end || ref(key, 'end'), layout: 'screenshot',
      transform: { x: .5, y: .44, width: .68 }, cleanExposure });
  }
}
const intro = ['INTRO.01','INTRO.02','INTRO.03','INTRO.04','INTRO.05'];
const opening = structuredClone(original.scenes.find(s => s.opening));
opening.id = 'NY-OPENING';
opening.opening.cycleText = '[ НОВОГОДНИЙ СПЕЦВЫПУСК ]';
project.scenes.push(opening);
project.sequence.push({ kind: 'scene', sceneId: opening.id });
scene('NY-INTRO', 'В предыдущих сериях', 'intro', ['RECAP.01','RECAP.02','RECAP.03','RECAP.04','RECAP.05'], reuseImage('retro_film_playrium_trap_conveyor_v1'));
for (const [label, key, start] of [
  ['airlock', 'retro_film_airlock_gatekeeper_gemini_v1', ref('RECAP.02', 'start')],
  ['ship', 'kovcheg_ark_ship_exterior_cistam', wordRef('RECAP.02', 'космос')],
  ['mickey', 'retro_horror_film_mickey_catacomb_stasis_wide_gemini_v1', ref('RECAP.03', 'start')],
  ['mickeyClose', 'retro_horror_film_mickey_biovat_slime_gemini_v6', ref('RECAP.04', 'start')],
  ['edik', 'retro_warhammer_eduard_levin_gpt_v3', ref('RECAP.05', 'start')],
]) project.clips.push({ id: 'ny.frame.recap.' + label, sceneId: 'NY-INTRO', kind: 'frame', trackId: 'V1',
  assetId: reuseImage(key), start, ...(label === 'mickeyClose' ? { transform: { x: .33, y: .52, scale: 1.85 } } : {}) });
const cowVideoPath = media + '/video/cow-quote-silent.mp4';
if (!fs.existsSync(path.join(root, cowVideoPath))) throw Error('Нет короткого видео коровы');
const cowDuration = 10;
const cowVideo = { id: 'video:ny.cow-silent', kind: 'video', path: cowVideoPath, duration: cowDuration,
  sha256: hash(fs.readFileSync(path.join(root, cowVideoPath))) };
addAsset(cowVideo);
const cowStart = ref('RECAP.05', 'end');
project.clips.push({ id: 'ny.frame.recap.cow', sceneId: 'NY-INTRO', kind: 'frame', trackId: 'V1',
  assetId: cowVideo.id, start: cowStart, end: { ...cowStart, offset: cowDuration } });
const recap = project.scenes.find(s => s.id === 'NY-INTRO');
recap.duration += cowDuration;
project.clips.find(c => c.sceneId === recap.id && c.kind === 'frame').duration += cowDuration - 1;
for (const [id, endId, avatar, name, title] of [
  ['RECAP.05', 'RECAP.05', 'avatar_eduard', 'Эдуард Левин', 'Зодчий Игрового Замысла'],
]) project.clips.push({ id: 'ny.recap.badge.' + id, sceneId: 'NY-INTRO', kind: 'nameplate', trackId: 'V3',
  start: ref(id, 'start'), end: ref(endId, 'end'), avatarAssetId: reuseImage(avatar),
  text: name, title, typewriter: false, layout: 'character', color: '#06d6a0',
  transform: { x: .04, y: .05, width: .7, opacity: 1 } });
scene('NY-LORD', 'Выход ИИ-Лорда', 'intro', intro, pics.throne, [['INTRO.04', pics.intro, 2, wordRef('INTRO.04', 'но'), wordRef('INTRO.04', 'ярослав')]]);
for (const [id, pic] of [['INTRO.01',pics.throne],['INTRO.02',pics.book],['INTRO.03',reuseImage('retro_film_openspace_ventilation_gemini_v1')],['INTRO.04',pics.book],['INTRO.05',pics.kurants[0]]]) {
  project.clips.push({ id: 'ny.frame.' + id, sceneId: 'NY-LORD', kind: 'frame', trackId: 'V1',
    assetId: pic, start: ref(id, 'start'), cleanExposure: id === 'INTRO.05' ? 2 : 0 });
}
const arenaVideoPath = media + '/video/lord-arena-beating-silent.mp4';
if (!fs.existsSync(path.join(root, arenaVideoPath))) throw Error('Нет видео подпольного файтинга');
const arenaVideo = { id: 'video:ny.lord-arena-beating', kind: 'video', path: arenaVideoPath, duration: 10.03,
  sha256: hash(fs.readFileSync(path.join(root, arenaVideoPath))) };
addAsset(arenaVideo);
project.clips.push({ id: 'ny.frame.INTRO.04.arena', sceneId: 'NY-LORD', kind: 'frame', trackId: 'V1',
  assetId: arenaVideo.id, start: wordRef('INTRO.04', 'ярослав'), end: atWord('INTRO.04', 37) });
project.clips.push({ id: 'ny.frame.INTRO.04.verdict', sceneId: 'NY-LORD', kind: 'frame', trackId: 'V1',
  assetId: pics.throne, start: atWord('INTRO.04', 37), end: ref('INTRO.04', 'end') });
function portrait(sceneId, id, pic, name, title) {
  const start = { ...ref(id, 'start'), offset: -2 };
  project.clips.push({ id: 'ny.portrait.' + id, sceneId, kind: 'frame', trackId: 'V1',
    assetId: pic, start, end: ref(id, 'end'), cleanExposure: 1.25 });
  project.clips.push({ id: 'ny.name.' + id, sceneId, kind: 'nameplate', trackId: 'V3',
    text: name, title, start, end: ref(id, 'end'), layout: 'character', typewriter: true,
    color: '#06d6a0', transform: { x: .04, y: .05, width: .7, opacity: 1 } });
}
portrait('NY-LORD', 'INTRO.01', pics.throne, 'ИИ-Лорд', 'Верховный Хронометрист Цитадели');
project.sequence.push({ kind: 'scene', sceneId: 'NY-INTRO' }, { kind: 'scene', sceneId: 'NY-LORD' });
// Hoist shared music assets so game rounds can also use the trailer rock riff.
const forge = trailerAudio('audio:titan_forge');
const quiet = trailerAudio('audio:desolate_cry');
const riff = trailerAudio('audio:trailer-death-star-riff');
const song = trailerAudio('audio:trailer-original-song');
const morlock = trailerAudio('audio:trailer-morlock-intro');
const jinglePath = media + '/music/jingle-bells-tim-burton-waltz.mp3';
if (!fs.existsSync(path.join(root, jinglePath))) throw Error('Нет трека ' + jinglePath);
const jingle = addAsset({ id: 'audio:ny.jingle-bells-waltz', kind: 'audio', path: jinglePath,
  duration: 83.04, label: 'Jingle Bells (Tim Burton Waltz)',
  sha256: hash(fs.readFileSync(path.join(root, jinglePath))) });
const formats = ['millionaire','pole_chudes','chgk'];
for (let n = 1; n <= 3; n++) {
  const prefix = 'R' + n + '.';
  const gid = 'NY-R' + n;
  const introIds = ['ВХОД','КОНТЕКСТ','ВОПРОС'].map(x => prefix + x);
  if (n === 1) introIds.push(prefix + 'ВАРИАНТЫ');
  // Each round owns its copy of the shared tie announcement, so its timeline
  // remains in the current game scene.
  lines[prefix + 'РАЗДЕЛЕНИЕ'] = lines['COMMON.NEAR_TIE'];
  const reactions = {};
  const reactionIds = Object.keys(lines).filter(k => k.startsWith(prefix) && !introIds.includes(k) && k !== prefix + 'ИСТОРИЯ');
  const pick = suffix => reactionIds.filter(k => k === prefix + suffix || k.startsWith(prefix + suffix + '.'));
  reactions.correct = pick('ВЕРНО');
  reactions.near_tie = [prefix + 'РАЗДЕЛЕНИЕ'];
  reactions.exhausted = n === 2 ? pick('ЛИМИТ') : [];
  if (n === 3) { delete reactions.near_tie; reactions.reveal = pick('РАСКРЫТИЕ_ОТВЕТА'); }
  if (n === 2) {
    for (const [event, suffix] of Object.entries({ letter_correct:'БУКВА.ВЕРНО', letter_misplaced:'БУКВА.ДРУГОЕ_МЕСТО',
      letter_wrong:'БУКВА.НЕВЕРНО', word_wrong:'СЛОВО.НЕВЕРНО', repeat:'ПОВТОР', empty:'ВВОД.ПУСТО',
      invalid:'ВВОД.НЕКОРРЕКТНО', too_long:'ВВОД.ДЛИНА' })) reactions[event] = pick(suffix);
  } else {
    if (n === 1) for (const key of ['A','C','D']) reactions['wrong.' + key] = pick('ОШИБКА.' + key);
    reactions.empty = pick('ПУСТО'); reactions.repeat = pick('ПОВТОР');
  }
  const allIds = [...new Set([...introIds, ...Object.values(reactions).flat().filter(k => k.startsWith(prefix))])];
  const hand = gid + '-HAND', gameScene = gid + '-GAME', room = gid + '-STORY';
  scene(hand, 'Передача слова ' + n, 'handoff', [], pics.throne);
  // The game context clip below owns the screenshot throughout the question.
  scene(gameScene, 'Рубрика ' + n, 'game', allIds, pics.kurants[n]);
  // Return to the host before the question; never leave a guest on screen
  // outside the span in which that guest is mentioned.
  project.clips.push({ id: 'ny.frame.host.context.' + n, sceneId: gameScene, kind: 'frame', trackId: 'V1',
    assetId: pics.book, start: ref(prefix + 'КОНТЕКСТ', 'start'), end: ref(prefix + 'КОНТЕКСТ', 'end') });
  project.clips.push({ id: 'ny.kurants.entry.' + n, sceneId: gameScene, kind: 'frame', trackId: 'V1',
    assetId: pics.kurants[n], start: ref(prefix + 'ВХОД', 'start'), end: ref(prefix + 'ВХОД', 'end'), cleanExposure: 2 });
  for (const id of reactions.correct) {
    const word = n === 1 ? 'сдвинулась' : 'провернулась';
    project.clips.push({ id: 'ny.kurants.correct.' + n + '.' + id, sceneId: gameScene, kind: 'frame', trackId: 'V1',
      assetId: pics.kurants[6+n], event: id, start: wordRef(id, word), end: ref(id, 'end'), cleanExposure: 1 });
  }
  if (n === 2) for (const id of reactions.exhausted) {
    project.clips.push({ id: 'ny.kurants.exhausted.' + id, sceneId: gameScene, kind: 'frame', trackId: 'V1',
      assetId: pics.kurants[2], event: id, start: wordRef(id, 'шестерня'), end: ref(id, 'end') });
  }
  const identities = [
    [
      [27, 40, 'retro_soviet_film_pavel_playbox_logo_gpt_v4', 'avatar_pavel', 'Павел Самойленко', 'Архи-Цензор Синтаксической Ереси'],
      [40, 53, 'retro_film_artem_khukhro_guyver_gemini_v19', 'avatar_huhro', 'Артём Хухро', 'Техноэкзорцист Графической Скверны']
    ],
    [[3, 16, 'retro_film_vika_neural_corruption_v3', 'retro_film_vika_neural_corruption_v3', 'Виктория Фесенко', 'Верховная Настоятельница Пиксельного Канона']],
    [[43, null, 'retro_soviet_film_pavel_playbox_logo_gpt_v4', 'avatar_pavel', 'Павел Самойленко', 'Архи-Цензор Синтаксической Ереси']]
  ];
  for (const [from, to, pic, avatar, name, title] of identities[n - 1]) {
    const id = prefix + 'КОНТЕКСТ', start = atWord(id, from), end = to === null ? ref(id, 'end') : atWord(id, to);
    project.clips.push({ id: 'ny.portrait.' + n + '.' + from, sceneId: gameScene, kind: 'frame', trackId: 'V1',
      assetId: portraitImage(pic), start, end });
    project.clips.push({ id: 'ny.name.' + n + '.' + from, sceneId: gameScene, kind: 'nameplate', trackId: 'V3',
      avatarAssetId: reuseImage(avatar), text: name, title, start, end, layout: 'character', typewriter: false,
      color: '#06d6a0', transform: { x: .04, y: .05, width: .7, opacity: 1 } });
  }
  // Only the intro runs sequentially. Reactions are selected by GameRound.
  const story = prefix + 'ИСТОРИЯ';
  scene(room, 'Продолжение ' + n, 'room', [story], n === 1 ? pics.book : pics.throne,
    n === 1 ? [] : n === 2 ? [[story, pics.r2clean, 2, ref(story, 'start'), wordRef(story, 'мамусин')]]
      : [[story, pics.r3clean, 2, ref(story, 'start'), wordRef(story, 'достаточно')]]);
  if (n === 1) {
    for (const [from, to, pic, avatar, name, title] of [
      [10, 22, 'retro_soviet_film_pavel_playbox_logo_gpt_v4', 'avatar_pavel', 'Павел Самойленко', 'Архи-Цензор Синтаксической Ереси'],
      [24, 31, 'retro_film_artem_khukhro_guyver_gemini_v19', 'avatar_huhro', 'Артём Хухро', 'Техноэкзорцист Графической Скверны'],
      [31, 43, 'retro_film_vika_neural_corruption_v3', null, 'Виктория Фесенко', 'Верховная Настоятельница Пиксельного Канона']
    ]) {
      const start = atWord(story, from), end = atWord(story, to), assetId = portraitImage(pic);
      project.clips.push({ id: 'ny.story.portrait.' + from, sceneId: room, kind: 'frame', trackId: 'V1', assetId, start, end });
      project.clips.push({ id: 'ny.story.name.' + from, sceneId: room, kind: 'nameplate', trackId: 'V3',
        avatarAssetId: avatar ? reuseImage(avatar) : assetId, text: name, title, start, end,
        layout: 'character', typewriter: false, color: '#06d6a0', transform: { x: .04, y: .05, width: .7, opacity: 1 } });
    }
    const r1VideoPath = media + '/video/r1-boxie-vault-silent.mp4';
    if (!fs.existsSync(path.join(root, r1VideoPath))) throw Error('Нет видео финала R1');
    const r1Video = { id: 'video:ny.r1-boxie-vault', kind: 'video', path: r1VideoPath, duration: 10.03,
      sha256: hash(fs.readFileSync(path.join(root, r1VideoPath))) };
    addAsset(r1Video);
    project.clips.push({ id: 'ny.frame.r1.vault', sceneId: room, kind: 'frame', trackId: 'V1',
      assetId: r1Video.id, start: wordRef(story, 'надеюсь'), end: ref(story, 'end') });
  }
  if (n === 2) project.clips.push({ id: 'ny.kurants.last.gear', sceneId: room, kind: 'frame', trackId: 'V1',
    assetId: pics.kurants[8], start: wordRef(story, 'последняя'), end: ref(story, 'end'), cleanExposure: 2 });
  if (n === 2) {
    const r2VideoPath = media + '/video/r2-mamusin-cuckold-claude-silent.mp4';
    if (!fs.existsSync(path.join(root, r2VideoPath))) throw Error('Нет видео финала R2');
    const r2Video = { id: 'video:ny.r2-mamusin-claude', kind: 'video', path: r2VideoPath, duration: 10.0,
      sha256: hash(fs.readFileSync(path.join(root, r2VideoPath))) };
    addAsset(r2Video);
    const r2Start = wordRef(story, 'мамусин');
    const r2End = { ...r2Start, offset: 10.0 };
    project.clips.push({ id: 'ny.frame.r2.veo', sceneId: room, kind: 'frame', trackId: 'V1',
      assetId: r2Video.id, start: r2Start, end: r2End });
    project.clips.push({ id: 'ny.frame.r2.куклод', sceneId: room, kind: 'frame', trackId: 'V1',
      assetId: pics.r2b, start: r2End, end: wordRef(story, 'последняя') });
    project.clips.push({ id: 'ny.recap.badge.mamusin', sceneId: room, kind: 'nameplate', trackId: 'V3',
      start: wordRef(story, 'мамусин'), end: wordRef(story, 'граните'), avatarAssetId: reuseImage('avatar_mamusin'),
      text: 'Максим Мамусин', title: 'Палач Старого Стека', typewriter: false, layout: 'character',
      color: '#06d6a0', transform: { x: .04, y: .05, width: .7, opacity: 1 } });
  }
  if (n === 3) {
    // Word-synced zero-spoiler background montage before the R3 video starts (do not hold r3a).
    const r3VideoPath = media + '/video/r3-gosuslugi-devours-claude-silent.mp4';
    if (!fs.existsSync(path.join(root, r3VideoPath))) throw Error('Нет видео финала R3');
    const r3Video = { id: 'video:ny.r3-gosuslugi', kind: 'video', path: r3VideoPath, duration: 10.0,
      sha256: hash(fs.readFileSync(path.join(root, r3VideoPath))) };
    addAsset(r3Video);
    const r3Start = wordRef(story, 'достаточно');
    const r3End = { ...r3Start, offset: 10.0 };
    for (const [label, assetId, start, end] of [
      ['vacuum', reuseImage('retro_film_clientarch_billionaires_space_freeze_gemini_v10'), wordRef(story, 'вакуум'), wordRef(story, 'клиентархи')],
      ['clientarchs', reuseImage('retro_film_clientarch_fleet_revisions_volley_v1'), wordRef(story, 'клиентархи'), wordRef(story, 'чтобы')],
      ['senior', reuseImage('retro_film_coders_openspace_desiccated_corpse_v13'), wordRef(story, 'чтобы'), r3Start],
    ]) {
      project.clips.push({ id: 'ny.frame.r3.' + label, sceneId: room, kind: 'frame', trackId: 'V1',
        assetId, start, end });
    }
    project.clips.push({ id: 'ny.frame.r3.veo', sceneId: room, kind: 'frame', trackId: 'V1',
      assetId: r3Video.id, start: r3Start, end: r3End });
    project.clips.push({ id: 'ny.frame.r3.notice', sceneId: room, kind: 'frame', trackId: 'V1',
      assetId: pics.r3b, start: r3End });
  }
  const originalStop = original.stops.find(s => s.game.show === formats[n-1]);
  const template = originalStop?.game;
  const showBed = addAsset(originalAssets.get(template.thinkingAssetId));
  const labels = n === 1 ? ['На перевод правок от Суперселла с человеческого на понятный','На голосование за кличку для собаки','На поиск пропавшей записи воркшопа Мамусина','На расшифровку сообщений Горина в английской раскладке']
    : [];
  const game = { id: gid, kind: n === 2 ? 'word' : n === 3 ? 'free' : 'choice', show: formats[n-1],
    question: lines[prefix + 'ВОПРОС'], introIds, maxWrong: n === 2 ? 4 : 1, reactions,
    contextAssetId: pics['r' + n + 'blur'], thinkingAssetId: showBed, graphics: template?.graphics };
  if (n === 2) game.answer = 'КУКЛОДИНГ';
  else if (n === 3) { game.answer = 'Госуслуги'; game.acceptedAnswers = ['Гос услуги','Госуслуги РФ','gosuslugi','gosuslugi.ru']; }
  else { game.answer = 'B'; game.options = labels.map((text, i) => ({ id: 'ABCD'[i], text, correct: i === 1 })); }
  for (const id of Object.values(game.graphics || {})) if (originalAssets.has(id)) addAsset(originalAssets.get(id));
  const roundRiffIn = [45, 68, 92][n - 1];
  // Place both sides of the cut on the timeline so seeking needs no prior playback.
  const showStart = n === 1 ? wordRef(introIds[0], 'помощью')
    : n === 2 ? wordRef(introIds[0], 'девять') : ref(introIds[1], 'start');
  if (n < 3 && showStart.type !== 'word') throw Error('Нет музыкальной метки ' + introIds[0]);
  project.clips.push({ id: 'ny.rock.before-show.' + n, sceneId: gameScene,
    kind: 'audio', trackId: 'A2', assetId: riff,
    start: { type: 'scene', offset: 0 }, end: showStart,
    sourceIn: roundRiffIn, sourceOut: 146.3, loop: true, gain: .82, voiceDuck: .22, fadeIn: .2, fadeOut: .4 });
  project.clips.push({ id: n === 1 ? 'ny.millionaire.after-attention' : 'ny.show.intro.' + n,
    sceneId: gameScene, kind: 'audio', trackId: 'A2', assetId: showBed,
    start: showStart, end: ref(introIds.at(-1), 'end'), loop: true,
    gain: .65, voiceDuck: .25, fadeIn: .25, fadeOut: .25 });
  project.clips.push({ id: 'context.' + gid, sceneId: gameScene, kind: 'image', trackId: 'V2',
    assetId: game.contextAssetId, start: ref(prefix + 'ВОПРОС', 'start'), layout: 'screenshot',
    transform: { x: .5, y: .44, width: .68 } });
  const originalCues = original.clips.filter(c => c.sceneId === originalStop.gameSceneId && c.kind === 'sfx');
  function copyCue(oldEvent, event, start) {
    for (const cue of originalCues.filter(c => c.event === oldEvent)) {
      const asset = originalAssets.get(cue.assetId);
      if (!asset) continue;
      addAsset(asset);
      project.clips.push({ ...cue, id: 'ny.sfx.' + (++clipNo), sceneId: gameScene,
        event, start, end: undefined });
    }
  }
  const questionEvent = prefix + 'ВОПРОС';
  copyCue(template.introIds.find(id => id.endsWith('.ВОПРОС')), questionEvent, ref(questionEvent, 'start'));
  for (const [event, ids] of Object.entries(reactions)) {
    const oldIds = template.reactions[event] || (event.startsWith('wrong.') ? template.reactions.wrong || template.reactions['wrong.A'] : []);
    for (const [i, id] of ids.entries()) {
      const oldId = oldIds?.[i % oldIds.length];
      if (oldId) copyCue(oldId, id, ref(id, 'start'));
    }
  }
  const waitEvent = 'WAIT_' + gid;
  copyCue('WAIT_' + template.id, waitEvent, ref(introIds[introIds.length - 1], 'end'));
  project.stops.push({ id: gid, label: 'Рубрика ' + n, theme: formats[n-1], handoffSceneId: hand, gameSceneId: gameScene, roomSceneId: room, game });
  project.sequence.push({ kind: 'stop', stopId: gid }, { kind: 'scene', sceneId: room });
}
const endingIntroCuts = {
  GOOD: [
    ['END.GOOD.01', 3.5, 9.5, pics.throne],
    ['END.GOOD.01', 14.0, 19.0, pics.face],
  ],
  NEUTRAL: [
    ['END.NEUTRAL.01', 3.5, 9.0, pics.throne],
    ['END.NEUTRAL.01', 12.5, 16.5, pics.book],
  ],
  BAD: [
    ['END.BAD.01', 3.5, 9.0, pics.throne],
    ['END.BAD.01', 13.0, 17.5, pics.eyes],
  ],
};
const endingLordCycle = {
  GOOD: [pics.throne, pics.face, pics.book, pics.eyes],
  NEUTRAL: [pics.face, pics.book, pics.eyes, pics.throne],
  BAD: [pics.face, pics.eyes, pics.book, pics.throne],
};
const END_LOOP_DUR = 8.5;
const END_SEAM_PRE = 2.2;  // 0.7s before the 1.5s xfade seam starts (at 7.0s)
const END_SEAM_POST = 1.2; // 1.2s after the 8.5s -> 0.0s wraparound
for (const [key, pic, videoFile] of [
  ['GOOD', pics.kurants[4], 'end1-good-vr-corporate-party-silent.mp4'],
  ['NEUTRAL', pics.kurants[5], 'end2-neutral-toxie-last-supper-silent.mp4'],
  ['BAD', pics.kurants[6], 'end3-bad-reindeer-coders-sleigh-silent.mp4'],
]) {
  const ids = Object.keys(lines).filter(k => k.startsWith('END.' + key + '.')).sort();
  const id = 'NY-END-' + key;
  scene(id, 'Финал', 'verdict', ids, pic);
  project.clips.find(c => c.sceneId === id && c.kind === 'frame').cleanExposure = 3;
  const second = ids[1];
  if (second) {
    const endVideoPath = media + '/video/' + videoFile;
    if (!fs.existsSync(path.join(root, endVideoPath))) throw Error('Нет видео концовки ' + key);
    const endVideo = { id: 'video:ny.end-' + key.toLowerCase(), kind: 'video', path: endVideoPath, duration: 8.5,
      sha256: hash(fs.readFileSync(path.join(root, endVideoPath))) };
    addAsset(endVideo);
    const endSceneDur = project.scenes.find(s => s.id === id).duration;
    project.clips.push({ id: 'ny.frame.end.' + key.toLowerCase(), sceneId: id, kind: 'frame', trackId: 'V1',
      assetId: endVideo.id, start: ref(second, 'start'), end: { type: 'scene', offset: endSceneDur + 1 },
      loop: true, cleanExposure: 2 });
  }
  let cutIdx = 0;
  for (const [uid, from, to, assetId] of endingIntroCuts[key]) {
    project.clips.push({ id: `ny.frame.end.${key.toLowerCase()}.lord.${++cutIdx}`, sceneId: id, kind: 'frame', trackId: 'V1',
      assetId, start: { ...ref(uid, 'start'), offset: from }, end: { ...ref(uid, 'start'), offset: to } });
  }
  if (second) {
    const firstDur = project.utterances.find(u => u.id === ids[0]).duration;
    const videoSpan = project.scenes.find(s => s.id === id).duration + 6 + 1 - firstDur;
    const cycle = endingLordCycle[key];
    for (let k = 1; k * END_LOOP_DUR - END_SEAM_PRE < videoSpan - 0.5; k++) {
      const from = Number((k * END_LOOP_DUR - END_SEAM_PRE).toFixed(3));
      let to = Number((k * END_LOOP_DUR + END_SEAM_POST).toFixed(3));
      if (to > videoSpan - 1.5) to = Number(videoSpan.toFixed(3));
      project.clips.push({ id: `ny.frame.end.${key.toLowerCase()}.lord.${++cutIdx}`, sceneId: id, kind: 'frame', trackId: 'V1',
        assetId: cycle[(k - 1) % cycle.length],
        start: { ...ref(second, 'start'), offset: from },
        end: { ...ref(second, 'start'), offset: to } });
    }
  }
  project.sequence.push({ kind: 'scene', sceneId: id });
}
// Music follows the trailer's quiet opening, heavy riff, brutal Jingle Bells and song finale.
// The question and the voting pause use the same show theme.
project.clips.push({ id: 'opening.music', sceneId: 'NY-OPENING', kind: 'audio', trackId: 'A2',
  assetId: forge, start: { type: 'scene', offset: 0 }, duration: opening.duration,
  gain: 1, fadeIn: 1.5, fadeOut: .4 });
function music(sceneId, assetId, sourceIn, sourceOut, gain = .85, voiceDuck = .18) {
  const target = project.scenes.find(s => s.id === sceneId);
  project.clips.push({ id: 'ny.music.' + sceneId, sceneId, kind: 'audio', trackId: 'A2', assetId,
    start: { type: 'scene', offset: 0 }, end: { type: 'scene', offset: target.duration },
    sourceIn, sourceOut, loop: true, gain, voiceDuck, fadeIn: .5, fadeOut: 1.2 });
}
music('NY-INTRO', riff, 45, 146.3, .95);
// NY-LORD: Tim Burton Jingle Bells on New Year talk, hard rock riff on the underground fighting club,
// then back to Jingle Bells when locking the Kurants at 23:59:59.
const fightStart = wordRef('INTRO.04', 'но');
project.clips.push(
  { id: 'ny.music.NY-LORD.ny-open', sceneId: 'NY-LORD', kind: 'audio', trackId: 'A2', assetId: jingle,
    start: { type: 'scene', offset: 0 }, end: fightStart,
    sourceIn: 0, sourceOut: 83.04, loop: true, gain: .85, voiceDuck: .24, fadeIn: .45, fadeOut: .4 },
  { id: 'ny.music.NY-LORD.fight-rock', sceneId: 'NY-LORD', kind: 'audio', trackId: 'A2', assetId: riff,
    start: fightStart, end: ref('INTRO.04', 'end'),
    sourceIn: 45, sourceOut: 146.3, loop: true, gain: .90, voiceDuck: .22, fadeIn: .25, fadeOut: .45 },
  { id: 'ny.music.NY-LORD.kurants-drop', sceneId: 'NY-LORD', kind: 'audio', trackId: 'A2', assetId: jingle,
    start: ref('INTRO.05', 'start'), end: { type: 'scene', offset: project.scenes.find(s => s.id === 'NY-LORD').duration },
    sourceIn: 1.6, sourceOut: 83.04, loop: true, gain: .85, voiceDuck: .24, fadeIn: .35, fadeOut: 1.0 }
);
for (let n = 1; n <= 3; n++) {
  music('NY-R' + n + '-HAND', riff, 45, 146.3);
  const sceneId = 'NY-R' + n + '-GAME';
  music('NY-R' + n + '-STORY', riff, [65, 84, 102][n - 1], 146.3);
  project.clips.push({ id: 'ny.think.' + n, sceneId, kind: 'audio', trackId: 'A5',
    assetId: project.stops[n - 1].game.thinkingAssetId, event: 'WAIT_NY-R' + n,
    start: { type: 'scene', offset: 0 },
    loop: true, gain: .65, voiceDuck: .22 });
}
for (const [ending, asset, from, to, gain, duck] of [
  ['GOOD', song, 173, 237, .9, .18],
  ['NEUTRAL', quiet, 90, 160, .9, .18],
  ['BAD', jingle, 0, 83.04, .85, .24],
]) {
  const id = 'NY-END-' + ending, target = project.scenes.find(s => s.id === id);
  target.duration += 6;
  const background = project.clips.find(c => c.sceneId === id && c.kind === 'frame');
  if (background?.duration) background.duration += 6;
  const endVideoClip = project.clips.find(c => c.id === 'ny.frame.end.' + ending.toLowerCase());
  if (endVideoClip?.end?.type === 'scene') endVideoClip.end.offset += 6;
  music(id, asset, from, to, gain, duck);
}
function impact(id, sceneId, assetId, start, event) {
  const length = Math.min(3, assets.get(assetId)?.duration || 3);
  project.clips.push({ id: 'ny.impact.' + id, sceneId, kind: 'sfx', trackId: 'A6', assetId,
    start, event, duration: length, sourceOut: length, gain: .58, voiceDuck: .65, fadeIn: .02, fadeOut: .35 });
}
const gate = trailerAudio('audio:trailer_pneumatic_gate_crush');
const warp = trailerAudio('audio:trailer_dissonant_warp_stinger');
const pulse = trailerAudio('audio:braam_triple_pulse_staccato');
const anvil = trailerAudio('audio:trailer_industrial_anvil_slam');
impact('recap', 'NY-INTRO', warp, ref('RECAP.03', 'start'));
// Only the spoken quotation is mixed in. The video's original audio is absent.
const quotePath = media + '/sfx/cow-run.wav';
const quote = addAsset({ id: 'audio:ny.cow-quote', kind: 'audio', path: quotePath, duration: 1.72,
  sha256: hash(fs.readFileSync(path.join(root, quotePath))) });
project.clips.push({ id: 'ny.cow.quote', sceneId: 'NY-INTRO', kind: 'sfx', trackId: 'A6',
  assetId: quote, start: cowStart, duration: 1.72, gain: 1, duckBaseTo: .22, fadeOut: .03 });
impact('lord', 'NY-LORD', anvil, ref('INTRO.05', 'start'));
for (const ending of ['GOOD', 'NEUTRAL', 'BAD'])
  impact('end.' + ending, 'NY-END-' + ending, ending === 'BAD' ? gate : pulse, { type: 'scene', offset: 0 });
project.assets = [...assets.values()];
const body = project.utterances.map(u => '[ГОЛОС ЛОРДА ' + u.id + ']\n' + u.text + '\n[КОНЕЦ РЕПЛИКИ]').join('\n\n');
const config = { ...project, utterances: project.utterances.map(({ text, ...u }) => u) };
const output = '# Хроники · Новый год 2027\n\n' + body + '\n\n\x60\x60\x60chronicles-config\n' + JSON.stringify(config, null, 2) + '\n\x60\x60\x60\n';
fs.writeFileSync(path.join(root, 'repo/src/chronicles/new-year-project.md'), output);
await import('./build_developer.mjs');
const manifest = { schemaVersion: 1, source: 'repo/src/chronicles/new-year-project.md', source_sha256: hash(output),
  voice_id: recipe.voice_id, model_id: recipe.model_id, utterances: project.utterances.map(u => ({
    id: u.id, text: u.text, text_sha256: u.textHash, status: u.audioAssetId ? 'ready' : 'missing',
    file: u.audioAssetId ? assets.get(u.audioAssetId)?.path : null, duration: u.duration
  })) };
fs.writeFileSync(path.join(root, media, 'voice-manifest.json'), JSON.stringify(manifest, null, 2) + '\n');
console.log(JSON.stringify({ utterances: project.utterances.length, missing: manifest.utterances.filter(u => !u.file).length,
  characters: [...new Map(manifest.utterances.filter(u => !u.file).map(u => [u.text_sha256, u.text])).values()].reduce((n,t) => n+t.length,0) }));
