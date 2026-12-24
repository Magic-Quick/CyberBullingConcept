// Contests inside the real game room: BrowserRoom from shared/room.mjs with
// fake links instead of the relay, and the contest connected by live/link.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BrowserRoom } from '../../shared/room.mjs';
import { createInitialState, startPrologue, syncEmbeddedGame, resetSession } from '../../shared/engine.mjs';
import { connectContest } from '../live/link.mjs';
import { theme } from '../live/rules.mjs';
import { validateTheme } from '../core/theme.mjs';
import { fakeTime } from './sim.mjs';

const session = new Map();
globalThis.sessionStorage = { getItem: k => session.get(k) ?? null, setItem: (k, v) => session.set(k, String(v)) };
globalThis.document = { querySelector: () => ({}), getElementById: () => ({}) };

function openRoom(state = createInitialState()) {
  const room = new BrowserRoom({ emit(snap) { room.last = snap; } }, 'test');
  room.state = state;
  return room;
}
// A remote: what the relay delivers in, and what the host sends back.
function join(room, name, token = '') {
  const handlers = {};
  const got = [];
  const link = { open: true, on: (event, fn) => { handlers[event] = fn; }, send: msg => got.push(structuredClone(msg)), close() {} };
  room.watch(link);
  handlers.open();
  const say = msg => { handlers.data(structuredClone(msg)); return got.findLast(m => m.type === 'reply' && m.id === msg.id)?.result; };
  let id = 0;
  const { player, token: saved } = say({ type: 'register', id: ++id, name, token });
  return {
    id: player.id, name, token: saved, got, link,
    vote: optionId => say({ type: 'vote', id: ++id, optionId }),
    contest: action => say({ type: 'vote', id: ++id, optionId: { contest: action } }),
    task: () => got.findLast(m => m.type === 'contest_task')?.view,
    shared: () => got.findLast(m => m.type === 'contest_shared')?.view,
    leave() { link.open = false; handlers.close(); },
  };
}
const crowd = (room, n) => Array.from({ length: n }, (_, i) => join(room, `Игрок ${i + 1}`));
const px = (i, grid = 8) => (`${(1 + i % 15).toString(16).toUpperCase()}`.repeat(grid <= 8 ? 10 + i : 20 + i)).padEnd(grid * grid, '0');
const plain = ({ updatedAt, serverNow, ...rest }) => rest;
const start = (room, kind, time = fakeTime(1_000)) => {
  const link = connectContest(room, kind, { clock: time.now, timers: time.timers });
  link.bridge.hostAction({ type: 'open' });
  return { link, time };
};
function ask(room) {
  startPrologue(room.state);
  syncEmbeddedGame(room.state, { active: true, key: 'q1', kind: 'choices', show: 'millionaire', question: 'Вопрос?', attemptSig: 'open:A,B',
    options: [{ id: 'A', label: 'а' }, { id: 'B', label: 'б' }] });
}

test('без конкурса снимок игры прежний, после конкурса — снова прежний', () => {
  const room = openRoom();
  const [a] = crowd(room, 3);
  const before = plain(room.publish());
  assert.ok(!('contest' in before) && !('contest' in room.state));
  assert.equal(a.contest({ type: 'submit', payload: { px: px(1) } }).error, 'not_in_phase', 'конкурса нет');
  assert.deepEqual(plain(room.publish()), before);

  const { link } = start(room, 'pixel');
  assert.equal(room.last.contest.phase, 'collect');
  link.bridge.hostAction({ type: 'finish' });
  link.end();
  assert.deepEqual(plain(room.publish()), before);
  assert.equal(room.contest, null);
});

test('действие конкурса внутри голоса не считается ответом на вопрос', () => {
  const room = openRoom();
  const [a, b, c] = crowd(room, 3);
  ask(room);
  const { link } = start(room, 'standup');
  assert.equal(room.last.contest.bg, true, 'сбор идёт рядом с фильмом');
  for (const p of [a, b, c]) assert.ok(p.contest({ type: 'submit', payload: { text: `Шутка ${p.name}` } }).ok);
  assert.deepEqual(room.state.votes, {});
  assert.deepEqual(room.state.proposals ?? [], []);
  assert.equal(room.last.voteSummary.totalVotes, 0);
  assert.equal(room.last.embeddedGame.resolvedOptionId ?? null, null);

  assert.ok(a.vote('B').ok && b.vote('B').ok);
  assert.ok(a.contest({ type: 'submit', payload: { text: 'Ещё одна' } }).ok);
  assert.deepEqual(room.state.votes, { [a.id]: 'B', [b.id]: 'B' });
  assert.equal(room.last.voteSummary.totalVotes, 2);
  assert.equal(link.bridge.contest.entries.length, 4);
});

test('перезагрузка ведущего посреди рисования: рисунки, таймер и задания на месте', () => {
  const room = openRoom();
  const people = crowd(room, 4);
  const { link, time } = start(room, 'pixel');
  people.forEach((p, i) => assert.ok(p.contest({ type: 'submit', payload: { px: px(i) } }).ok));
  const { endsAt } = link.bridge.contest;
  link.detach();

  const again = openRoom(JSON.parse(session.get(room.id)));
  const back = people.map(p => join(again, p.name, p.token));   // before the contest files are loaded
  assert.equal(back[0].got[0].snapshot.contest.phase, 'collect', 'пульт сразу видит, что конкурс идёт');
  const resumed = connectContest(again, null, { clock: time.now, timers: time.timers });
  assert.equal(resumed.key, link.key);
  assert.equal(resumed.bridge.contest.endsAt, endsAt);
  back.forEach((p, i) => assert.equal(p.task().mine[0].px, px(i)));
  resumed.bridge.hostAction({ type: 'close' });
  assert.ok(back.every(p => p.task().task.pair.length === 2));
  resumed.detach();
});

test('долгая перезагрузка: у пультов есть время вернуться до конца этапа', async () => {
  const room = openRoom();
  const people = crowd(room, 4);
  const { link, time } = start(room, 'pixel');
  people.forEach((p, i) => p.contest({ type: 'submit', payload: { px: px(i) } }));
  link.detach();
  await time.advance(70_000);
  const again = openRoom(JSON.parse(session.get(room.id)));
  const resumed = connectContest(again, null, { clock: time.now, timers: time.timers });
  await time.advance(3_000);
  assert.equal(resumed.bridge.contest.phase, 'collect');
  await time.advance(8_000);
  assert.equal(resumed.bridge.contest.phase, 'review');
  resumed.detach();
});

test('опоздавший включается с текущего этапа, вернувшийся получает своё', () => {
  const room = openRoom();
  const people = crowd(room, 6);
  const { link } = start(room, 'pixel');
  people.forEach((p, i) => p.contest({ type: 'submit', payload: { px: px(i) } }));
  people[0].leave();
  const back = join(room, people[0].name, people[0].token);
  assert.equal(back.task().mine[0].px, px(0), 'рисунок вернулся на пульт');
  link.bridge.hostAction({ type: 'close' });
  const late = join(room, 'Опоздавший');
  assert.equal(late.task().task.pair.length, 2);
  assert.ok(late.contest({ type: 'duel', winnerId: late.task().task.pair[0].id }).ok);
  link.detach();

  const jokes = openRoom();
  const writers = crowd(jokes, 5);
  const standup = start(jokes, 'standup').link;
  writers.forEach(p => p.contest({ type: 'submit', payload: { text: `Шутка ${p.name}` } }));
  standup.bridge.hostAction({ type: 'close' });
  assert.equal(join(jokes, 'Опоздавший').task().task.items.length, 5);
  standup.detach();
});

test('ушедший со связи не держит этап', async () => {
  const room = openRoom();
  const people = crowd(room, 4);
  const { link, time } = start(room, 'pixel');
  people.forEach((p, i) => p.contest({ type: 'submit', payload: { px: px(i) } }));
  link.bridge.start();
  link.bridge.hostAction({ type: 'close' });
  for (const p of people.slice(1)) p.contest({ type: 'duel', winnerId: p.task().task.pair[0].id });
  assert.equal(link.bridge.contest.review.round, 1);
  people[0].leave();
  await time.advance(300);
  assert.equal(link.bridge.contest.review.round, 2);
  link.detach();
});

test('команда автора видна только в итоге, очки команд не меняются', () => {
  const room = openRoom({ ...createInitialState(), teamCount: 2 });
  const people = crowd(room, 4);
  const results = JSON.stringify(room.state.teamResults);
  const { link } = start(room, 'pixel');
  people.forEach((p, i) => p.contest({ type: 'submit', payload: { px: px(i) } }));
  link.bridge.hostAction({ type: 'close' });
  while (link.bridge.contest.phase === 'review') link.bridge.hostAction({ type: 'next' });
  const seen = () => JSON.stringify([people.map(p => p.got.filter(m => m.type.startsWith('contest'))), link.view()]);
  assert.equal(link.view().phase, 'finale');
  assert.ok(!/Игрок|author|"team"/.test(seen()), 'до итога авторов и команд нет');
  link.bridge.hostAction({ type: 'next' });
  const { winner } = people[0].shared();
  const author = room.state.players.find(p => p.name === winner.authorName);
  assert.equal(winner.team, author.team);
  assert.equal(link.view().winner.team, author.team);
  assert.equal(JSON.stringify(room.state.teamResults), results);
  assert.deepEqual(room.state.votes, {});
  link.detach();
});

test('без команд у победителя только имя', () => {
  const room = openRoom();
  room.state.teamCount = 1;
  const people = crowd(room, 4);
  const { link } = start(room, 'pixel');
  people.forEach((p, i) => p.contest({ type: 'submit', payload: { px: px(i) } }));
  link.bridge.hostAction({ type: 'close' });
  while (link.bridge.contest.phase === 'review') link.bridge.hostAction({ type: 'next' });
  link.bridge.hostAction({ type: 'next' });
  for (const { winner } of [people[0].shared(), link.view()]) {
    assert.ok(winner.authorName);
    assert.equal('team' in winner, false);
  }
  link.detach();
});

test('три уровня: 8×8, 16×16 и угадайка (каждый рисует своё, угадывает чужое из 3 вариантов)', async () => {
  const room = openRoom();
  const people = crowd(room, 4);
  const finish = (link, grid) => {
    people.forEach((p, i) => assert.ok(p.contest({ type: 'submit', payload: { px: px(i, grid) } }).ok));
    link.bridge.hostAction({ type: 'close' });
    while (link.bridge.contest.phase === 'review') link.bridge.hostAction({ type: 'next' });
    link.bridge.hostAction({ type: 'next' });
    assert.equal(link.bridge.contest.phase, 'reveal');
  };
  const { link, time } = start(room, 'pixel');
  assert.ok(link.bridge.contest.config.topic < 8);
  assert.equal(link.bridge.contest.config.grid, 8);
  assert.equal(link.bridge.contest.config.collectMs, 60_000);
  finish(link, 8);
  assert.equal(link.hasNextLevel, true);

  await time.advance(1000);
  link.nextLevel();
  const second = connectContest(room, null, { clock: time.now, timers: time.timers });
  second.bridge.hostAction({ type: 'open' });
  const { config, phase } = second.bridge.contest;
  assert.equal(phase, 'collect');
  assert.ok(config.topic >= 8 && config.topic < 16);
  assert.equal(config.grid, 16);
  assert.equal(config.collectMs, 90_000);
  assert.equal(people[0].task().mine.length, 0, 'старый рисунок ушёл с пульта');
  finish(second, 16);
  assert.equal(second.hasNextLevel, true);

  await time.advance(1000);
  second.nextLevel();
  const third = connectContest(room, null, { clock: time.now, timers: time.timers });
  third.bridge.hostAction({ type: 'open' });
  const cfg3 = third.bridge.contest.config;
  assert.equal(cfg3.grid, 16);
  assert.equal(cfg3.review, 'guess');
  assert.equal(cfg3.collectMs, 90_000);
  for (const p of people) {
    const myTopic = p.task().topic;
    assert.ok(myTopic >= 16 && myTopic < 28, 'каждому выдано личное слово из 3-го уровня');
  }
  people.forEach((p, i) => assert.ok(p.contest({ type: 'submit', payload: { px: px(i, 16) } }).ok));
  assert.ok(third.bridge.hostAction({ type: 'close' }).ok);
  assert.equal(third.bridge.contest.phase, 'review');

  while (third.bridge.contest.phase === 'review') {
    for (const p of people) {
      const t = p.task().task;
      assert.ok(t?.entry && t.options.length === 3, 'чужой рисунок и 3 варианта');
      const entry = third.bridge.contest.entries.find(e => e.id === t.entry.id);
      assert.notEqual(entry.authorId, p.id, 'свой рисунок не подкидывают');
      const pick = p === people[0] ? entry.meta.topic : t.options[0];
      assert.ok(p.contest({ type: 'guess', topic: pick }).ok);
    }
  }
  assert.equal(third.bridge.contest.phase, 'reveal', 'после угадывания сразу итог без финала');
  assert.ok(third.bridge.contest.winner.votes >= 3, 'победитель набрал баллы за угадывание/авторство');
  assert.equal(third.hasNextLevel, false);
  assert.equal(room.state.history.filter(e => e.type === 'contest').length, 3);
  third.detach();
});

test('сброс игры убирает конкурс', () => {
  const room = openRoom();
  crowd(room, 2);
  const { link } = start(room, 'pixel');
  resetSession(room.state, true);
  assert.ok(!('contest' in room.publish()));
  link.detach();
});

test('нейтральная тема полная и без скобок-заглушек', () => {
  assert.deepEqual(validateTheme(theme), []);
  assert.equal(theme.pixel.prompts.length, 28);
  JSON.stringify(theme, (key, value) => {
    if (typeof value === 'string') assert.ok(!/[[\]]/.test(value), `${key}: ${value}`);
    return value;
  });
});

test('переиграть: та же тема, чистый холст, прежний победитель уходит из истории', () => {
  const room = openRoom();
  startPrologue(room.state);
  const people = crowd(room, 3);
  const { link, time } = start(room, 'pixel');
  people.forEach((p, i) => assert.ok(p.contest({ type: 'submit', payload: { px: px(i) } }).ok));
  while (link.bridge.contest.phase !== 'reveal') assert.ok(link.bridge.hostAction({ type: 'next' }).ok);
  assert.equal(room.state.history.length, 1);
  const { topic } = link.bridge.contest.config;

  link.restart();
  const again = connectContest(room, null, { clock: time.now, timers: time.timers });
  assert.equal(again.bridge.contest.phase, 'ready');
  assert.equal(room.last.contest.phase, 'ready', 'сцена занята, фильм ждёт');
  assert.equal(again.bridge.contest.config.topic, topic);
  assert.deepEqual(again.bridge.contest.entries, []);
  assert.equal(room.state.history.length, 0);

  again.bridge.hostAction({ type: 'open' });
  assert.deepEqual(people[0].task().mine, []);
  assert.ok(people[0].contest({ type: 'submit', payload: { px: px(5) } }).ok);
  again.end();
  assert.ok(!('contest' in room.publish()));
});

test('Оскар открывает холст на пультах один раз за сцену, включая перемотку', async () => {
  const { createPixelCue } = await import('../../shared/oscar-pixel.mjs');
  const cue = createPixelCue();
  const film = { project: { title: 'Новогодний Оскар Playbox' }, sceneId: 'NY-R8-STORY', isPlaying: true };
  assert.equal(cue(film, false, true), false);
  film.sceneId = 'NY-PERSONAL-8';
  assert.equal(cue({ ...film, isPlaying: false }, false, true), false);
  assert.equal(cue(film, false, true), true);
  const room = openRoom();
  startPrologue(room.state);
  const players = crowd(room, 3);
  const time = fakeTime(1000);
  const link = connectContest(room, 'pixel', { autoPixel: true, clock: time.now, timers: time.timers });
  assert.equal(room.last.contest.phase, 'collect');
  assert.equal(room.last.contest.endsAt, 61000);
  players.forEach((p, i) => assert.ok(p.contest({ type: 'submit', payload: { px: px(i) } }).ok));
  assert.equal(cue(film, true, true), false);
  link.end();
  film.sceneId = 'NY-R9-HAND';
  assert.equal(cue(film, false, true), false);
  film.sceneId = 'NY-R9-GAME';
  assert.equal(cue(film, false, true), false);
  film.sceneId = 'NY-R9-HAND';
  assert.equal(cue(film, false, true), true);
});
