#!/usr/bin/env node
// Questions table → New Year film. The film then tells the game everything it needs.
//
//   node tools/chronicles/apply_questions.mjs                 apply docs/guardians_edition/NEW_YEAR_QUESTIONS_TABLE.csv
//   node tools/chronicles/apply_questions.mjs --dry           only show what would change
//   node tools/chronicles/apply_questions.mjs my.csv --project copy.md
//
// Only the questions change. The story, the endings and the texts outside of the table stay as they are,
// so it is safe to run again over a project file generated anew. A bad table changes nothing.
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { decodeTable, readQuestions, sameKey } from './questions_table.mjs';
import { hasVoice, layoutScene, readingSeconds } from '../../repo/src/chronicles/voiceLayout.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const TABLE = path.join(root, 'docs/guardians_edition/NEW_YEAR_QUESTIONS_TABLE.csv');
const PROJECT = path.join(root, 'repo/src/chronicles/new-year-project.md');
const SHOWS = path.join(root, 'repo/src/chronicles/default-project.md');   // music, sounds and graphics of the three shows
const PICTURES = 'media/interactive/new_year_2027/graphics/';
const RECORDINGS = path.join(root, 'media/interactive/new_year_2027/generated-voice.json');   // exists where the voice is recorded

const CONFIG = /^```chronicles-config\s*\n([\s\S]*?)^```[ \t]*$/m;
const VOICE = /^\[ГОЛОС ЛОРДА ([^\]\r\n]+)\][ \t]*\n([\s\S]*?)^\[КОНЕЦ РЕПЛИКИ\][ \t]*$/gm;
const NAMES = { millionaire: 'Миллионер', pole_chudes: 'Поле чудес', chgk: 'Что? Где? Когда?' };
const nameOf = q => q.groups ? 'Лорд делит на группы' : NAMES[q.show];
const INTRO = ['ВХОД', 'КОНТЕКСТ', 'ВОПРОС', 'ВАРИАНТЫ'];
const SUFFIX = {
  correct: 'ВЕРНО', near_tie: 'РАЗДЕЛЕНИЕ', wrong: 'ОШИБКА', exhausted: 'ЛИМИТ', reveal: 'РАСКРЫТИЕ_ОТВЕТА',
  letter_correct: 'БУКВА.ВЕРНО', letter_misplaced: 'БУКВА.ДРУГОЕ_МЕСТО', letter_wrong: 'БУКВА.НЕВЕРНО',
  word_wrong: 'СЛОВО.НЕВЕРНО', repeat: 'ПОВТОР', empty: 'ВВОД.ПУСТО', invalid: 'ВВОД.НЕКОРРЕКТНО', too_long: 'ВВОД.ДЛИНА',
};
const hash = text => createHash('sha256').update(text).digest('hex');
const at = (utteranceId, edge = 'start') => ({ type: 'utterance', utteranceId, edge, offset: 0 });
const sceneStart = { type: 'scene', offset: 0 };
const isEnding = node => node.kind === 'scene' && node.sceneId.startsWith('NY-END-');

export function parseMarkdown(markdown) {
  const text = markdown.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n'), config = CONFIG.exec(text);
  if (!config) throw new Error('В файле проекта нет блока chronicles-config');
  const project = JSON.parse(config[1]);
  const speech = new Map([...(text.slice(0, config.index) + text.slice(config.index + config[0].length)).matchAll(VOICE)].map(m => [m[1], m[2].trim()]));
  for (const u of project.utterances) u.text = speech.get(u.id) ?? '';
  return { project, text };
}

/** Rewrites only the changed voice blocks and the config; every other character stays. */
export function writeMarkdown(original, text, project) {
  const wanted = new Map(project.utterances.map(u => [u.id, u.text]));
  const config = '```chronicles-config\n' + JSON.stringify({ ...project, utterances: project.utterances.map(({ text: _, ...u }) => u) }, null, 2) + '\n```';
  const block = (id, body) => `[ГОЛОС ЛОРДА ${id}]\n${body}\n[КОНЕЦ РЕПЛИКИ]`;
  const start = CONFIG.exec(text).index;
  const patch = part => part.replace(/^\[ГОЛОС ЛОРДА ([^\]\r\n]+)\][ \t]*\n([\s\S]*?)^\[КОНЕЦ РЕПЛИКИ\][ \t]*$\n{0,2}/gm, (whole, id, body) => {
    if (!wanted.has(id)) return '';
    const next = wanted.get(id);
    wanted.delete(id);
    return next === body.trim() ? whole : block(id, next) + /\n*$/.exec(whole)[0];
  });
  const before = patch(text.slice(0, start)), after = patch(text.slice(start).replace(CONFIG, () => config));
  const added = [...wanted].map(([id, body]) => block(id, body) + '\n\n').join('');
  const result = before + added + after;
  return (original.startsWith('\uFEFF') ? '\uFEFF' : '') + (original.includes('\r\n') ? result.replace(/\n/g, '\r\n') : result);
}

/** Changes `project` in place; returns what was done, question by question. */
export function applyQuestions(project, questions, { shows, recordings = [], reuseStops = true }) {
  const errors = [], report = [];
  const scenes = new Map(project.scenes.map(s => [s.id, s])), utterances = new Map(project.utterances.map(u => [u.id, u]));
  const voices = new Map(recordings.map(r => [r.textHash, r]));
  // A recording is known by the text it says, even if the line has another text by now.
  for (const u of project.utterances) if (u.audioAssetId) voices.set(u.audioTextHash ?? u.textHash, { words: u.words, asset: project.assets.find(a => a.id === u.audioAssetId) });
  const addClip = (sceneId, id, kind, trackId, data) => project.clips.push({ id, sceneId, kind, trackId, ...data });
  const addFrame = (sceneId, id, asset, data) => { const assetId = inProject(asset); if (assetId) addClip(sceneId, id, 'frame', 'V1', { assetId, ...data }); };
  const addAsset = asset => { if (asset && !project.assets.some(a => a.id === asset.id)) project.assets.push(asset); return asset?.id; };
  const inProject = id => project.assets.some(a => a.id === id) ? id : undefined;

  // ---- lines
  function dropLine(id) {
    utterances.delete(id);
    project.utterances = project.utterances.filter(u => u.id !== id);
    for (const s of project.scenes) s.utteranceIds = s.utteranceIds.filter(x => x !== id);
    project.clips = project.clips.filter(c => ![c.utteranceId, c.event, c.start.utteranceId, c.end?.utteranceId].includes(id));
  }
  function setLine(sceneId, id, text) {
    const known = utterances.get(id);
    if (known) {
      if (known.text === text) return false;
      known.text = text; known.textHash = hash(text);
      return true;
    }
    const u = { id, speakerId: 'lord', textHash: hash(text), text };
    utterances.set(id, u); project.utterances.push(u);
    // The lines before the answer go in their order, ahead of the reactions.
    const rankOf = x => { const n = INTRO.indexOf(x.slice(x.indexOf('.') + 1)); return n < 0 ? INTRO.length : n; };
    const order = scenes.get(sceneId).utteranceIds, later = order.findIndex(x => rankOf(x) > rankOf(id));
    order.splice(later < 0 ? order.length : later, 0, id);
    addClip(sceneId, 'ny.voice.' + id, 'voice', 'A1', { utteranceId: id, start: at(id) });
    addClip(sceneId, 'ny.subtitle.' + id, 'subtitle', 'T1', { utteranceId: id, start: at(id), end: at(id, 'end') });
    return true;
  }

  // ---- the look and the sound of a show, borrowed from the main film
  function showOf(show) {
    const stop = shows.stops.find(s => s.game.show === show), { game } = stop;
    const asset = id => shows.assets.find(a => a.id === id);
    const cues = event => shows.clips.filter(c => c.sceneId === stop.gameSceneId && c.kind === 'sfx' && c.event === event && asset(c.assetId));
    return {
      bed: asset(game.thinkingAssetId), graphics: game.graphics ?? {}, asset,
      question: cues(game.introIds.find(id => id.endsWith('.ВОПРОС'))), wait: cues('WAIT_' + game.id),
      reaction: event => cues((game.reactions[event] ?? (event === 'exhausted' || event.startsWith('wrong') ? game.reactions.wrong ?? game.reactions['wrong.A'] : []))?.[0]),
    };
  }
  function addCues(stop, cues, event, start) {
    const { asset } = showOf(stop.game.show);
    cues.forEach((cue, i) => {
      const { end: _, ...sound } = cue;
      addAsset(asset(cue.assetId));
      project.clips.push({ ...sound, id: `ny.sfx.${event}.${i}`, sceneId: stop.gameSceneId, event, start });
    });
  }

  // ---- one question
  /** «Лорд делит на группы»: no right answer, so the film takes any choice and gives no point. */
  const GROUPS = { groups: true, revealAll: true };
  function newStop(id, item) {
    const number = id.slice(4), show = showOf(item.show), scene = (suffix, title, kind) => {
      const s = { id: `${id}-${suffix}`, title: `${title} ${number}`, kind, utteranceIds: [], duration: kind === 'handoff' ? 2 : 0 };
      project.scenes.push(s); scenes.set(s.id, s);
      return s.id;
    };
    const stop = { id, label: 'Рубрика ' + number, theme: item.show, handoffSceneId: scene('HAND', 'Передача слова', 'handoff'), gameSceneId: scene('GAME', 'Рубрика', 'game'), game: {
      id, kind: item.kind, show: item.show, question: item.question, ...item.groups && GROUPS, introIds: [], maxWrong: 1, reactions: {},
      thinkingAssetId: addAsset(show.bed), graphics: show.graphics } };
    for (const graphic of Object.values(show.graphics)) addAsset(show.asset(graphic));
    addFrame(stop.handoffSceneId, `ny.frame.${id}.hand`, 'image:ny.throne', { start: sceneStart, duration: 3 });
    addRiff(stop.handoffSceneId, { type: 'scene', offset: 2 });
    return stop;
  }
  /** The heavy riff that runs under the story. */
  function addRiff(sceneId, end, gain = .85) {
    const assetId = inProject('audio:trailer-death-star-riff');
    if (assetId) addClip(sceneId, 'ny.music.' + sceneId, 'audio', 'A2', { assetId, start: sceneStart, end, sourceIn: 65, sourceOut: 146.3, loop: true, gain, voiceDuck: .2, fadeIn: .4, fadeOut: .8 });
  }
  function dressStop(stop) {
    const { game, gameSceneId: scene, id } = stop, show = showOf(game.show), [first] = game.introIds, last = game.introIds.at(-1);
    const prefix = 'R' + id.slice(4) + '.', question = prefix + 'ВОПРОС';
    // One second longer than the speech; layoutScene moves the end behind the last line.
    addFrame(scene, `ny.frame.${id}.game`, 'image:ny.kurants_gemini', { start: sceneStart, duration: 1 });
    if (game.introIds.includes(prefix + 'КОНТЕКСТ')) addFrame(scene, `ny.frame.${id}.context`, 'image:ny.book', { start: at(prefix + 'КОНТЕКСТ'), end: at(prefix + 'КОНТЕКСТ', 'end') });
    // The riff leads in; the theme of the show takes over after the first line.
    const lead = first !== question;
    if (lead) addRiff(scene, at(first, 'end'));
    addClip(scene, `ny.show.${id}`, 'audio', 'A2', { assetId: game.thinkingAssetId, start: lead ? at(first, 'end') : at(question), end: at(last, 'end'), loop: true, gain: .65, voiceDuck: .25, fadeIn: .25, fadeOut: .25 });
    addClip(scene, `ny.think.${id}`, 'audio', 'A5', { assetId: game.thinkingAssetId, event: 'WAIT_' + id, start: sceneStart, loop: true, gain: .65, voiceDuck: .22 });
    addCues(stop, show.question, question, at(question));
    addCues(stop, show.wait, 'WAIT_' + id, at(last, 'end'));
  }
  function setPicture(stop, file, row) {
    const id = 'context.' + stop.id, relative = file.includes('/') ? file : PICTURES + file;
    if (!relative.startsWith('media/interactive/') || !fs.existsSync(path.join(root, relative)))
      return void errors.push(`Строка ${row}: нет картинки «${file}». Файл должен лежать в папке ${PICTURES}`);
    const known = project.assets.find(a => a.path === relative);
    const assetId = known?.id ?? addAsset({ id: 'image:' + relative, kind: 'image', path: relative, label: path.basename(relative) });
    const clip = project.clips.find(c => c.id === id);
    if (clip?.assetId === assetId) return false;
    stop.game.contextAssetId = assetId;
    if (clip) clip.assetId = assetId;
    else addClip(stop.gameSceneId, id, 'image', 'V2', { assetId, start: at('R' + stop.id.slice(4) + '.ВОПРОС'), layout: 'screenshot', transform: { x: .5, y: .44, width: .68 } });
    return true;
  }
  const choices = options => options.map(o => o.text).join(' / ');
  const answerText = item => item.groups ? choices(item.options) : item.kind === 'choice' ? item.options.find(o => o.correct).text : item.answer;
  /** The crew always learns whether it was right, even if the author wrote no line for it. */
  function withDefaults(item) {
    if (item.groups) {
      const silent = item.options.filter(o => !item.reactions['group.' + o.id]);
      return { lines: { ...item.reactions, ...Object.fromEntries(silent.map(o => ['group.' + o.id, [`Эта группа выбрала: ${o.text.replace(/[.!?…]+$/, '')}.`]])) },
        added: silent.map(o => 'group.' + o.id) };
    }
    const text = answerText(item).replace(/[.!?…]+$/, ''), right = item.kind === 'word' ? text[0] + text.slice(1).toLocaleLowerCase('ru') : text;
    const lines = { ...item.reactions }, added = [];
    const need = (event, text) => { lines[event] = [text]; added.push(event); };
    if (!lines.correct) need('correct', `Верно. ${right}.`);
    if (item.kind === 'choice' && !lines.exhausted && item.options.some(o => !o.correct && !lines['wrong.' + o.id])) need('exhausted', `Неверно. Правильный ответ: ${right}.`);
    if (item.kind === 'word' && !lines.exhausted) need('exhausted', `Попытки закончились. Правильное слово: ${right.toLocaleLowerCase('ru')}.`);
    if (item.kind === 'free' && !lines.wrong && !lines.reveal) need('reveal', `Правильный ответ: ${right}.`);
    return { lines, added };
  }
  function setReactions(stop, lines) {
    const { game, gameSceneId } = stop, prefix = 'R' + stop.id.slice(4) + '.', next = {}, changed = [];
    const old = new Set(Object.values(game.reactions).flat());
    for (const event of new Set([...Object.keys(game.reactions), ...Object.keys(lines)])) {
      const texts = lines[event] ?? [], known = game.reactions[event] ?? [];
      const base = prefix + (event.startsWith('wrong.') ? 'ОШИБКА.' + event.slice(6) : event.startsWith('group.') ? 'ГРУППА.' + event.slice(6) : SUFFIX[event]);
      next[event] = texts.map((text, i) => {
        let id = known[i];
        if (!id) for (let n = i + 1; !id || utterances.has(id); n++) id = texts.length === 1 && n === 1 ? base : `${base}.${n}`;
        if (setLine(gameSceneId, id, text)) changed.push(id);
        if (!known[i]) addCues(stop, showOf(game.show).reaction(event), id, at(id));
        return id;
      });
    }
    const kept = new Set(Object.values(next).flat());
    for (const id of old) if (!kept.has(id)) { dropLine(id); changed.push(id); }
    if (!isDeepStrictEqual(next, game.reactions)) game.reactions = next;
    return changed.length > 0;
  }

  function fillStop(stop, item, fresh) {
    const { game } = stop, prefix = 'R' + stop.id.slice(4) + '.', changes = [];
    const intro = (name, text) => {
      const known = game.introIds.find(id => id.endsWith('.' + name)), id = known ?? prefix + name;
      if (!setLine(stop.gameSceneId, id, text)) return false;
      if (!known) game.introIds = scenes.get(stop.gameSceneId).utteranceIds.filter(x => x === id || game.introIds.includes(x));
      return true;
    };
    if (item.intro && intro('ВХОД', item.intro)) changes.push('подводка');
    if (item.context && intro('КОНТЕКСТ', item.context)) changes.push('контекст');
    const asked = intro('ВОПРОС', item.question);
    if (game.question !== item.question || asked) { game.question = item.question; changes.push('вопрос'); }
    if (item.kind === 'choice' && !isDeepStrictEqual(game.options, item.options)) {
      const sameTexts = !fresh && isDeepStrictEqual(game.options?.map(o => o.text), item.options.map(o => o.text));
      game.options = item.options;
      if (!sameTexts) {
        const read = (names, change = text => text) => item.options.map((o, i) => `${names[i]}: ${change(o.text.replace(/[.;]$/, ''))}.`).join(' ');
        const names = ['Эй', 'Би', 'Си', 'Ди'], recorded = read(names, text => text[0].toLowerCase() + text.slice(1));
        const known = voices.has(hash(recorded));
        intro('ВАРИАНТЫ', known ? recorded : read(names));
        const line = utterances.get(game.introIds.find(id => id.endsWith('.ВАРИАНТЫ')));
        if (known) delete line.subtitleText;
        else line.subtitleText = read('ABCD');   // letters on the screen, their names for the voice
      }
      changes.push('варианты');
    }
    const rules = { answer: item.answer, ...item.kind === 'word' && { maxWrong: item.maxWrong }, ...item.kind === 'free' && (item.acceptedAnswers.length || game.acceptedAnswers) && { acceptedAnswers: item.acceptedAnswers } };
    for (const [key, value] of Object.entries(rules)) if (!isDeepStrictEqual(game[key], value)) { game[key] = value; changes.push(key === 'maxWrong' ? 'число ошибок' : 'ответ'); }
    let added = [];
    if (fresh || item.groups || Object.keys(item.reactions).length) {
      const full = withDefaults(item);
      added = full.added;
      if (setReactions(stop, full.lines)) changes.push('реакции');
    }
    if (item.story) {
      const id = prefix + 'ИСТОРИЯ';
      if (!stop.roomSceneId) {
        const room = stop.id + '-STORY';
        stop.roomSceneId = room;
        project.scenes.push({ id: room, title: 'Продолжение ' + stop.id.slice(4), kind: 'room', utteranceIds: [], duration: 0 });
        scenes.set(room, project.scenes.at(-1));
        addFrame(room, `ny.frame.${room}`, 'image:ny.throne', { start: sceneStart, duration: 1 });
        addRiff(room, at(id, 'end'));
      }
      if (setLine(stop.roomSceneId, id, item.story)) changes.push('история');
    }
    if (item.picture && setPicture(stop, item.picture, item.row)) changes.push('картинка');
    if (fresh) dressStop(stop);
    return { changes: [...new Set(changes)], added };
  }

  // ---- which question of the film is which row: by the text first, then by the number with the same answer
  const free = new Map(project.stops.map(s => [s.id, s])), claimed = new Map();
  const oldAnswer = ({ game }) => game.groups ? choices(game.options) : game.kind === 'choice' ? game.options.find(o => o.correct)?.text : game.answer;
  const sameShow = ({ game }, item) => game.show === item.show && Boolean(game.groups) === Boolean(item.groups);
  const claim = (item, stop) => { if (stop) { claimed.set(item, stop); free.delete(stop.id); } };
  if (reuseStops) for (const item of questions) claim(item, [...free.values()].find(s => sameShow(s, item) && sameKey(s.game.question) === sameKey(item.question)));
  for (const item of questions) if (reuseStops && !claimed.has(item)) {
    const stop = free.get(item.id);
    if (stop && sameShow(stop, item) && sameKey(oldAnswer(stop)) === sameKey(answerText(item))) claim(item, stop);
  }

  // ---- the place of the questions in the film
  const isRoom = node => project.stops.some(s => node.kind === 'stop' ? s.id === node.stopId : s.roomSceneId === node.sceneId);
  const firstQuestion = project.sequence.findIndex(isRoom), firstEnding = project.sequence.findIndex(isEnding);
  const place = firstQuestion >= 0 ? firstQuestion : firstEnding >= 0 ? firstEnding : project.sequence.length;
  const others = project.sequence.filter(node => !isRoom(node));

  for (const stop of free.values()) {
    const own = [stop.handoffSceneId, stop.gameSceneId, stop.roomSceneId].filter(Boolean);
    for (const id of own.flatMap(id => scenes.get(id)?.utteranceIds ?? [])) dropLine(id);
    project.scenes = project.scenes.filter(s => !own.includes(s.id));
    project.clips = project.clips.filter(c => !own.includes(c.sceneId));
    own.forEach(id => scenes.delete(id));
    report.push({ id: stop.id, show: stop.game.show, groups: stop.game.groups, state: 'removed' });
  }
  const used = new Set([...claimed.values()].map(s => s.id));
  const stops = questions.map((item, index) => {
    let stop = claimed.get(item);
    const fresh = !stop;
    if (fresh) {
      let id = item.id;
      for (let n = 1; !id || used.has(id); n++) id = 'NY-R' + n;
      used.add(id);
      stop = newStop(id, item);
    }
    const { changes, added } = fillStop(stop, item, fresh);
    if (item.topic && stop.topic !== item.topic) {
      stop.topic = item.topic;
      changes.push('тема');
    }
    const number = String(index + 1);
    if (/^Рубрика \d+$/.test(stop.label)) stop.label = 'Рубрика ' + number;
    for (const id of [stop.handoffSceneId, stop.gameSceneId, stop.roomSceneId]) {
      const scene = scenes.get(id);
      if (scene) scene.title = scene.title.replace(/^(Передача слова|Рубрика|Продолжение) \d+$/, '$1 ' + number);
    }
    report.push({ id: stop.id, number, show: item.show, groups: item.groups, question: item.question, state: fresh ? 'new' : changes.length ? 'changed' : 'same', changes, added });
    return stop;
  });
  project.stops = stops;
  project.sequence = [...others.slice(0, place), ...stops.flatMap(s => [{ kind: 'stop', stopId: s.id }, ...s.roomSceneId ? [{ kind: 'scene', sceneId: s.roomSceneId }] : []]), ...others.slice(place)];

  // ---- the voice: a recording of exactly this text, or silence for the time of reading
  for (const sceneId of stops.flatMap(s => [s.gameSceneId, s.roomSceneId]).filter(Boolean)) {
    let touched = false;
    for (const id of scenes.get(sceneId).utteranceIds) {
      const u = utterances.get(id), clip = project.clips.find(c => c.sceneId === sceneId && c.kind === 'voice' && c.utteranceId === id);
      const voice = hasVoice(project, u) ? null : voices.get(u.textHash);
      if (voice) {
        Object.assign(u, { audioAssetId: addAsset(voice.asset), audioTextHash: u.textHash, words: voice.words });
        if (clip) clip.assetId = u.audioAssetId;
      }
      const recorded = hasVoice(project, { ...u, duration: 1 });   // its own duration may still be that of the reading
      const duration = recorded ? project.assets.find(a => a.id === u.audioAssetId).duration ?? u.duration : readingSeconds(u.text);
      if (u.duration !== duration || clip?.duration !== duration) { u.duration = duration; touched = true; }
    }
    if (touched) layoutScene(project, sceneId);
  }
  return { errors, report };
}

/** Lines of the whole film that still have no recording of their present text. */
export const silentLines = project => project.utterances.filter(u => !hasVoice(project, u)).map(({ id, text }) => ({ id, text }));

function readRecordings() {
  if (!fs.existsSync(RECORDINGS)) return [];
  return Object.values(JSON.parse(fs.readFileSync(RECORDINGS, 'utf8')).clips)
    .filter(r => r.text_sha256 && r.words?.length && fs.existsSync(path.join(root, r.file)))
    .map(r => ({ textHash: r.text_sha256, words: r.words, asset: { id: 'audio:ny.' + r.text_sha256.slice(0, 24), kind: 'audio', path: r.file, duration: r.duration, sha256: r.audio_sha256 } }));
}

/** Everything but the files: markdown and table in, new markdown and a report out. */
export function convert(markdown, table, { shows = parseMarkdown(fs.readFileSync(SHOWS, 'utf8')).project, recordings = readRecordings(), reuseStops = true } = {}) {
  const { questions, errors } = readQuestions(table);
  if (errors.length) return { errors, report: [] };
  const { project, text } = parseMarkdown(markdown), before = structuredClone(project);
  const result = applyQuestions(project, questions, { shows, recordings, reuseStops });
  if (result.errors.length) return { errors: result.errors, report: [] };
  const changed = !isDeepStrictEqual(project, before);
  return { errors: [], report: result.report, silent: silentLines(project), changed, project, markdown: changed ? writeMarkdown(markdown, text, project) : markdown };
}

const shown = file => { const near = path.relative(process.cwd(), file); return near.startsWith('..') ? file : near; };

function main(argv) {
  const option = name => { const i = argv.indexOf(name); return i < 0 ? undefined : path.resolve(argv.splice(i, 2)[1]); };
  const projectFile = option('--project') ?? PROJECT, voiceFile = option('--voice');
  const dry = argv.includes('--dry'), table = path.resolve(argv.find(a => !a.startsWith('--')) ?? TABLE);
  const list = voiceFile ?? table.replace(/\.csv$/i, '') + '_VOICE_TODO.csv';
  for (const file of [table, projectFile]) if (!fs.existsSync(file)) {
    console.error(`Файл не найден: ${shown(file)}`);
    process.exitCode = 1;
    return;
  }
  const markdown = fs.readFileSync(projectFile, 'utf8');
  const { errors, report, silent, changed, markdown: next } = convert(markdown, decodeTable(fs.readFileSync(table)));
  if (errors.length) {
    console.error(`Таблица не принята, ничего не изменено. Ошибок: ${errors.length}\n\n${errors.join('\n')}`);
    process.exitCode = 1;
    return;
  }
  const state = { new: 'новый', changed: 'изменён', same: 'без изменений', removed: 'убран из игры' };
  const event = { correct: 'верный ответ', exhausted: 'неверный ответ', reveal: 'раскрытие ответа' };
  const eventName = e => event[e] ?? 'группа ' + e.slice(6);
  for (const q of report.filter(q => q.state !== 'removed')) {
    console.log(`${q.number}. ${nameOf(q)} · ${state[q.state]}${q.state === 'changed' ? ': ' + q.changes.join(', ') : ''} · ${q.question.slice(0, 70)}${q.question.length > 70 ? '…' : ''} [${q.id}]`);
    if (q.added.length) console.log(`   в таблице нет реплик, добавлены простые: ${q.added.map(eventName).join(', ')}`);
  }
  for (const q of report.filter(q => q.state === 'removed')) console.log(`—  ${nameOf(q)} · убран из игры [${q.id}]`);
  console.log(`\nВопросов: ${report.filter(q => q.state !== 'removed').length}. Реплик без озвучки: ${silent.length}` + (silent.length ? ', они пойдут субтитрами' : ''));
  if (dry) { console.log(changed ? 'Это проверка, файл не изменён.' : 'Менять нечего.'); return; }
  if (changed) fs.writeFileSync(projectFile, next);
  console.log(changed ? 'Обновлён ' + shown(projectFile) : 'Проект уже совпадает с таблицей.');
  if (silent.length) {
    const cell = text => `"${text.replace(/"/g, '""')}"`;
    fs.writeFileSync(list, '\uFEFFИдентификатор,Текст\n' + silent.map(l => `${cell(l.id)},${cell(l.text)}\n`).join(''));
    console.log('Список для озвучки: ' + shown(list));
  } else fs.rmSync(list, { force: true });
}
if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) main(process.argv.slice(2));
