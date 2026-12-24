import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseMarkdown } from '../chronicles/apply_questions.mjs';
import { buildSections, filmUrl, pictureName } from './build.mjs';
import { AUTHORS, makeComment } from './comments.mjs';
import { makeVariant, fileName, imageType } from './variants.mjs';
import { createStore } from './store.mjs';

const read = file => fs.readFileSync(new URL('../../' + file, import.meta.url), 'utf8');

const source = new URL('../../repo/src/chronicles/oscar-project.md', import.meta.url);
test('every line of the script is on the strip once', { skip: !fs.existsSync(source) && 'oscar-project.md is not built here' }, () => {
  const { project } = parseMarkdown(fs.readFileSync(source, 'utf8'));
  const lines = buildSections(project).flatMap(s => s.shots.flatMap(x => x.lines.map(l => l.text)));
  const flat = text => text.replace(/\s+/g, ' ').trim();
  assert.equal(flat(lines.join(' ')).length, flat(project.utterances.map(u => flat(u.text)).join(' ')).length);
  for (const u of project.utterances) assert.ok(flat(lines.join(' ')).includes(flat(u.text)), u.id);
});

test('the art brief shows the art and lines of the current game', { skip: !fs.existsSync(source) && 'oscar-project.md is not built here' }, () => {
  const { project } = parseMarkdown(fs.readFileSync(source, 'utf8'));
  const names = new Map();
  const picture = file => {
    if (!file) return '';
    if (!names.has(file)) names.set(file, 'art-brief/' + pictureName(file, fs.readFileSync(new URL('../../' + file, import.meta.url))));
    return names.get(file);
  };
  const view = (sections, image, film) => sections.flatMap(s => s.shots.map(x => ({ id: x.id, status: x.status, screen: x.screen, image: image(x), video: film(x), text: x.lines.map(l => l.text) })));
  const page = JSON.parse(read('game-portal/art-brief/script.json')).sections;
  assert.deepEqual(view(page, x => x.image?.file ?? '', x => x.video), view(buildSections(project), x => picture(x.source), x => x.video && filmUrl(x.video)),
    'ТЗ на арт отстало от игры. Запустите: node tools/art_brief/build.mjs');
  for (const file of names.values()) assert.ok(fs.existsSync(new URL('../../game-portal/' + file, import.meta.url)), file);
});

test('every video of the film stands in the script once per place', { skip: !fs.existsSync(source) && 'oscar-project.md is not built here' }, () => {
  const { project } = parseMarkdown(fs.readFileSync(source, 'utf8'));
  const kinds = new Map(project.assets.filter(a => a.kind === 'video').map(a => [a.id, a.path]));
  const shots = buildSections(project).flatMap(s => s.shots);
  const used = new Set(project.clips.map(c => kinds.get(c.assetId)).filter(Boolean));
  assert.deepEqual([...new Set(shots.map(s => s.video).filter(Boolean))].sort(), [...used].sort());
  const films = shots.filter(s => s.film);
  assert.ok(films.length);
  assert.equal(new Set(films.map(s => s.video)).size, films.length);
  assert.ok(films.every(s => !s.n && !s.lines.length && s.source));
});

test('questions, groups and answers ask for no art', { skip: !fs.existsSync(source) && 'oscar-project.md is not built here' }, () => {
  const { project } = parseMarkdown(fs.readFileSync(source, 'utf8'));
  const shots = buildSections(project).flatMap(s => s.shots);
  for (const shot of shots) {
    const game = shot.lines.some(l => /^(Вопрос|Варианты|Группа|Если)/.test(l.note));
    assert.equal(Boolean(shot.screen), game || ['black', 'drawing'].includes(shot.screen), shot.id);
    if (shot.screen) assert.equal(shot.source, '');
  }
  const inserts = shots.filter(s => s.id.startsWith('NY-INSERT-'));
  assert.deepEqual(inserts.map(s=>s.id), ['21.still.0','25.still.0','27.still.0','27.still.3','29.still.0','31.still.0'].map(x=>'NY-INSERT-'+x));
  assert.ok(inserts.every(s=>!s.lines.length && s.status==='ready'));
  const concertShots = shots.filter(s => s.id.startsWith('oscar.concert.cut.'));
  assert.ok(concertShots.length >= 6 && concertShots.every(s => s.status === 'ready'));
  const silent = shots.filter(s => !s.lines.length && !inserts.includes(s) && !concertShots.includes(s) && !s.film);
  assert.equal(silent.length, 1);
  assert.notEqual(silent[0].status, 'sketch');
  assert.equal(shots.filter(s => s.screen === 'question').length, project.stops.length);
});

test('every poll offers its third answer for editing, with the reply of the Lord', { skip: !fs.existsSync(source) && 'oscar-project.md is not built here' }, () => {
  const { project } = parseMarkdown(fs.readFileSync(source, 'utf8'));
  const polls = project.stops.filter(s => s.game?.groups);
  const third = sections => sections.flatMap(s => s.shots).filter(s => s.third).map(s => s.third);
  const made = third(buildSections(project));
  assert.ok(polls.length);
  assert.deepEqual(made.map(t => t.text), polls.map(s => s.game.options.at(-1).text));
  assert.ok(made.every(t => t.id === 'C' && t.nickname && t.reply));
  assert.deepEqual(third(JSON.parse(read('game-portal/art-brief/script.json')).sections), made);
});

test('every question is shown as in the game, with its right answer', { skip: !fs.existsSync(source) && 'oscar-project.md is not built here' }, () => {
  const { project } = parseMarkdown(fs.readFileSync(source, 'utf8'));
  const games = sections => sections.flatMap(s => s.shots).filter(s => s.game).map(s => s.game);
  const texts = list => list.map(({ pictures, ...rest }) => JSON.parse(JSON.stringify(rest)));
  const made = games(buildSections(project)), page = games(JSON.parse(read('game-portal/art-brief/script.json')).sections);
  assert.deepEqual(made.map(g => g.question), project.stops.map(s => s.game.question));
  made.forEach((g, i) => {
    const { game } = project.stops[i];
    if (game.groups) assert.ok(g.options.every(o => !o.correct));
    else if (game.kind === 'choice') assert.deepEqual(g.options.filter(o => o.correct).map(o => o.id), [game.answer]);
    else assert.equal(g.answer, game.answer);
  });
  assert.deepEqual(texts(page), texts(made));
  for (const g of page) for (const file of Object.values(g.pictures)) assert.ok(fs.existsSync(new URL('../../game-portal/' + file, import.meta.url)), file);
});

test('the tape leads only to places that are in the script', () => {
  const code = read('game-portal/art-brief.mjs').match(/const PROGRAMME = (\{[\s\S]*?\n\});/)[1];
  const programme = Function('return ' + code)();
  const sections = new Map(JSON.parse(read('game-portal/art-brief/script.json')).sections.map(s => [s.id, s]));
  for (const [id, events] of Object.entries(programme)) {
    assert.ok(sections.has(id), id);
    if (events.some(e => e.game)) assert.ok(sections.get(id).shots.some(s => s.game), id);
  }
});

test('the page offers exactly the authors the server accepts', () => {
  const page = read('game-portal/art-brief.mjs').match(/const AUTHORS = (\[.*?\]);/)[1];
  assert.deepEqual(JSON.parse(page.replaceAll("'", '"')), AUTHORS);
});

test('comments are checked and kept', () => {
  assert.throws(() => makeComment({ author: 'Лорд', text: 'а', shot: 's' }), /имени/);
  assert.throws(() => makeComment({ author: 'Толя', text: '  ', shot: 's' }), /пустой/);
  assert.throws(() => makeComment({ author: 'Толя', text: 'а'.repeat(2001), shot: 's' }), /длиннее/);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'art-brief-'));
  const file = path.join(dir, 'c.json');
  for (const author of AUTHORS) createStore(file).add({ author, text: ' Темнее ', shot: 's' });
  assert.deepEqual(createStore(file).list().map(c => [c.author, c.text]), AUTHORS.map(a => [a, 'Темнее']));
  fs.rmSync(dir, { recursive: true });
});

test('only real pictures are accepted, whatever the file is called', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10, 0]);
  const v = makeVariant({ author: 'Толя', shot: '../NY-X/frame' }, png, '12345678-aaaa', 'now');
  assert.equal(v.type, 'png');
  assert.equal(fileName(v), '.._NY-X_frame-12345678.png');
  assert.equal(imageType(new TextEncoder().encode('<svg onload="x">')), null);
  assert.throws(() => makeVariant({ author: 'Толя', shot: 's' }, new TextEncoder().encode('<html>'), 'i', 'n'), /PNG/);
  assert.throws(() => makeVariant({ author: 'Лорд', shot: 's' }, png, 'i', 'n'), /имени/);
});
