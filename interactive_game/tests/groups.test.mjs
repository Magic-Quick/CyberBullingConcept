// «Лорд делит на группы»: the count, the state of the talk and what it must not touch.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  createInitialState, registerPlayer, setTeamCount, startPrologue, syncEmbeddedGame, submitVote, startCountdown, resetSession,
  resolveEmbeddedWhenReady, evaluateEmbeddedGame, groupsReady, showGroup, endGroups, buildPublicSnapshot, saveTeamResult, forgetQuestion,
} from '../shared/engine.mjs';

const payload = (change = {}) => ({ active: true, key: 'k1', gameId: 'NY-R1', kind: 'choices', attemptSig: 'open:A,B,C', question: 'Давно вы здесь?', groups: true,
  options: [{ id: 'A', label: 'Давно' }, { id: 'B', label: 'Недавно' }, { id: 'C', label: 'Не помню' }], ...change });
function party(count) {
  const state = createInitialState(), online = new Set();
  for (let i = 1; i <= count; i++) online.add(registerPlayer(state, 'Игрок ' + i, '', [], online).player.id);
  startPrologue(state);
  syncEmbeddedGame(state, payload());
  return { state, online, ids: [...online], snap: () => buildPublicSnapshot(state, online) };
}
const vote = (state, id, option) => assert.ok(submitVote(state, id, option).ok);

test('подсчёт готов, когда выбрали ведущий и все на связи', () => {
  const { state, online, ids, snap } = party(3);
  vote(state, ids[0], 'A'); vote(state, ids[1], 'B');
  assert.equal(groupsReady(snap()), false);
  online.delete(ids[2]);
  assert.equal(groupsReady(snap()), false, 'ждём ведущего');
  vote(state, 'host', 'C');
  assert.equal(groupsReady(snap()), true);
  online.clear();
  assert.equal(groupsReady(snap()), false, 'в пустой комнате считать нечего');
});

test('голоса сами по себе рубрику не закрывают: после перезагрузки фильм ещё не на месте', () => {
  const { state, online, ids } = party(2);
  for (const id of ['host', ...ids]) vote(state, id, 'A');
  assert.equal(resolveEmbeddedWhenReady(state, online).waiting, true);
  assert.equal(state.groups, null);
});

test('поровну: спора нет, у каждого своя группа, опоздавшие посчитаны', () => {
  const { state, online, ids, snap } = party(6);
  ids.slice(0, 2).forEach(id => vote(state, id, 'A'));
  ids.slice(2, 4).forEach(id => vote(state, id, 'C'));
  online.delete(ids[5]); // left without a vote: nobody waits for them
  assert.ok(startCountdown(state, 5).ok);
  assert.ok(evaluateEmbeddedGame(state, online).ok);
  assert.equal(state.embeddedGame.tieBreak, null);
  assert.equal(state.countdown.active, false);
  assert.deepEqual(snap().groups.members, { A: ids.slice(0, 2), B: [], C: ids.slice(2, 4) });
  assert.equal(snap().groups.late, 1);
  assert.equal(submitVote(state, ids[4], 'A').code, 'CLOSED');
  assert.equal(evaluateEmbeddedGame(state, online).ok, false, 'второй подсчёт ничего не меняет');
});

test('отсчёт закрывает и без ведущего, его голос считается; никто не выбрал — группы пустые', () => {
  const one = party(1);
  vote(one.state, 'host', 'B'); vote(one.state, one.ids[0], 'B');
  evaluateEmbeddedGame(one.state, one.online);
  assert.deepEqual(one.state.groups.members.B, ['host', one.ids[0]]);
  const none = party(2);
  evaluateEmbeddedGame(none.state, none.online);
  assert.deepEqual(none.state.groups.members, { A: [], B: [], C: [] });
  assert.equal(none.state.groups.late, 2);
});

test('прозвище попадает на пульты, только когда Лорд дошёл до группы', () => {
  const { state, online, ids, snap } = party(2);
  vote(state, ids[0], 'A'); vote(state, ids[1], 'B');
  assert.equal('groups' in snap(), false);
  evaluateEmbeddedGame(state, online);
  syncEmbeddedGame(state, { active: false }); // the film speaks
  assert.deepEqual(snap().groups.shown, {});
  assert.equal(showGroup(state, { id: 'D', nickname: 'x' }).ok, false);
  assert.ok(showGroup(state, { id: 'A', nickname: 'старожилы' }).ok);
  assert.deepEqual([snap().groups.current, snap().groups.shown], ['A', { A: 'старожилы' }]);
  // The host page is reloaded in the middle: the state is what sessionStorage keeps.
  const back = JSON.parse(JSON.stringify(state));
  syncEmbeddedGame(back, payload({ key: 'k2' }));
  assert.equal(back.groups.current, 'A', 'тот же вопрос продолжает рассказ');
  syncEmbeddedGame(back, payload({ key: 'k3', gameId: 'NY-R2' }));
  assert.equal(back.groups, null, 'другой вопрос — рассказ окончен');
  assert.ok(endGroups(state).ok);
  assert.equal('groups' in snap(), false);
  assert.equal(showGroup(state, { id: 'A' }).ok, false);
});

test('рубрика не трогает счёт, начало и сброс игры её убирают, повтор начинается с нуля', () => {
  const { state, online, ids, snap } = party(2);
  setTeamCount(state, 2);
  state.teamResults = { q: [{ correct: 1, total: 1, points: 100 }] };
  const before = JSON.stringify(state.teamResults);
  vote(state, ids[0], 'A');
  evaluateEmbeddedGame(state, online); showGroup(state, { id: 'A', nickname: '' }); endGroups(state);
  syncEmbeddedGame(state, { active: false });
  syncEmbeddedGame(state, payload({ key: 'k2' }));
  assert.deepEqual(state.votes, {});
  assert.equal(state.embeddedGame.resolvedOptionId, null);
  assert.equal(JSON.stringify(state.teamResults), before);
  evaluateEmbeddedGame(state, online);
  startPrologue(state);
  assert.equal(state.groups, null);
  state.groups = { gameId: 'x' };
  resetSession(state, true);
  assert.equal(state.groups, null);
  assert.equal('groups' in snap(), false);
});

test('обычный вопрос не меняется: никаких следов рубрики в снимке', () => {
  const { state, online, ids, snap } = party(2);
  syncEmbeddedGame(state, { active: false });
  syncEmbeddedGame(state, payload({ key: 'k9', groups: undefined }));
  assert.equal('groups' in state.embeddedGame, false);
  ids.forEach(id => vote(state, id, 'A'));
  assert.equal(evaluateEmbeddedGame(state, online).waiting, true, 'ждём голос ведущего');
  vote(state, 'host', 'A');
  assert.equal(resolveEmbeddedWhenReady(state, online).chosenOptionId, 'A');
  assert.equal('groups' in snap(), false);
});

test('«Вперёд» и «Назад» у вопроса: группы, очки и запись в истории сняты, другие вопросы целы', () => {
  const { state, online, ids } = party(2);
  vote(state, ids[0], 'A');
  evaluateEmbeddedGame(state, online);
  saveTeamResult(state, { question: 'первый', score: [{ correct: 1, total: 2, points: 50 }] });
  saveTeamResult(state, { question: 'второй', score: [{ correct: 2, total: 2, points: 100 }] });
  assert.ok(forgetQuestion(state, { gameId: 'NY-R2', question: 'второй' }).ok);
  assert.equal(state.groups.gameId, 'NY-R1');
  assert.equal(state.history.length, 1);
  assert.deepEqual(Object.keys(state.teamResults), ['первый']);
  assert.ok(forgetQuestion(state, { gameId: 'NY-R1', question: 'первый' }).ok);
  assert.deepEqual([state.groups, state.history, state.teamResults], [null, [], {}]);
  // The same question opens anew and takes votes again.
  syncEmbeddedGame(state, payload({ key: 'k2' }));
  vote(state, ids[0], 'B');
  assert.deepEqual(state.votes, { [ids[0]]: 'B' });
});

test('ведущий завершает голосование досрочно: решают уже отданные голоса', () => {
  const game = { active: true, key: 'q', gameId: 'NY-R21', kind: 'choices', show: 'millionaire', question: '?', attemptSig: 'open:A,B',
    options: ['A', 'B'].map(id => ({ id, label: id })) };
  const { state, online, ids } = party(4);
  syncEmbeddedGame(state, game);
  assert.equal(evaluateEmbeddedGame(state, online, true).ok, false, 'без голосов решать нечего');
  assert.equal(state.embeddedGame.tieBreak, null);
  submitVote(state, ids[0], 'B');
  assert.equal(evaluateEmbeddedGame(state, online).waiting, true, 'без команды ведущего ждём остальных');
  assert.ok(startCountdown(state, 5).ok);
  assert.equal(evaluateEmbeddedGame(state, online, true).chosenOptionId, 'B');
  assert.equal(state.countdown.active, false);
  assert.equal(submitVote(state, ids[1], 'A').code, 'CLOSED');

  syncEmbeddedGame(state, { ...game, key: 'q2' });
  submitVote(state, ids[0], 'A'); submitVote(state, ids[1], 'B');
  assert.equal(evaluateEmbeddedGame(state, online, true).tieBreak, true, 'поровну — слово ведущего');
});
