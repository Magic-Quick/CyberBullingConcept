import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createContest, act, publicView, playerView, sharedView, hostView,
} from '../core/contest-core.mjs';
import standup from '../standup/logic.mjs';
import { jokesFromFormCsv, parseCsv } from '../standup/form-csv.mjs';
import { bytes, makePlayers, HOST, P } from './helpers.mjs';

const players = makePlayers(40);
const ctx = (now, online) => ({ now, players, online });

const FORM_CSV = [
  'Отметка времени,"Имя как в Slack","Ваша шутка"',
  '19.12.2026 10:00,Анна,"Шутка из формы, с запятой"',
  '19.12.2026 10:05,Борис,"Шутка из формы',
  'на две строки"',
  '19.12.2026 10:07,Игрок 5,"Шутка ""в кавычках"" от игрока пять"',
].join('\n');

test('CSV from Google Form: quotes, commas and line breaks', () => {
  assert.equal(parseCsv(FORM_CSV).length, 4);
  const items = jokesFromFormCsv(FORM_CSV);
  assert.deepEqual(items.map(i => i.authorName), ['Анна', 'Борис', 'Игрок 5']);
  assert.equal(items[1].payload.text, 'Шутка из формы\nна две строки');
  assert.equal(items[2].payload.text, 'Шутка "в кавычках" от игрока пять');
});

test('stand-up: full show with 40 players, anonymity until the reveal', () => {
  const c = createContest(standup, { seed: 42, now: 0 });
  assert.equal(act(c, standup, P('p1'), { type: 'submit', payload: { text: 'рано' } }, ctx(1)).error, 'not_in_phase');
  assert.ok(act(c, standup, HOST, { type: 'open' }, ctx(10)).ok);
  assert.equal(c.endsAt, null, 'collection runs until the host closes it');

  for (const p of players) {
    assert.ok(act(c, standup, P(p.id), { type: 'submit', payload: { text: `Шутка №${p.id.slice(1)} про релиз` } }, ctx(20)).ok);
  }
  assert.ok(act(c, standup, P('p1'), { type: 'submit', payload: { text: 'Вторая шутка первого' } }, ctx(21)).ok);
  assert.equal(act(c, standup, P('p1'), { type: 'submit', payload: { text: 'Третья шутка первого' } }, ctx(22)).error, 'limit');
  assert.equal(act(c, standup, P('p2'), { type: 'submit', payload: { text: '  ШУТКА №3, про РЕЛИЗ!!' } }, ctx(23)).error, 'duplicate');
  assert.equal(act(c, standup, P('p2'), { type: 'submit', payload: { text: 'см. https://example.com' } }, ctx(24)).error, 'has_link');
  assert.equal(act(c, standup, P('p2'), { type: 'submit', payload: { text: 'ы'.repeat(281) } }, ctx(25)).error, 'too_long');
  assert.equal(act(c, standup, P('p2'), { type: 'submit', payload: { text: '   ' } }, ctx(26)).error, 'empty');
  assert.equal(act(c, standup, { role: 'player', id: 'stranger' }, { type: 'submit', payload: { text: 'x' } }, ctx(27)).error, 'unknown_player');

  const imported = act(c, standup, HOST, { type: 'import', items: jokesFromFormCsv(FORM_CSV) }, ctx(30));
  assert.equal(imported.added, 3);
  assert.equal(c.entries.length, 44);

  assert.ok(act(c, standup, HOST, { type: 'close' }, ctx(1000)).ok);
  assert.equal(c.phase, 'review');
  assert.equal(c.entries.find(e => e.authorName === 'Игрок 5' && e.source === 'import').authorId, 'p5',
    'a form entry is linked to the player with the same name');

  // Balanced rating tasks, never your own joke.
  const load = {};
  for (const p of players) {
    const task = c.review.tasks[p.id];
    assert.equal(task.length, 6);
    for (const id of task) {
      assert.notEqual(c.entries.find(e => e.id === id).authorId, p.id);
      load[id] = (load[id] || 0) + 1;
    }
  }
  const counts = Object.values(load);
  assert.ok(Math.max(...counts) - Math.min(...counts) <= 1, `uneven rating load: ${counts}`);

  // Anonymity and size budgets during review.
  const authors = ['Игрок', 'Анна', 'Борис', 'authorId', 'authorName'];
  for (const view of [publicView(c), sharedView(c), hostView(c), playerView(c, 'p9')]) {
    const json = JSON.stringify(view);
    for (const a of authors) assert.ok(!json.includes(a), `${a} leaked before the reveal`);
  }
  assert.ok(bytes(publicView(c)) <= 200, `publicView ${bytes(publicView(c))} B`);

  // Everyone rates; e3 is loved, the rest are middling. Last rating ends the review early.
  const star = 'e3';
  for (const p of players) {
    for (const id of c.review.tasks[p.id]) {
      const score = id === star ? 2 : Number(id.slice(1)) % 2;
      assert.ok(act(c, standup, P(p.id), { type: 'rate', entryId: id, score }, ctx(2000)).ok);
    }
  }
  assert.equal(c.phase, 'finale');
  assert.equal(c.finalists.length, 5);
  assert.equal(c.finalists[0], star);
  assert.equal(c.finaleOpen, false, 'the Lord reads the finalists before the vote opens');
  assert.equal(act(c, standup, P('p1'), { type: 'final_vote', entryId: star }, ctx(2001)).error, 'not_in_phase');

  assert.ok(act(c, standup, HOST, { type: 'open_vote' }, ctx(3000)).ok);
  assert.equal(c.endsAt, 3000 + standup.defaults.finaleMs);
  assert.equal(act(c, standup, P('p3'), { type: 'final_vote', entryId: star }, ctx(3001)).error, 'own_entry');
  for (const p of players) {
    const pick = p.id === 'p3' ? c.finalists[1] : star;
    assert.ok(act(c, standup, P(p.id), { type: 'final_vote', entryId: pick }, ctx(3002)).ok);
  }
  assert.equal(c.phase, 'reveal', 'the last vote ends the finale early');
  assert.equal(c.winner.id, star);
  assert.equal(c.winner.votes, 39);
  assert.equal(c.winner.authorName, 'Игрок 3', 'the winner is always named (decision of 19.12)');
  assert.equal(sharedView(c).winner.text, 'Шутка №3 про релиз');
});

test('stand-up: a rating task with long Cyrillic jokes fits the 4 KB budget', () => {
  const c = createContest(standup, { seed: 7, now: 0 });
  act(c, standup, HOST, { type: 'open' }, ctx(0));
  players.forEach((p, i) => {
    const text = `${i} ${'ж'.repeat(275)}`.slice(0, 280);
    act(c, standup, P(p.id), { type: 'submit', payload: { text } }, ctx(1));
  });
  act(c, standup, HOST, { type: 'close' }, ctx(2));
  const worst = Math.max(...players.map(p => bytes(playerView(c, p.id))));
  assert.ok(worst <= 4096, `playerView ${worst} B`);
  assert.ok(bytes(publicView(c)) <= 200);
});

test('stand-up: offline players do not hold the review, timer closes it otherwise', () => {
  const c = createContest(standup, { seed: 1, now: 0 });
  act(c, standup, HOST, { type: 'open' }, ctx(0));
  players.slice(0, 10).forEach(p => act(c, standup, P(p.id), { type: 'submit', payload: { text: `Шутка ${p.id}` } }, ctx(1)));
  act(c, standup, HOST, { type: 'close' }, ctx(100));
  const online = new Set(['p1', 'p2']);
  for (const id of ['p1', 'p2']) {
    for (const e of c.review.tasks[id]) act(c, standup, P(id), { type: 'rate', entryId: e, score: 1 }, ctx(200, online));
  }
  assert.equal(c.phase, 'finale', 'only online players are waited for');

  const d = createContest(standup, { seed: 1, now: 0 });
  act(d, standup, HOST, { type: 'open' }, ctx(0));
  players.slice(0, 10).forEach(p => act(d, standup, P(p.id), { type: 'submit', payload: { text: `Шутка ${p.id}` } }, ctx(1)));
  act(d, standup, HOST, { type: 'close' }, ctx(100));
  assert.equal(act(d, standup, HOST, { type: 'tick' }, ctx(100 + standup.defaults.reviewMs - 1)).changed, false);
  act(d, standup, HOST, { type: 'tick' }, ctx(100 + standup.defaults.reviewMs));
  assert.equal(d.phase, 'finale');
});

test('stand-up: skipping a finalist before the vote brings in the next one', () => {
  const c = createContest(standup, { seed: 3, now: 0 });
  act(c, standup, HOST, { type: 'open' }, ctx(0));
  players.slice(0, 12).forEach(p => act(c, standup, P(p.id), { type: 'submit', payload: { text: `Шутка ${p.id}` } }, ctx(1)));
  act(c, standup, HOST, { type: 'close' }, ctx(2));
  act(c, standup, HOST, { type: 'next' }, ctx(3));
  assert.equal(c.phase, 'finale');
  const [first] = c.finalists;
  assert.ok(act(c, standup, HOST, { type: 'skip', entryId: first }, ctx(4)).ok);
  assert.equal(c.finalists.length, 5);
  assert.ok(!c.finalists.includes(first));
});

test('stand-up: the same seed gives the same tasks (replay after a host reload)', () => {
  const run = () => {
    const c = createContest(standup, { seed: 99, now: 0 });
    act(c, standup, HOST, { type: 'open' }, ctx(0));
    players.forEach(p => act(c, standup, P(p.id), { type: 'submit', payload: { text: `Шутка ${p.id}` } }, ctx(1)));
    act(c, standup, HOST, { type: 'close' }, ctx(2));
    return c;
  };
  const a = run();
  const b = JSON.parse(JSON.stringify(run()));
  assert.deepEqual(a.review.tasks, b.review.tasks);
  assert.equal(a.rng, b.rng, 'random state survives JSON round-trip');
});
