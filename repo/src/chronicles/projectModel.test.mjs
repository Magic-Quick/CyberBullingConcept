import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { dirname, extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';

// These modules are browser independent. Resolve their local TypeScript imports
// recursively rather than requiring a browser, bundler, network or new packages.
const modules = new Map();
async function moduleUrl(filename) {
  const path = resolve(filename);
  if (modules.has(path)) return modules.get(path);
  const pending = (async () => {
    const source = await readFile(path, 'utf8');
    let { outputText } = ts.transpileModule(source, { compilerOptions: {
      target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext,
    } });
    const imports = [...outputText.matchAll(/\bfrom\s*(['"])(\.[^'"]+)\1/g)];
    for (const match of imports) {
      let dependency = resolve(dirname(path), match[2]);
      if (!extname(dependency)) dependency += '.ts';
      const url = await moduleUrl(dependency);
      outputText = outputText.replace(match[0], `from ${JSON.stringify(url)}`);
    }
    outputText += `\n//# sourceURL=${path.replaceAll('\\', '/')}\n`;
    return `data:text/javascript;base64,${Buffer.from(outputText).toString('base64')}`;
  })();
  modules.set(path, pending);
  return pending;
}
const here = dirname(fileURLToPath(import.meta.url));
const markdownModule = await import(await moduleUrl(resolve(here, 'markdown.ts')));
const timelineModule = await import(await moduleUrl(resolve(here, 'timeline.ts')));
const gamesModule = await import(await moduleUrl(resolve(here, 'gameRound.ts')));
const { viewerTimeline, stopTimelineDuration, stopTimelineTime, ROOM_COLORS, NEUTRAL_COLOR } = await import(await moduleUrl(resolve(here, 'viewerTimeline.ts')));
const { parseProject, serializeProject } = markdownModule;
const { utteranceRanges, resolveTime, clipRange, sceneDuration, activeClips, spokenCaption, validateProject } = timelineModule;
const { GameRound, reactionCandidates, normalizeAnswer } = gamesModule;
const { gamePresentation } = await import(await moduleUrl(resolve(here, 'gamePresentation.ts')));

const clone = value => JSON.parse(JSON.stringify(value));
function fixture() {
  return {
    schemaVersion: 1, id: 'chronicles-test', title: 'Хроники: тест',
    tracks: [
      { id: 'V1', label: 'Кадр', kind: 'frame', order: 1 },
      { id: 'V2', label: 'Скриншот', kind: 'image', order: 2 },
      { id: 'A1', label: 'Голос', kind: 'voice', order: 3 },
    ],
    assets: [
      { id: 'image', kind: 'image', key: 'portrait' },
      { id: 'audio-1', kind: 'audio', path: 'media/voice-1.mp3', duration: 10 },
      { id: 'audio-2', kind: 'audio', path: 'media/voice-2.mp3', duration: 1 },
    ],
    utterances: [
      { id: 'u1', text: 'Первое слово. Финал.', audioAssetId: 'audio-1', duration: 10, words: [
        { text: 'Первое', start: 0, end: 1 }, { text: 'слово.', start: 2, end: 3 }, { text: 'Финал.', start: 8, end: 9 },
      ] },
      { id: 'u2', text: 'Точная цитата: «не менять».', audioAssetId: 'audio-2', duration: 1,
        words: [{ text: 'Точная', start: .1, end: .8 }] },
    ],
    scenes: [{ id: 'ROOM-I', title: 'Общий поток', kind: 'room', utteranceIds: ['u1', 'u2'], duration: 15 }],
    clips: [
      { id: 'voice-1', sceneId: 'ROOM-I', trackId: 'A1', kind: 'voice', utteranceId: 'u1', assetId: 'audio-1', start: { type: 'scene', offset: 2 }, duration: 10 },
      { id: 'voice-2', sceneId: 'ROOM-I', trackId: 'A1', kind: 'voice', utteranceId: 'u2', assetId: 'audio-2', start: { type: 'scene', offset: 14 }, duration: 1 },
      { id: 'portrait', sceneId: 'ROOM-I', trackId: 'V1', kind: 'frame', assetId: 'image', start: { type: 'scene', offset: 0 }, duration: 15 },
      { id: 'slack', sceneId: 'ROOM-I', trackId: 'V2', kind: 'image', assetId: 'image', start: { type: 'word', utteranceId: 'u1', wordIndex: 1, edge: 'start', offset: 0 }, end: { type: 'word', utteranceId: 'u1', wordIndex: 2, edge: 'end', offset: 0 } },
    ], stops: [], sequence: [{ kind: 'scene', sceneId: 'ROOM-I' }],
  };
}

function configOf(project) {
  return { ...project, utterances: project.utterances.map(({ text: _text, ...metadata }) => metadata) };
}
function sourceDocument(project = fixture()) {
  return '# Авторский проект\n\n<!-- Сохранить заметку дословно: $& и кавычки -->\n\n'
    + project.utterances.map(u => `[ГОЛОС ЛОРДА ${u.id}]\n${u.text}\n[КОНЕЦ РЕПЛИКИ]\n`).join('\n')
    + '\nНеозвучиваемая заметка: **сохранить форматирование**.\n\n```chronicles-config\n'
    + JSON.stringify(configOf(project), null, 2) + '\n```\n\nХвост документа.\n';
}
const CONFIG = /^```chronicles-config\s*\n([\s\S]*?)^```[ \t]*$/gm;
function documentConfig(markdown) { return JSON.parse([...markdown.matchAll(CONFIG)][0][1]); }
function withoutConfig(markdown) { return markdown.replace(CONFIG, '<CONFIG>'); }

test('Markdown and config form one model without duplicating spoken text', () => {
  const source = sourceDocument();
  const { project } = parseProject(source);
  assert.equal(project.utterances[1].text, 'Точная цитата: «не менять».');
  const output = serializeProject(project, source);
  assert.equal(withoutConfig(output), withoutConfig(source));
  assert.deepEqual(parseProject(output).project, project);
  assert.ok(documentConfig(output).utterances.every(u => !Object.hasOwn(u, 'text')));
  assert.equal(output.split('Точная цитата: «не менять».').length - 1, 1);
});

test('a save without edits preserves the complete author file after LF normalization', () => {
  const source = sourceDocument();
  assert.equal(serializeProject(parseProject(source).project, source), source);
});

test('editing one voice body preserves other speech, notes and literal replacement characters', () => {
  const source = sourceDocument(), project = parseProject(source).project;
  project.utterances[0].text = 'Новая строка с $& и «цитатой».\nПродолжение.';
  const output = serializeProject(project, source);
  assert.equal(parseProject(output).project.utterances[0].text, project.utterances[0].text);
  assert.ok(output.includes('<!-- Сохранить заметку дословно: $& и кавычки -->'));
  assert.ok(output.includes('[ГОЛОС ЛОРДА u2]\nТочная цитата: «не менять».\n[КОНЕЦ РЕПЛИКИ]'));
  assert.ok(output.endsWith('Хвост документа.\n'));
});

test('config remains data even when captions contain JavaScript or voice-like markers', () => {
  const project = fixture();
  project.clips[2].text = '[ГОЛОС ЛОРДА FAKE]\nnever speak this\n[КОНЕЦ РЕПЛИКИ]\nglobalThis.__chroniclesProbe = true';
  globalThis.__chroniclesProbe = false;
  const source = sourceDocument(project), parsed = parseProject(source).project;
  assert.equal(parsed.utterances.length, 2);
  assert.equal(parsed.clips[2].text, project.clips[2].text);
  assert.equal(globalThis.__chroniclesProbe, false);
  assert.equal(documentConfig(serializeProject(parsed, source)).clips[2].text, project.clips[2].text);
  delete globalThis.__chroniclesProbe;
});

test('duplicate or missing authored voice IDs are rejected', () => {
  const source = sourceDocument();
  assert.throws(() => parseProject(source + '\n[ГОЛОС ЛОРДА u1]\nДубль.\n[КОНЕЦ РЕПЛИКИ]\n'), /Повтор ID/);
  assert.throws(() => parseProject(source.replace('[ГОЛОС ЛОРДА u1]', '[ГОЛОС ЛОРДА other]')), /Не найден|не включена/);
  assert.throws(() => parseProject(source + '\n[ГОЛОС ЛОРДА unused]\nЛишняя речь.\n[КОНЕЦ РЕПЛИКИ]\n'), /не включена/);
});

test('duplicate utterance metadata is an error, not two copies of the same voice', () => {
  const project = fixture();
  project.utterances.push(clone(project.utterances[0]));
  assert.ok(validateProject(project).some(d => d.severity === 'error' && d.code === 'duplicate_id'));
});

test('a changed format and malformed config do not silently import', () => {
  const source = sourceDocument();
  for (const invalid of [source.replace('"schemaVersion": 1', '"schemaVersion": 99'),
    source.replace('"tracks": [', '"tracks": null, "discarded": ['),
    source.replace('"schemaVersion": 1', '"schemaVersion": NOT_JSON'),
    source.replace('```chronicles-config', '```json'),
    source + '\n```chronicles-config\n{}\n```\n']) {
    assert.throws(() => parseProject(invalid));
  }
});

test('the voice list cannot be implicitly added to or removed by serialization', () => {
  const source = sourceDocument();
  const removed = parseProject(source).project;
  removed.utterances.pop();
  assert.throws(() => serializeProject(removed, source), /Удаление речевого блока/);
  const added = parseProject(source).project;
  added.utterances.push({ id: 'new', text: 'Новая речь.' });
  assert.throws(() => serializeProject(added, source), /Новый речевой блок/);
});

test('scene, utterance and word references resolve against the same actual voice positions', () => {
  const project = fixture();
  assert.deepEqual(utteranceRanges(project, 'ROOM-I'), [{ id: 'u1', start: 2, end: 12 }, { id: 'u2', start: 14, end: 15 }]);
  assert.equal(resolveTime(project, 'ROOM-I', { type: 'scene', offset: 3 }), 3);
  assert.equal(resolveTime(project, 'ROOM-I', { type: 'utterance', utteranceId: 'u1', edge: 'end', offset: .25 }), 12.25);
  assert.equal(resolveTime(project, 'ROOM-I', { type: 'word', utteranceId: 'u1', wordIndex: 1, edge: 'start', offset: .5 }), 4.5);
  assert.deepEqual(clipRange(project, project.clips[3]), { start: 4, end: 11 });
});

test('unknown word anchors remain unresolved instead of acquiring approximate seconds', () => {
  const project = fixture();
  for (const ref of [
    { type: 'word', utteranceId: 'u1', wordIndex: 100, offset: 0 },
    { type: 'word', utteranceId: 'missing', wordIndex: 0, offset: 0 },
    { type: 'utterance', utteranceId: 'missing', offset: 0 },
    { type: 'scene', offset: NaN },
  ]) assert.equal(resolveTime(project, 'ROOM-I', ref), null);
  project.utterances[0].words = [];
  assert.equal(resolveTime(project, 'ROOM-I', { type: 'word', utteranceId: 'u1', wordIndex: 0, offset: 0 }), null);
});

test('source trimming gives clips and utterance anchors the same shortened interval', () => {
  const project = fixture();
  Object.assign(project.clips[0], { sourceIn: 2, sourceOut: 6 });
  delete project.clips[0].duration;
  assert.deepEqual(utteranceRanges(project, 'ROOM-I')[0], { id: 'u1', start: 2, end: 6 });
  assert.deepEqual(clipRange(project, project.clips[0]), { start: 2, end: 6 });
});

test('scene duration includes an enabled overlay whose end is anchored relative to speech', () => {
  const project = fixture();
  project.clips.push({ id: 'extended', kind: 'image', sceneId: 'ROOM-I', trackId: 'V2', assetId: 'image',
    start: { type: 'utterance', utteranceId: 'u1', edge: 'end', offset: 0 }, duration: 8 });
  assert.equal(sceneDuration(project, 'ROOM-I'), 20);
});

test('disabled clips do not extend the duration of a scene', () => {
  const project = fixture();
  project.clips.push({ id: 'disabled', kind: 'image', sceneId: 'ROOM-I', trackId: 'V2', assetId: 'image',
    start: { type: 'scene', offset: 30 }, duration: 20, enabled: false });
  assert.equal(sceneDuration(project, 'ROOM-I'), 15);
});

test('source trims also shorten audio clips when the old duration metadata remains', () => {
  const project = fixture();
  Object.assign(project.clips[0], { sourceIn: 2, sourceOut: 6 });
  assert.deepEqual(utteranceRanges(project, 'ROOM-I')[0], { id: 'u1', start: 2, end: 6 });
  assert.deepEqual(clipRange(project, project.clips[0]), { start: 2, end: 6 });
});

test('a looping bed retains its authored timeline length instead of its short source length', () => {
  const project = fixture();
  project.assets.push({ id: 'loop', kind: 'audio', duration: 2 });
  const clip = { id: 'bed', kind: 'audio', sceneId: 'ROOM-I', trackId: 'A1', assetId: 'loop',
    start: { type: 'utterance', utteranceId: 'u1', edge: 'end', offset: 0 },
    sourceIn: .5, sourceOut: 1.5, duration: 30, loop: true };
  project.clips.push(clip);
  assert.deepEqual(clipRange(project, clip), { start: 12, end: 42 });
  assert.equal(sceneDuration(project, 'ROOM-I'), 42);
});

test('disabled voice clips do not reappear as fallback speech intervals', () => {
  const project = fixture();
  project.scenes[0].duration = 0;
  project.scenes[0].utteranceIds = ['u1'];
  project.clips = [{ ...project.clips[0], start: { type: 'scene', offset: 30 }, enabled: false }];
  assert.deepEqual(utteranceRanges(project, 'ROOM-I'), [{ id: 'u1', start: 0, end: 0 }]);
  assert.equal(sceneDuration(project, 'ROOM-I'), 0);
});

test('there is no first, previous or last voice in a clean entrance or subtitle gap', () => {
  const project = fixture();
  for (const time of [0, 1.999, 12, 12.5, 13.999, 15, 50]) {
    assert.equal(activeClips(project, 'ROOM-I', time).filter(c => c.kind === 'voice').length, 0, `time ${time}`);
  }
  assert.deepEqual(activeClips(project, 'ROOM-I', 14).filter(c => c.kind === 'voice').map(c => c.id), ['voice-2']);
});

test('captions hold a stable phrase through word gaps and clear outside the utterance', () => {
  const utterance = fixture().utterances[0];
  assert.equal(spokenCaption(utterance, .5), 'Первое слово.');
  for (const time of [1,1.5,3,7]) assert.equal(spokenCaption(utterance,time),'Первое слово.',`time ${time}`);
  for (const time of [8,9,9.9]) assert.equal(spokenCaption(utterance,time),'Финал.',`time ${time}`);
  for (const time of [-1,10,100]) assert.equal(spokenCaption(utterance,time),'',`time ${time}`);
  assert.equal(spokenCaption({ ...utterance, subtitleText: 'Явная экранная версия.' }, .5), 'Явная экранная версия.');
});

test('hidden visual tracks and muted audio tracks are independently inactive', () => {
  const project = fixture();
  project.tracks.find(t => t.id === 'V2').hidden = true;
  project.tracks.find(t => t.id === 'A1').muted = true;
  assert.deepEqual(activeClips(project, 'ROOM-I', 5).map(c => c.id), ['portrait']);
});

test('game events select a branch while the same event label does not hide normal room footage', () => {
  const project = fixture();
  project.clips[2].event = 'correct';
  assert.ok(activeClips(project, 'ROOM-I', 5, 'wrong').some(c => c.id === 'portrait'));
  project.scenes[0].kind = 'game';
  assert.ok(!activeClips(project, 'ROOM-I', 5, 'wrong').some(c => c.id === 'portrait'));
  assert.ok(activeClips(project, 'ROOM-I', 5, 'correct').some(c => c.id === 'portrait'));
});

test('room SFX retain their time interval even when their source cue carries an event label', () => {
  const project = fixture();
  project.clips.push({ id: 'room-sfx', sceneId: 'ROOM-I', trackId: 'A1', kind: 'sfx', assetId: 'audio-2',
    event: 'ROOM-I.CUE', start: { type: 'scene', offset: 4 }, duration: 1 });
  assert.ok(activeClips(project, 'ROOM-I', 4.5).some(c => c.id === 'room-sfx'));
  project.scenes[0].kind = 'game';
  assert.ok(!activeClips(project, 'ROOM-I', 4.5).some(c => c.id === 'room-sfx'));
  assert.ok(activeClips(project, 'ROOM-I', 4.5, 'ROOM-I.CUE').some(c => c.id === 'room-sfx'));
});

test('missing owners/assets and invalid clip ranges are diagnosed', () => {
  const project = fixture();
  project.clips.push({ id: 'broken', sceneId: 'missing', trackId: 'missing', kind: 'image', assetId: 'missing',
    start: { type: 'scene', offset: 5 }, end: { type: 'scene', offset: 3 } });
  const codes = validateProject(project).filter(d => d.severity === 'error').map(d => d.code);
  for (const code of ['missing_owner', 'missing_asset', 'invalid_range']) assert.ok(codes.includes(code));
});

function choiceGame(patch = {}) {
  return { id: 'I-04', kind: 'choice', question: 'Вопрос', maxWrong: 3, introIds: [],
    options: [{ id: 'A', text: 'A' }, { id: 'B', text: 'B' }, { id: 'C', text: 'C', correct: true }, { id: 'D', text: 'D' }],
    reactions: { correct: ['I-04.ВЕРНО'], 'wrong.A': ['I-04.ОШИБКА.A'], 'wrong.B': ['I-04.ОШИБКА.B'],
      'wrong.D': ['I-04.ОШИБКА.D'], exhausted: ['COMMON.ЛИМИТ'], first_choice: ['I-02.ПЕРВЫЙ_ВЫБОР'] }, ...patch };
}
function wordGame(patch = {}) {
  return { id: 'I-01', kind: 'word', question: 'Восстановите слово', answer: 'демоблил', maxWrong: 3,
    introIds: [], reactions: { letter_correct: ['I-01.БУКВА.ВЕРНО'], letter_misplaced: ['I-01.БУКВА.ДРУГОЕ_МЕСТО.1'],
      repeat: ['I-01.ПОВТОР.1'], exhausted: ['COMMON.ЛИМИТ'] }, ...patch };
}

test('Househunt accepts any first choice and never spends mistakes or invokes COMMON', () => {
  for (const option of ['A', 'B', 'C', 'D']) {
    const game = choiceGame({ id: 'I-02', revealAll: true, maxWrong: null }), round = new GameRound(game);
    const result = round.submit(option.toLowerCase());
    assert.deepEqual(result, { event: 'reveal_all', final: true, optionId: option });
    assert.equal(round.wrong, 0);
    assert.equal(round.finished, true);
    assert.deepEqual(reactionCandidates(game, result), ['I-02.ПЕРВЫЙ_ВЫБОР']);
    assert.equal(round.submit('A').event, 'repeat');
    assert.equal(round.wrong, 0);
  }
});

test('an empty or invalid choice does not finish Househunt', () => {
  const round = new GameRound(choiceGame({ id: 'I-02', revealAll: true, maxWrong: null }));
  assert.deepEqual(round.submit('  '), { event: 'empty', final: false });
  assert.deepEqual(round.submit('E'), { event: 'invalid', final: false });
  assert.equal(round.finished, false);
  assert.equal(round.wrong, 0);
});

const freeGame = () => ({ id: 'I-03', kind: 'free', question: 'Один ответ', answer: 'глаза',
  acceptedAnswers: ['глазами', 'свои глаза', 'своими глазами', 'зрение', 'собственное зрение'],
  maxWrong: 1, introIds: [], reactions: { correct: ['I-03.ВЕРНО'], wrong: ['I-03.НЕВЕРНО'] } });

test('CHGK accepts its agreed forms and only one substantive response', () => {
  for (const accepted of [' ГЛАЗА. ', 'Глазами!', 'свои глаза', 'своими глазами', 'зрение', 'собственное зрение']) {
    const game = freeGame(), round = new GameRound(game), result = round.submit(accepted);
    assert.deepEqual(result, { event: 'correct', final: true });
    assert.deepEqual(reactionCandidates(game, result), ['I-03.ВЕРНО']);
    assert.deepEqual(round.submit('другой ответ'), { event: 'repeat', final: true });
  }
  const game = freeGame(), round = new GameRound(game), wrong = round.submit('лупа');
  assert.deepEqual(wrong, { event: 'wrong', final: true });
  assert.deepEqual(reactionCandidates(game, wrong), ['I-03.НЕВЕРНО']);
  assert.ok(!reactionCandidates(game, wrong).includes('COMMON.ЛИМИТ'));
});

test('empty and non-content input do not finalize CHGK', () => {
  const round = new GameRound(freeGame());
  for (const input of ['', '   ', '…', '!?', '🙂']) {
    const result = round.submit(input);
    assert.equal(result.final, false);
    assert.ok(['empty', 'invalid'].includes(result.event));
    assert.equal(round.finished, false);
  }
  assert.deepEqual(round.submit('глаза'), { event: 'correct', final: true });
});

test('three distinct wrong choices invoke only the shared final on the third one', () => {
  const game = choiceGame(), round = new GameRound(game);
  assert.equal(round.submit('A').event, 'wrong');
  assert.deepEqual(round.submit('A'), { event: 'repeat', final: false, optionId: 'A' });
  assert.equal(round.wrong, 1);
  assert.equal(round.submit('B').event, 'wrong');
  const result = round.submit('D');
  assert.deepEqual(result, { event: 'exhausted', final: true, optionId: 'D' });
  assert.equal(round.wrong, 3);
  assert.deepEqual(reactionCandidates(game, result), ['COMMON.ЛИМИТ']);
});

test('a correct ordinary choice finishes before the limit', () => {
  const round = new GameRound(choiceGame());
  round.submit('A');
  assert.deepEqual(round.submit('C'), { event: 'correct', final: true, optionId: 'C' });
  assert.equal(round.wrong, 1);
});

test('word input distinguishes a correct position, automatic relocation and repeated letters', () => {
  const round = new GameRound(wordGame());
  round.draft.startAt(0); round.draft.update('Д');
  assert.deepEqual(round.submit(round.draft.submission(round.letters.cells).value), { event: 'letter_correct', final: false });
  assert.equal(round.letters.cells[0], 'Д');
  round.draft.startAt(3); round.draft.update('Е');
  assert.deepEqual(round.submit(round.draft.submission(round.letters.cells).value), { event: 'letter_misplaced', final: false });
  assert.equal(round.letters.cells[1], 'Е');
  round.draft.startAt(1); round.draft.update('Е');
  assert.deepEqual(round.submit(round.draft.submission(round.letters.cells).value), { event: 'repeat', final: false });
  assert.equal(round.wrong, 0);
});

test('word draft editing starts in the selected cell and completes around known letters', () => {
  const round = new GameRound(wordGame());
  round.draft.startAt(0); round.draft.update('Д'); round.submit(round.draft.submission(round.letters.cells).value);
  round.draft.startAt(1); round.draft.update('ЕМОБЛИЛ');
  const submission = round.draft.submission(round.letters.cells);
  assert.equal(submission.value, 'ДЕМОБЛИЛ');
  assert.equal(submission.incomplete, false);
  assert.deepEqual(round.submit(submission.value), { event: 'correct', final: true });
});

test('empty, invalid, incomplete and oversized word input do not consume mistakes', () => {
  const round = new GameRound(wordGame());
  for (const [input, expected] of [['', 'empty'], ['A', 'invalid'], ['abc', 'invalid_word'], ['ДЕ', 'incomplete'], ['ДЕМОБЛИЛЛ', 'too_long']]) {
    round.draft.clear(); round.draft.update(input);
    assert.deepEqual(round.submit(input), { event: expected, final: false });
    assert.equal(round.wrong, 0);
    assert.equal(round.finished, false);
  }
});

test('word mistakes reach COMMON exactly once and repeated wrong letters are free', () => {
  const game = wordGame(), round = new GameRound(game);
  assert.equal(round.submit('Я').event, 'letter_wrong');
  assert.equal(round.submit('Я').event, 'repeat');
  assert.equal(round.wrong, 1);
  assert.equal(round.submit('Ю').event, 'letter_wrong');
  const final = round.submit('Ж');
  assert.deepEqual(final, { event: 'exhausted', final: true });
  assert.deepEqual(reactionCandidates(game, final), ['COMMON.ЛИМИТ']);
  assert.equal(round.submit('Ф').event, 'repeat');
  assert.equal(round.wrong, 3);
});

test('answer normalization preserves meaningful words and tolerates agreed typography', () => {
  assert.equal(normalizeAnswer('  Своими глазами!.. '), 'своими глазами');
  assert.equal(normalizeAnswer('ЁЖ'), 'еж');
});

const defaultMarkdown = await readFile(resolve(here, 'default-project.md'), 'utf8');
const defaultProject = parseProject(defaultMarkdown).project;

test('the actual completed project has no missing voice, alignment or unresolved anchors', () => {
  const diagnostics = validateProject(defaultProject);
  assert.deepEqual(diagnostics, []);
  const authored=[...defaultMarkdown.matchAll(/^\[ГОЛОС ЛОРДА ([^\]]+)\]/gm)].map(match=>match[1]);
  assert.deepEqual(defaultProject.utterances.map(u=>u.id).sort(),authored.sort());
  for (const u of defaultProject.utterances) {
    assert.ok(u.duration > 0 && u.audioAssetId, u.id);
    assert.deepEqual(u.words.map(w => w.text), u.text.trim().split(/\s+/), u.id);
  }
});

test('music with an authored end and no fixed duration plays to its end or physical out-point', () => {
  const project=fixture();
  const clip={id:'music',sceneId:'ROOM-I',trackId:'A1',kind:'audio',assetId:'audio-1',start:{type:'scene',offset:1},end:{type:'scene',offset:7},duration:0};
  project.clips.push(clip);
  assert.deepEqual(clipRange(project,clip),{start:1,end:7});
  assert.ok(activeClips(project,'ROOM-I',3).some(c=>c.id==='music'));
  clip.sourceIn=8;
  assert.deepEqual(clipRange(project,clip),{start:1,end:3});
});

test('the actual project contains exactly the five agreed stops in route order', () => {
  assert.equal(defaultProject.stops.length, 5);
  const ids = defaultProject.sequence.filter(n => n.kind === 'stop').map(n => defaultProject.stops.find(s => s.id === n.stopId)?.game.id);
  assert.deepEqual(ids, ['I-04', 'I-01', 'I-03', 'I-02', 'I-05']);
  assert.equal(new Set(defaultProject.stops.map(s => s.roomSceneId)).size, 5);
  const househunt = defaultProject.stops.find(s => s.game.id === 'I-02').game;
  const chgk = defaultProject.stops.find(s => s.game.id === 'I-03').game;
  for (const option of househunt.options) assert.equal(new GameRound(househunt).submit(option.id).event, 'reveal_all');
  assert.equal(new GameRound(chgk).submit('лупа').event, 'wrong');
  assert.equal(new GameRound(chgk).submit('своими глазами').event, 'correct');
});

test('the actual project reopens from its Markdown with every voice body intact', () => {
  const output = serializeProject(defaultProject, defaultMarkdown);
  const reparsed = parseProject(output).project;
  assert.deepEqual(reparsed, defaultProject);
  assert.deepEqual(reparsed.utterances.map(u => [u.id, u.text]), defaultProject.utterances.map(u => [u.id, u.text]));
  assert.ok(documentConfig(output).utterances.every(u => !Object.hasOwn(u, 'text')));
});

const {viewerShortcut}=await import(await moduleUrl(resolve(here,'viewerShortcuts.ts')));
const {captionPhrases}=timelineModule;
const {opticalWipe}=await import(await moduleUrl(resolve(here,'MoviePicture.ts')));
test('restores original viewer shortcuts including physical Russian layout keys',()=>{
  for(const [key,code,expected] of [
    [' ','Space',{kind:'toggle'}],['K','KeyK',{kind:'toggle'}],['л','KeyK',{kind:'toggle'}],
    ['j','KeyJ',{kind:'seek',seconds:-10}],['L','KeyL',{kind:'seek',seconds:10}],
    ['ArrowLeft','ArrowLeft',{kind:'seek',seconds:-5}],['ArrowRight','ArrowRight',{kind:'seek',seconds:5}],
    ['PageUp','PageUp',{kind:'chapter',direction:-1}],['PageDown','PageDown',{kind:'chapter',direction:1}],
    ['m','KeyM',{kind:'mute'}],['f','KeyF',{kind:'fullscreen'}],['c','KeyC',{kind:'captions'}],
    ['в','KeyD',{kind:'director'}],['t','KeyT',{kind:'introTrack'}],['p','KeyP',{kind:'introTitle'}]
  ])assert.deepEqual(viewerShortcut({key,code}),expected,`${key} / ${code}`);
  for(let i=0;i<=9;i++)assert.deepEqual(viewerShortcut({key:String(i)}),{kind:'percent',ratio:i/10});
});
test('shift arrows change chapters before the ordinary five-second seek',()=>{
  for(const [key,direction] of [['ArrowLeft',-1],['ArrowRight',1]])assert.deepEqual(viewerShortcut({key,shiftKey:true}),{kind:'chapter',direction});
});
test('director audio keys retain cue type and bracket direction',()=>{
  for(const [key,code,category] of [['t','KeyT','dread'],['е','KeyT','dread'],['p','KeyP','peace'],['з','KeyP','peace'],['x','KeyX','stop'],['ч','KeyX','stop']])assert.deepEqual(viewerShortcut({key,code},true),{kind:'cue',category});
  for(const [key,code,seconds] of [['[','BracketLeft',-1],['х','BracketLeft',-1],[']','BracketRight',1],['ъ','BracketRight',1]])assert.deepEqual(viewerShortcut({key,code},true),{kind:'nudge',seconds});
});
test('visible choice owns A–D while editing shortcuts keep modifier combinations',()=>{
  for(const option of ['a','b','c','d'])assert.deepEqual(viewerShortcut({key:option},false,true),{kind:'answer',option:option.toUpperCase()});
  assert.deepEqual(viewerShortcut({key:'d'},true,false),{kind:'director'});
  for(const modifier of ['ctrlKey','metaKey','altKey'])for(const key of ['d','s','c','v','z','j','ArrowRight'])assert.equal(viewerShortcut({key,[modifier]:true},true),undefined);
});
test('phrase navigation matches stable captions through silence and honors replacement text',()=>{
  const u=fixture().utterances[0];assert.deepEqual(captionPhrases(u),[{start:0,text:'Первое слово.'},{start:8,text:'Финал.'}]);
  assert.equal(spokenCaption(u,7.9),'Первое слово.');assert.equal(spokenCaption(u,8),'Финал.');
  const previous=captionPhrases(u);u.words=[{text:'Новая.',start:1,end:2}];assert.notEqual(captionPhrases(u),previous);assert.equal(spokenCaption(u,1),'Новая.');
  u.subtitleText='Экранная версия';assert.deepEqual(captionPhrases(u),[{start:0,text:'Экранная версия'}]);
});
test('large captions paginate into two measured lines without losing words or word timings',()=>{
  const text='радиоактивный пепел и гравитационные штормы вечно несётся исполинский ковчег-цитадель — Офлайн Продакшен-Ковчег «Сыгравший в Ящик» известный как «Плейбокс»';
  const u={id:'ship',text,duration:40,words:text.split(' ').map((text,i)=>({text,start:i*2+.2,end:i*2+1.4}))};
  const layout={maxWidth:38,measureText:text=>text.length},pages=captionPhrases(u,layout);
  assert.ok(pages.length>2);
  assert.equal(pages.map(p=>p.text).join(' ').replace(/\s+/g,' '),text);
  for(let i=0;i<pages.length;i++){
    const page=pages[i];assert.ok(page.text.split('\n').length<=2);
    assert.ok(page.text.split('\n').every(line=>line.length<=layout.maxWidth));
    assert.ok(u.words.some(w=>w.start===page.start&&page.text.startsWith(w.text)));
    assert.equal(spokenCaption(u,page.start,layout),page.text);
    assert.equal(spokenCaption(u,page.start-1e-12,layout),page.text);
    assert.equal(spokenCaption(u,(pages[i+1]?.start??40)-.001,layout),page.text);
  }
  assert.equal(spokenCaption(u,0,layout),'');assert.equal(spokenCaption(u,40,layout),'');
  assert.equal(captionPhrases(u,layout),pages);
  const wider={...layout,maxWidth:76};assert.ok(captionPhrases(u,wider).length<pages.length);
});
test('two-line client-name replacements retain the following recorded word boundaries',()=>{
  const text='Клиентархи из Королевского Сундука прислали точный заказ сегодня.';
  const u={id:'client',text,subtitleText:'Клиентархи из Роял Арк прислали точный заказ сегодня.',duration:20,
    words:text.split(' ').map((text,i)=>({text,start:i*2+.2,end:i*2+1.4}))};
  const layout={maxWidth:14,measureText:text=>text.length},pages=captionPhrases(u,layout);
  assert.equal(pages.map(p=>p.text).join(' ').replace(/\s+/g,' '),u.subtitleText);
  assert.ok(pages.every(p=>p.text.split('\n').length<=2));
  const next=pages.find(p=>p.text.startsWith('прислали'));assert.equal(next.start,8.2);
  assert.equal(spokenCaption(u,8.199,layout),pages[0].text);
  assert.equal(spokenCaption(u,8.2,layout),next.text);
});
test('captions without alignment and unusually long words still fit two lines',()=>{
  const layout={maxWidth:12,measureText:text=>Array.from(text).length};
  for(const u of [{id:'fallback',text:'Очень длинная экранная реплика без готовых времён слов.',duration:10},
    {id:'long',text:'ОченьОченьОченьОченьОченьДлинноеСлово',duration:8,words:[{text:'ОченьОченьОченьОченьОченьДлинноеСлово',start:1,end:7}]}]){
    const pages=captionPhrases(u,layout);assert.ok(pages.length>1);
    assert.equal(pages.map(p=>p.text).join('').replace(/\s/g,''),u.text.replace(/\s/g,''));
    assert.ok(pages.every(p=>p.text.split('\n').length<=2&&p.text.split('\n').every(line=>Array.from(line).length<=12)));
    assert.ok(pages.every((p,i)=>!i||p.start>pages[i-1].start));
  }
});
test('optical wipes reveal only the incoming frame and reach every corner',()=>{
  assert.equal(opticalWipe('line_lr',0,1280,720),'inset(0 100% 0 0)');assert.equal(opticalWipe('line_rl',1,1280,720),'inset(0 0 0 0%)');
  assert.equal(opticalWipe('line_tb',.5,1280,720),'inset(0 0 50% 0)');
  for(const type of ['circle_iris','circle_iris_corner']){const mask=opticalWipe(type,1,1280,720),radius=Number(mask.match(/circle\(([^p]+)/)[1]);assert.ok(radius>=Math.hypot(640,360));}
});

test('native logo/verdict/reward stickers retain distinct speech anchors after ripple edits',()=>{
  const p=parseProject(defaultMarkdown).project;
  const before=timelineModule.navigationRanges(p),opening=before.find(c=>c.sticker==='logo'),reward=before.find(c=>c.sticker==='reward'),verdict=before.find(c=>c.sticker==='punishment');
  assert.equal(opening.sceneId,'OPENING');assert.equal(opening.time,0);assert.equal(reward.at.utteranceId,'VERDICT.P012');assert.equal(verdict.end,reward.time);assert.ok(reward.time>verdict.time);
  const next=clone(p),voice=next.clips.find(c=>c.kind==='voice'&&c.utteranceId==='VERDICT.P012');voice.start.offset+=2;
  assert.equal(timelineModule.navigationRanges(next).find(c=>c.sticker==='reward').time,reward.time+2);
  next.navigation.find(c=>c.sticker==='reward').sceneId='INTRO';assert.ok(validateProject(next).some(d=>d.code==='invalid_navigation'));
});

const {ViewerHud}=await import(await moduleUrl(resolve(here,'ViewerHud.ts')));
test('mouse activity wakes the console during the opening and it hides after inactivity',()=>{
  const hud=new ViewerHud();
  assert.deepEqual(hud.state('scene',true,false,false,10000),{hidden:false,revealed:false});
  hud.wake(10000);
  assert.deepEqual(hud.state('scene',true,false,false,10001),{hidden:false,revealed:true});
  assert.equal(hud.state('scene',true,false,false,12499).revealed,true);
  assert.equal(hud.state('scene',true,false,false,12501).revealed,false);
  hud.wake(20000);assert.equal(hud.state('scene',true,false,false,20001).revealed,true);
});
test('pause/hover keep the console visible while start, host and director keep their clean screens',()=>{
  const hud=new ViewerHud();
  assert.equal(hud.state('scene',false,false,false,99999).revealed,true);
  assert.equal(hud.state('scene',true,false,true,99999).revealed,true);
  hud.wake(100000);
  for(const phase of ['idle','host','game_done'])assert.deepEqual(hud.state(phase,false,false,true,100001),{hidden:true,revealed:false});
  assert.deepEqual(hud.state('scene',true,true,true,100001),{hidden:true,revealed:false});
  for(const phase of ['handoff','game_intro','reaction','game_wait'])assert.deepEqual(hud.state(phase,true,false,false,100001),{hidden:false,revealed:true});
});

test('prologue preserves the V1 score handover without a separate DREAD or transition hit',()=>{
  const p=parseProject(defaultMarkdown).project,carry=p.clips.find(c=>c.id==='legacyMusic.prologue.carry'),ark=p.clips.find(c=>c.id==='legacyMusic.prologue.ark');
  assert.equal(carry.trackId,'A2');assert.equal(p.assets.find(a=>a.id===carry.assetId).key,'titan_forge');assert.equal(carry.sourceIn,45.5);assert.equal(ark.fadeIn,5);
  for(const at of [0,1.25,2.5,4.8,10,20,38]){const clips=activeClips(p,'PROLOGUE',at);assert.ok(clips.some(c=>c.kind==='audio'&&c.trackId==='A2'));assert.ok(!clips.some(c=>c.trackId==='A3'||c.kind==='sfx'));}
  assert.ok(!p.clips.some(c=>c.id==='transition.PROLOGUE'));
});

test('games keep the Lord backdrop except for Pavel during his CHGK context',()=>{
  const p=parseProject(defaultMarkdown).project,games=p.scenes.filter(s=>s.kind==='game');assert.equal(games.length,6);
  for(const scene of games){
    const clips=p.clips.filter(c=>c.sceneId===scene.id),frames=clips.filter(c=>c.kind==='frame');assert.equal(frames.length,scene.id==='GAME-I-03'?3:1,scene.id);
    if(scene.id!=='GAME-I-03')assert.ok(!clips.some(c=>c.kind==='nameplate'),scene.id);
    for(const r of utteranceRanges(p,scene.id))for(const at of [r.start,Math.max(r.start,r.end-.001)]){
      const active=activeClips(p,scene.id,at,r.id).filter(c=>c.kind==='frame');assert.equal(active.length,1,`${scene.id}: ${r.id} at ${at}`);
      assert.equal(p.assets.find(a=>a.id===active[0].assetId).key,scene.id==='GAME-I-03'&&r.id==='I-03.КОНТЕКСТ'?'retro_soviet_film_pavel_playbox_logo_gpt_v4':'ai_lord_throne_book_reading_narrator');
    }
  }
  assert.equal(p.clips.filter(c=>c.id.startsWith('context.')).length,4);
  assert.ok(!p.clips.some(c=>c.id==='context.I-02'));
  assert.equal(p.stops.find(s=>s.game.id==='I-02').game.contextAssetId,undefined);
});

test('Househunt reveals each option on its spoken first word and seeking restores the reveal',()=>{
  const p=parseProject(defaultMarkdown).project,stop=p.stops.find(s=>s.game.id==='I-02');
  const listing=utteranceRanges(p,stop.gameSceneId).find(r=>r.id==='I-02.ВАРИАНТЫ');
  const question=utteranceRanges(p,stop.gameSceneId).find(r=>r.id==='I-02.ВОПРОС');
  assert.equal(gamePresentation(p,stop,question.start-.001).visible,false);
  assert.equal(gamePresentation(p,stop,question.start).visible,true);
  assert.deepEqual(gamePresentation(p,stop,question.start).options,[false,false,false,false]);
  const words=p.utterances.find(u=>u.id===listing.id).words;
  for(const [i,index] of [0,5,8,13].entries()){
    const at=listing.start+words[index].start;
    assert.equal(resolveTime(p,stop.gameSceneId,stop.game.options[i].revealAt),at);
    assert.deepEqual(gamePresentation(p,stop,at-.001).options,[0,1,2,3].map(j=>j<i));
    assert.deepEqual(gamePresentation(p,stop,at).options,[0,1,2,3].map(j=>j<=i));
  }
  assert.deepEqual(gamePresentation(p,stop,question.start).options,[false,false,false,false]);
  assert.deepEqual(gamePresentation(p,stop,listing.end).options,[true,true,true,true]);
});

test('all games reveal their question during speech; unspoken choices wait until its end',()=>{
  const p=parseProject(defaultMarkdown).project;
  for(const stop of p.stops){
    const q=utteranceRanges(p,stop.gameSceneId).find(r=>r.id===`${stop.game.id}.ВОПРОС`);
    assert.equal(gamePresentation(p,stop,q.start-.001).visible,false,stop.id);
    assert.equal(gamePresentation(p,stop,q.start).visible,true,stop.id);
    if(stop.game.id==='I-04'){
      assert.deepEqual(gamePresentation(p,stop,q.end-.001).options,[false,false,false,false]);
      assert.deepEqual(gamePresentation(p,stop,q.end).options,[true,true,true,true]);
    }
  }
});

test('option reveals follow source trimming and reject broken anchors',()=>{
  const p=parseProject(defaultMarkdown).project,stop=p.stops.find(s=>s.game.id==='I-02');
  const voice=p.clips.find(c=>c.kind==='voice'&&c.utteranceId==='I-02.ВАРИАНТЫ');
  voice.sourceIn=.2;
  const option=stop.game.options[1],r=utteranceRanges(p,stop.gameSceneId).find(r=>r.id==='I-02.ВАРИАНТЫ');
  const at=r.start+p.utterances.find(u=>u.id===r.id).words[5].start-.2;
  assert.equal(gamePresentation(p,stop,at-.001).options[1],false);
  assert.equal(gamePresentation(p,stop,at).options[1],true);
  option.revealAt.wordIndex=9999;
  assert.equal(gamePresentation(p,stop,at).options[1],false);
  assert.ok(validateProject(p).some(d=>d.code==='invalid_option_reveal'));
});


test('every imported identity has its original avatar card and every screenshot uses responsive composition',()=>{
 const p=parseProject(defaultMarkdown).project;
 for(const c of p.clips.filter(c=>c.kind==='nameplate')){assert.equal(c.layout,'character',c.id);assert.ok(p.assets.some(a=>a.id===c.avatarAssetId),c.text);assert.equal(typeof c.typewriter,'boolean');}
 for(const c of p.clips.filter(c=>c.kind==='image'))assert.equal(c.layout,'screenshot',c.id);
 const u=p.utterances.find(u=>u.id==='ROOM-IV.P022');assert.ok(u.text.includes('стоит :)'));assert.ok(u.duration<9);assert.ok(p.assets.find(a=>a.id===u.audioAssetId).path.includes('-pronunciation'));
});


test('Markdown save preserves avatar, typewriter and responsive composition settings',()=>{
 const p=parseProject(defaultMarkdown).project,copy=parseProject(serializeProject(p,defaultMarkdown)).project;
 for(const c of p.clips.filter(c=>c.layout||c.avatarAssetId))assert.deepEqual(copy.clips.find(item=>item.id===c.id),c);
});

test('all five shows have full pre-question stings without programme opening titles',async()=>{
  const p=parseProject(defaultMarkdown).project;
  assert.deepEqual(p.stops.map(s=>s.game.show),['millionaire','pole_chudes','chgk','millionaire','pole_chudes']);
  for(const stop of p.stops){
    const game=stop.game,scene=stop.gameSceneId;
    for(const id of Object.values(game.graphics)){
      const asset=p.assets.find(a=>a.id===id);assert.equal(asset?.kind,'image');
      assert.ok((await readFile(resolve(here,'../../..',asset.path))).length>0);
    }
    const question=p.clips.find(c=>c.id===`show.${game.id}.question`),win=p.clips.find(c=>c.id===`show.${game.id}.win`);
    assert.equal(utteranceRanges(p,scene)[0].start,0,'the spoken preamble starts over ambience');
    assert.ok(!p.clips.some(c=>c.id===`show.${game.id}.start`),'no programme title interrupts the introduction');
    assert.equal(question.start.type,'utterance');assert.equal(question.start.edge,'start');assert.equal(question.pauseSpeech,true);
    const qtime=clipRange(p,question).start;
    assert.equal(qtime,utteranceRanges(p,scene).find(r=>r.id===`${game.id}.ВОПРОС`).start);
    assert.ok(activeClips(p,scene,qtime+.01,`${game.id}.ВОПРОС`).includes(question));
    assert.ok(!activeClips(p,scene,qtime+.01,game.introIds[0]).includes(question));
    const final=game.revealAll?game.reactions.reveal[0]:game.reactions.correct[0];
    assert.equal(win.event,final);assert.ok(activeClips(p,scene,clipRange(p,win).start+.01,final).includes(win));
    for(const c of p.clips.filter(c=>c.id.startsWith(`show.${game.id}.`))){
      assert.equal(c.loop,false);assert.equal(c.playToEnd,true);assert.equal(c.sourceOut,undefined);assert.equal(c.fadeOut,undefined);assert.equal(c.duration,p.assets.find(a=>a.id===c.assetId).duration);
      assert.ok((await readFile(resolve(here,'../../..',p.assets.find(a=>a.id===c.assetId).path))).length>0);
    }
  }
  const chgk=p.stops.find(s=>s.game.id==='I-03'),range=utteranceRanges(p,chgk.gameSceneId).find(r=>r.id==='I-03.ВОПРОС');
  const stings=activeClips(p,chgk.gameSceneId,range.start+.01,'I-03.ВОПРОС').filter(c=>c.kind==='sfx');
  assert.deepEqual(stings.map(c=>c.id),['show.I-03.question']);
  assert.ok(stings[0].assetId.endsWith('21_gong_chgk2_gong.mp3'));
  assert.ok(!p.clips.some(c=>c.id==='show.I-03.spinner'),'a fixed question does not play the question-selection sound');
  const discussion=p.clips.find(c=>c.id==='show.I-03.discussion');
  assert.equal(discussion.event,'WAIT_I-03');assert.equal(clipRange(p,discussion).start,range.end);
  assert.ok(activeClips(p,chgk.gameSceneId,range.end+.01,'WAIT_I-03').includes(discussion));
  assert.ok(!activeClips(p,chgk.gameSceneId,range.start+.01,'I-03.ВОПРОС').includes(discussion));
  for(const stop of p.stops){
    const question=p.clips.find(c=>c.id===`show.${stop.game.id}.question`);
    assert.ok(!question.assetId.includes('supergame_start'));
    if(stop.game.show==='pole_chudes')assert.ok(question.assetId.endsWith('25_transition_perebivka-1996-hq.mp3'));
    if(stop.game.show==='millionaire')assert.ok(question.assetId.endsWith('22_next_question_khsm_ld.mp3'));
  }
});

test('Next can credit every game after an unfinished or wrong answer and selects its normal success branch',()=>{
  const p=parseProject(defaultMarkdown).project;
  for(const {game} of p.stops){
    const round=new GameRound(game);
    if(game.kind==='word'){
      round.submit('Я');round.draft.startAt(2);round.draft.update('А');
    }else if(game.kind==='free')round.submit('лупа');
    else if(!game.revealAll)round.submit(game.options.find(o=>!o.correct).id);
    const wrong=round.wrong,result=round.skipAsCorrect();
    assert.equal(result.final,true,game.id);assert.equal(round.finished,true);
    assert.equal(round.wrong,wrong,'skipping does not add an incorrect answer');
    assert.equal(result.event,game.revealAll?'reveal_all':'correct',game.id);
    assert.deepEqual(reactionCandidates(game,result),game.reactions[game.revealAll?'first_choice':'correct']);
    if(game.kind==='word')assert.equal(round.letters.cells.join(''),game.answer.toLocaleUpperCase('ru'));
    if(game.kind==='choice')assert.ok(game.options.find(o=>o.id===result.optionId).correct);
    assert.deepEqual(round.submit('повтор'),{event:'repeat',final:true});
  }
});

test('CHGK introduces Pavel before his context and keeps its screenshot and question synchronized',()=>{
  const p=parseProject(defaultMarkdown).project,scene='GAME-I-03';
  const portrait=p.clips.find(c=>c.id==='portrait.GAME-I-03.pavel');
  const badge=p.clips.find(c=>c.id==='identity.extra.GAME-I-03.pavel');
  const context=p.clips.find(c=>c.id==='context.I-03');
  const ranges=utteranceRanges(p,scene),voice=ranges.find(r=>r.id==='I-03.КОНТЕКСТ');
  const start=clipRange(p,portrait).start,question=ranges.find(r=>r.id==='I-03.ВОПРОС').start;
  assert.equal(portrait.assetId,'image:retro_soviet_film_pavel_playbox_logo_gpt_v4');
  assert.equal(portrait.cleanExposure,0);assert.equal(clipRange(p,badge).start,start);
  assert.equal(voice.start,start+1.25);assert.equal(clipRange(p,context).start,voice.start);
  assert.equal(clipRange(p,portrait).end,question);assert.equal(clipRange(p,badge).end,question);
  assert.equal(badge.text,'ПАВЕЛ САМОЙЛЕНКО');assert.equal(badge.title,'Архи-Цензор Синтаксической Ереси');
  for(let t=0;t<p.scenes.find(s=>s.id===scene).duration;t+=.1){
    const active=activeClips(p,scene,t);
    assert.equal(active.filter(c=>c.kind==='frame').length,1,`missing or overlapping game frame at ${t}`);
    if(t>start&&t<voice.start)assert.ok(!active.some(c=>['voice','subtitle','image'].includes(c.kind)));
  }
});

test('Pavel enters on his portrait and complete identity before speech, with no black gap before the reveal',()=>{
  const p=parseProject(defaultMarkdown).project,scene='SHARED-I-03',uid='I-03.ОБЩЕЕ_ПРОДОЛЖЕНИЕ';
  const voice=utteranceRanges(p,scene).find(r=>r.id===uid);
  const portrait=p.clips.find(c=>c.id==='portrait.SHARED-I-03.pavel');
  const badge=p.clips.find(c=>c.sceneId===scene&&c.kind==='nameplate'&&c.text==='ПАВЕЛ САМОЙЛЕНКО');
  const reveal=p.clips.find(c=>c.id==='SHARED-I-03.L734');
  const entrance=clipRange(p,portrait).start;
  assert.equal(portrait.cleanExposure,0);
  assert.equal(clipRange(p,badge).start,entrance);assert.ok(Math.abs(voice.start-entrance-1.25)<.000001);
  assert.equal(badge.text,'ПАВЕЛ САМОЙЛЕНКО');assert.equal(badge.title,'Архи-Цензор Синтаксической Ереси');
  assert.equal(clipRange(p,portrait).end,clipRange(p,reveal).start);
  assert.equal(reveal.start.type,'word');assert.equal(reveal.start.wordIndex,29);
  for(let t=entrance;t<sceneDuration(p,scene);t+=.1){
    const active=activeClips(p,scene,t);
    assert.equal(active.filter(c=>c.kind==='frame').length,1,`missing or overlapping frame at ${t}`);
    if(t<voice.start)assert.ok(!active.some(c=>c.kind==='voice'||c.kind==='subtitle'||c.kind==='image'));
  }
});

test('CHGK resolves Pavel immediately; Khukhro sleeps during the handoff and returns by name in room III',()=>{
  const p=defaultProject,stop=p.sequence.findIndex(n=>n.kind==='stop'&&n.stopId==='STOP-III');
  const scene=p.scenes.find(s=>s.id===p.sequence[stop+1].sceneId);
  const voices=scene.utteranceIds.map(id=>p.utterances.find(u=>u.id===id));
  assert.deepEqual(voices.map(u=>u.id),['I-03.ОБЩЕЕ_ПРОДОЛЖЕНИЕ']);
  assert.match(p.utterances.find(u=>u.id==='HANDOFF-03').text,/Хухро пока не трогайте\. Пусть хоть на созвоне поспит\.$/);
  const room=p.scenes.find(s=>s.id==='ROOM-III'),khukhro=room.utteranceIds.indexOf('ROOM-III.ХУХРО.01');
  assert.ok(khukhro>room.utteranceIds.indexOf('ROOM-III.КРИСТИАН'));
  assert.equal(room.utteranceIds.filter(id=>id.startsWith('ROOM-III.ХУХРО.')).length,7);
  assert.match(p.utterances.find(u=>u.id==='ROOM-III.ХУХРО.01').text,/^В артовом отсеке Артём Хухро держал/);
  const portrait=p.clips.find(c=>c.id==='ROOM-III.L772'),start=clipRange(p,portrait).start;
  assert.equal(utteranceRanges(p,'ROOM-III').find(r=>r.id==='ROOM-III.ХУХРО.01').start-start,1.25);
  assert.equal(activeClips(p,'ROOM-III',start+1).filter(c=>c.kind==='frame').length,1);
  assert.ok(activeClips(p,'ROOM-III',start+1).some(c=>c.kind==='nameplate'));
  assert.ok(!activeClips(p,'ROOM-III',start+1).some(c=>['voice','subtitle','image'].includes(c.kind)));
});

test('a character identity cannot appear twice at the same time, regardless of letter case',()=>{
  const p=defaultProject,cards=p.clips.filter(c=>c.kind==='nameplate'&&c.enabled!==false);
  for(let i=0;i<cards.length;i++)for(const other of cards.slice(i+1)){
    const card=cards[i];if(card.sceneId!==other.sceneId||card.text.toLocaleLowerCase()!==other.text.toLocaleLowerCase())continue;
    const a=clipRange(p,card),b=clipRange(p,other);
    assert.ok(Math.min(a.end,b.end)-Math.max(a.start,b.start)<=.000001,`${card.id} duplicates ${other.id}`);
  }
});

test('the race setup stays with the Lord and introduces Mamusin and Nick at their spoken names',()=>{
  const p=defaultProject,sid='ROOM-II',ranges=utteranceRanges(p,sid);
  const race=ranges.find(r=>r.id==='ROOM-II.P009'),previous=ranges.find(r=>r.id==='ROOM-II.P008');
  assert.ok(Math.abs(race.start-previous.end)<.000001,'no silent parade before the narrator');
  for(const [uid,index,person,frame] of [
    ['ROOM-II.P009',0,undefined,'image:ai_lord_throne_book_reading_narrator'],
    ['ROOM-II.P009',8,'МАКСИМ МАМУСИН','image:retro_film_maksim_mamusin_android_coding_gemini_pro_v8'],
    ['ROOM-II.P009',13,'НИК ЕГОРОВ','image:media/visual/generated/Gui/full-portraits/retro_film_nick_egorov_speedrun_v3.png'],
    ['ROOM-II.P011',0,undefined,'image:ai_lord_throne_book_reading_narrator'],
    ['ROOM-II.P011',17,'МАКСИМ МАМУСИН','image:retro_film_maksim_mamusin_android_coding_gemini_pro_v8'],
  ]){
    const u=p.utterances.find(u=>u.id===uid),r=ranges.find(r=>r.id===uid);
    const active=activeClips(p,sid,r.start+u.words[index].start+.05);
    assert.deepEqual(active.filter(c=>c.kind==='frame').map(c=>c.assetId),[frame]);
    assert.deepEqual(active.filter(c=>c.kind==='nameplate').map(c=>c.text),person?[person]:[]);
    assert.ok(active.some(c=>c.kind==='voice'&&c.utteranceId===uid));
  }
});

test('every portrait card spans its shot and all main frames use complete source images',()=>{
 const p=parseProject(defaultMarkdown).project;
 for(const c of p.clips.filter(c=>c.kind==='frame')){
  const a=p.assets.find(a=>a.id===c.assetId);assert.ok(!a?.path?.includes('neutral-portraits'),c.id);
  assert.ok(!c.transform?.crop,c.id);assert.equal(c.transform?.scale??1,1,c.id);
 }
 const cards=p.clips.filter(c=>c.kind==='nameplate');assert.ok(cards.length>=35);
 for(const c of cards){assert.ok(c.text&&c.title&&c.avatarAssetId,c.id);assert.ok(c.end&&!c.duration,c.id);assert.equal(c.typewriter,true);}
 assert.deepEqual(activeClips(p,'ROOM-I',20).filter(c=>c.kind==='nameplate').map(c=>c.text),['ДАНИАЛ ИСКАКОВ']);
 for(const c of cards.filter(c=>c.id.startsWith('identity.')&&!c.id.startsWith('identity.extra.')))assert.equal(c.sceneId,c.id.split('.')[1],'reused character metadata must not move a card into another scene');
});

test('shared loss speech selects only the last game sting, while Househunt has no loss cue',()=>{
  const p=parseProject(defaultMarkdown).project,common=utteranceRanges(p,'GAME-COMMON')[0];
  assert.ok(!p.clips.some(c=>c.id==='show.I-02.loss'));
  assert.ok(!activeClips(p,'GAME-COMMON',common.start+.1,'COMMON.ЛИМИТ').some(c=>c.kind==='sfx'));
  for(const id of ['I-04','I-01','I-05']){
    const cues=activeClips(p,'GAME-COMMON',common.start+.1,'EXHAUSTED_'+id).filter(c=>c.kind==='sfx');
    assert.deepEqual(cues.map(c=>c.id),[`show.${id}.loss`]);
  }
  assert.equal(p.clips.find(c=>c.id==='show.I-03.loss').event,'I-03.ОШИБКА.1');
});

test('each viewer room is one chapter including its stop and shared continuation',()=>{
  const p=defaultProject,timeline=viewerTimeline(p);
  assert.equal(timeline.chapters.filter(c=>c.stopId).length,5);
  assert.ok(!timeline.chapters.some(c=>/^(SHARED|GAME|HANDOFF)-/.test(c.id)));
  assert.equal(new Set(timeline.chapters.map(c=>c.id)).size,timeline.chapters.length);
  for(const stop of p.stops){
    const c=timeline.chapters.find(c=>c.id===stop.roomSceneId),index=p.sequence.findIndex(n=>n.kind==='stop'&&n.stopId===stop.id);
    assert.equal(c.stopId,stop.id);assert.equal(c.start,timeline.routeStarts[index]);
    assert.ok(c.sceneIds.includes(stop.gameSceneId));assert.ok(c.sceneIds.includes(stop.handoffSceneId));assert.ok(c.sceneIds.includes(stop.roomSceneId));
    assert.equal(c.interactiveDuration,stopTimelineDuration(p,stop).total);
    assert.ok(c.duration>=c.interactiveDuration+sceneDuration(p,stop.roomSceneId));
    assert.equal(c.color,ROOM_COLORS[stop.roomSceneId]??NEUTRAL_COLOR);
  }
  assert.ok(timeline.chapters.filter(c=>!c.stopId).every(c=>c.color===0xffffff));
  assert.equal(timeline.chapters.find(c=>c.id==='ROOM-II').color,0xff334e);
  assert.equal(timeline.chapters.find(c=>c.id==='ROOM-III').color,0xffd34e);
  assert.equal(timeline.chapters.find(c=>c.id==='ROOM-IV').color,0x56e38b);
});

test('interactive time counts the introduction and one comment, and stands only during the vote',()=>{
  const p=defaultProject;
  for(const stop of p.stops){
    const span=stopTimelineDuration(p,stop),question=utteranceRanges(p,stop.gameSceneId).find(r=>r.id===stop.game.introIds.at(-1));
    assert.equal(span.game,question.end);assert.equal(stopTimelineTime(p,stop,'handoff',2),Math.min(2,span.handoff));
    assert.equal(stopTimelineTime(p,stop,'host',3600),span.handoff);
    assert.equal(stopTimelineTime(p,stop,'game_intro',2),span.handoff+Math.min(2,span.game));
    assert.ok(span.comments>0);assert.equal(span.total,span.handoff+span.game+span.comments);
    assert.equal(stopTimelineTime(p,stop,'game_wait',3600),span.handoff+span.game);
    for(const phase of ['reaction','game_done'])assert.equal(stopTimelineTime(p,stop,phase,3600,2),span.handoff+span.game+2);
    assert.equal(stopTimelineTime(p,stop,'game_done',3600,span.comments),span.total);
  }
  const timeline=viewerTimeline(p);
  assert.ok(timeline.routeStarts.every((start,i)=>i===0?start===0:start===timeline.routeStarts[i-1]+timeline.routeDurations[i-1]));
  assert.equal(timeline.total,timeline.routeDurations.reduce((a,b)=>a+b,0));
});

test('the musical finale follows the film automatically and occupies the final seekable interval',()=>{
  const p=defaultProject,last=p.sequence.at(-1),timeline=viewerTimeline(p),song=timeline.chapters.at(-1);
  assert.deepEqual(last,{kind:'scene',sceneId:'SONG'});
  assert.ok(!(p.extras??[]).some(n=>n.sceneId==='SONG'));
  assert.equal(song.id,'SONG');assert.equal(song.sticker,'song');assert.equal(song.start+song.duration,timeline.total);
  assert.ok(activeClips(p,'SONG',1).some(c=>c.id==='song.audio'));
  assert.ok(activeClips(p,'SONG',1).some(c=>c.kind==='frame'));
  assert.ok(activeClips(p,'SONG',1).some(c=>c.kind==='subtitle'));
});

test('the last wrong vote of a New Year round keeps the reaction of the chosen option', () => {
  const reactions={'wrong.B':['R1.ШУТКА_Б'],wrong:['R1.НЕВЕРНО']},last={event:'exhausted',final:true,optionId:'B'};
  assert.deepEqual(reactionCandidates({id:'NY-R1',reactions},last),['R1.ШУТКА_Б']);
  assert.deepEqual(reactionCandidates({id:'NY-R1',reactions},{...last,optionId:'C'}),['COMMON.ЛИМИТ']);
  assert.deepEqual(reactionCandidates({id:'I-03',reactions},last),['COMMON.ЛИМИТ']);
});
