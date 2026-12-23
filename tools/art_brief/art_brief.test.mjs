import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseMarkdown } from '../chronicles/apply_questions.mjs';
import { buildSections } from './build.mjs';
import { AUTHORS, makeComment } from './comments.mjs';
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
