import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState, registerPlayer, startPrologue, syncEmbeddedGame, submitVote,
  buildPublicSnapshot, resetSession, setTeamCount, shuffleTeams, moveToTeam, saveTeamResult,
} from '../shared/engine.mjs';
import { DEFAULT_TEAM_COUNT, NO_TEAMS, recordTeams, teamOf, teamTotals, winners } from '../shared/teams.mjs';

const CHOICE = { kind: 'choice', question: 'Кличка?', options: [{ id: 'A' }, { id: 'B', correct: true }, { id: 'C' }] };
const WORD = { kind: 'word', question: 'Слово?', answer: 'КУКЛОДИНГ' };
const FREE = { kind: 'free', question: 'Сервис?', answer: 'Госуслуги', acceptedAnswers: ['Гос услуги', 'gosuslugi.ru'] };

function crowd(count, teamCount = 2) {
  const state = createInitialState();
  setTeamCount(state, teamCount);
  const online = new Set();
  for (let i = 1; i <= count; i++) join(state, online, 'Игрок ' + i);
  return { state, online };
}
function join(state, online, name) {
  const result = registerPlayer(state, name, '', [], online);
  assert.ok(result.ok, result.error);
  online.add(result.player.id);
  return state.players.find(p => p.id === result.player.id);
}
const sizes = (state, online = null) => Array.from({ length: state.teamCount },
  (_, team) => state.players.filter(p => p.team === team && (!online || online.has(p.id))).length);
const spread = list => Math.max(...list) - Math.min(...list);

function ask(state, game, run = '1') {
  const choices = game.kind === 'choice';
  const key = game.question + run;
  syncEmbeddedGame(state, { active: true, key, question: game.question, attemptSig: choices ? 'open:A,B,C' : 'input',
    kind: choices ? 'choices' : 'input', show: { choice: 'millionaire', word: 'pole_chudes', free: 'chgk' }[game.kind],
    options: choices ? game.options.map(o => ({ id: o.id, label: o.id })) : [] });
  return (player, text) => {
    const result = submitVote(state, player.id, choices ? text : { key, text });
    assert.ok(result.ok, result.error);
  };
}
function finish(state, online, game, round = { game }, final = true) {
  const record = recordTeams({ round, result: { final } }, buildPublicSnapshot(state, online));
  if (record) saveTeamResult(state, record);
  return record?.score;
}
// Two teams of the given sizes with the film running.
function match(a, b) {
  const { state, online } = crowd(a + b);
  state.players.forEach((p, i) => { p.team = i < a ? 0 : 1; });
  startPrologue(state);
  return { state, online, one: state.players.slice(0, a), two: state.players.slice(a) };
}

for (const count of [1, 2, 7, 40]) test(`раскладка поровну: ${count} чел.`, () => {
  for (const teams of [2, 3, 4]) {
    const { state } = crowd(count, teams);
    assert.equal(sizes(state).reduce((a, b) => a + b), count);
    assert.ok(spread(sizes(state)) <= 1);
    assert.ok(shuffleTeams(state).ok);
    assert.ok(spread(sizes(state)) <= 1);
  }
});

test('смена числа команд раскладывает заново, а после старта запрещена', () => {
  const { state, online } = crowd(14);
  // Half of team 0 has left: both online and total sizes must come out even.
  state.players.filter(p => p.team === 0).slice(0, 4).forEach(p => online.delete(p.id));
  assert.ok(setTeamCount(state, 4, online).ok);
  assert.ok(spread(sizes(state)) <= 1);
  assert.ok(spread(sizes(state, online)) <= 1);
  assert.equal(setTeamCount(state, 5).ok, false);
  startPrologue(state);
  const before = state.players.map(p => p.team);
  assert.equal(setTeamCount(state, 2).ok, false);
  assert.equal(shuffleTeams(state).ok, false);
  assert.deepEqual(state.players.map(p => p.team), before);
});

test('опоздавший идёт в команду, где меньше людей онлайн', () => {
  const { state, online } = crowd(6);
  startPrologue(state);
  const before = state.players.map(p => p.team);
  state.players.filter(p => p.team === 1).slice(0, 2).forEach(p => online.delete(p.id));
  assert.equal(join(state, online, 'Опоздавший').team, 1);
  assert.deepEqual(state.players.slice(0, 6).map(p => p.team), before);
});

test('вернувшийся остаётся в своей команде, перенос руками работает после старта', () => {
  const { state, online } = crowd(4);
  startPrologue(state);
  const player = state.players[0];
  assert.ok(moveToTeam(state, player.id, 1).ok);
  assert.equal(moveToTeam(state, player.id, 2).ok, false);
  online.delete(player.id);
  const back = registerPlayer(state, player.name, player.token, [], online);
  assert.equal(back.player.team, 1);
  assert.equal(buildPublicSnapshot(state, online).players[0].team, 1);
});

test('choice: последний голос первого подсчёта, 5 из 8 — 63 очка', () => {
  const { state, online, one, two } = match(8, 2);
  const vote = ask(state, CHOICE);
  one.forEach((p, i) => vote(p, i < 5 ? 'B' : 'A'));
  vote(two[0], 'B'); vote(two[0], 'C'); // changed their mind
  assert.deepEqual(finish(state, online, CHOICE), [
    { correct: 5, total: 8, points: 63 }, { correct: 0, total: 2, points: 0 }]);
});

test('choice: повтор после вычеркнутого варианта не считается', () => {
  const { state, online, one, two } = match(1, 1);
  const round = { game: CHOICE };
  let vote = ask(state, CHOICE);
  vote(one[0], 'A'); vote(two[0], 'B');
  assert.equal(finish(state, online, CHOICE, round, false), undefined);
  assert.deepEqual(state.teamResults, {});
  syncEmbeddedGame(state, { active: false });
  vote = ask(state, CHOICE);
  vote(one[0], 'B'); vote(two[0], 'B');
  assert.deepEqual(finish(state, online, CHOICE, round).map(t => t.correct), [0, 1]);
});

test('word: только слово целиком, версия переживает промежуточный ход', () => {
  const { state, online, one, two } = match(2, 2);
  let say = ask(state, WORD);
  say(one[0], 'куклодинг'); say(one[1], 'К'); say(two[0], 'КУКЛОВОД');
  syncEmbeddedGame(state, { active: false }); // film reacts to a repeated letter
  say = ask(state, WORD);
  say(one[0], 'Г');
  assert.deepEqual(finish(state, online, WORD).map(t => t.correct), [1, 0]);
});

test('free: засчитывается любая версия и допустимый вариант', () => {
  const { state, online, one, two } = match(2, 1);
  const say = ask(state, FREE);
  say(one[0], 'ГОСУСЛУГИ!'); say(one[0], 'Почта'); say(one[1], 'Налоговая'); say(two[0], 'Gosuslugi.ru');
  assert.deepEqual(finish(state, online, FREE).map(t => t.points), [50, 100]);
});

test('знаменатель: онлайн или ответил, остальные не в счёт', () => {
  const { state, online, one } = match(4, 1);
  const say = ask(state, FREE);
  say(one[0], 'Госуслуги');
  online.delete(one[0].id); // answered, then lost connection
  online.delete(one[1].id); // left before the question
  assert.deepEqual(finish(state, online, FREE)[0], { correct: 1, total: 3, points: 33 });
});

test('переигровка заменяет результат вопроса, вопросы суммируются', () => {
  const { state, online, one, two } = match(1, 1);
  ask(state, CHOICE)(one[0], 'B');
  finish(state, online, CHOICE);
  ask(state, FREE)(one[0], 'Госуслуги');
  finish(state, online, FREE);
  assert.deepEqual(teamTotals(state.teamResults, 2), [200, 0]);
  ask(state, CHOICE, '2')(two[0], 'B');
  finish(state, online, CHOICE);
  assert.deepEqual(teamTotals(state.teamResults, 2), [100, 100]);
});

test('новая игра начинается с общего счёта', () => {
  assert.equal(DEFAULT_TEAM_COUNT, NO_TEAMS);
  assert.equal(createInitialState().teamCount, NO_TEAMS);
});

test('без команд: один общий результат, команды нигде не видно', () => {
  const { state, online } = crowd(10, NO_TEAMS);
  assert.deepEqual(new Set(state.players.map(p => p.team)), new Set([0]));
  assert.equal(teamOf(state.players[0], state.teamCount), undefined);
  assert.equal(teamOf(state.players[0], 2).name, 'Мандарины');
  startPrologue(state);
  const vote = ask(state, CHOICE);
  state.players.slice(0, 7).forEach(p => vote(p, 'B'));
  state.players.slice(7, 9).forEach(p => vote(p, 'A'));
  assert.deepEqual(finish(state, online, CHOICE), [{ correct: 7, total: 10, points: 70 }]);
  assert.equal(join(state, online, 'Опоздавший').team, 0);
  const back = state.players[3];
  online.delete(back.id);
  assert.equal(registerPlayer(state, back.name, back.token, [], online).player.team, 0);
  assert.equal(buildPublicSnapshot(state, online).teamCount, NO_TEAMS);
  resetSession(state, true);
  assert.equal(state.teamCount, NO_TEAMS);
});

test('без команд и обратно: все снова поровну', () => {
  const { state } = crowd(9, 3);
  assert.ok(setTeamCount(state, NO_TEAMS).ok);
  assert.deepEqual(sizes(state), [9]);
  assert.ok(setTeamCount(state, 4).ok);
  assert.ok(spread(sizes(state)) <= 1);
  assert.equal(setTeamCount(state, 0).ok, false);
});

test('победитель, равенство и пустая команда', () => {
  const row = (...points) => points.map(p => ({ correct: 0, total: p === null ? 0 : 1, points: p ?? 0 }));
  assert.deepEqual(winners({ q: row(50, 100) }, 2), [1]);
  assert.deepEqual(winners({ q: row(50, 100), w: row(50, 0) }, 2), [0, 1]);
  assert.deepEqual(winners({ q: row(0, 0, null) }, 3), [0, 1]);
});

test('сохранение и сброс раундов', () => {
  const { state, online, one } = match(2, 1);
  ask(state, CHOICE)(one[0], 'B');
  finish(state, online, CHOICE);
  const restored = JSON.parse(JSON.stringify(state));
  assert.deepEqual(buildPublicSnapshot(restored, online).teamResults, state.teamResults);
  const teams = restored.players.map(p => p.team);
  resetSession(restored, true);
  assert.deepEqual(restored.teamResults, {});
  assert.equal(restored.teamCount, 2);
  assert.deepEqual(restored.players.map(p => p.team), teams);
});
