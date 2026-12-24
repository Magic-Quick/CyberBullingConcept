// «Войти здесь»: a player moves their own seat to another tab or phone.
import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openNet, openTab, openPlayer } from './net.mjs';
import { startPrologue, syncEmbeddedGame } from '../shared/engine.mjs';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

const count = (tab, code) => tab.resumed.filter(r => r.code === code).length;
async function signIn(net, tab, token = '', takeover = false) {
  const reply = tab.room.register('Иван', token, takeover);
  await net.advance(200);
  return reply;
}
async function openGame() {
  const net = openNet();
  const host = await openTab(net, { host: true });
  await net.until('ведущий в эфире', () => /LIVE/.test(host.badge.textContent));
  const old = await openPlayer(net, 'Иван');
  const anna = await openPlayer(net, 'Анна');
  const fresh = await openTab(net);
  await net.until('на связи', () => fresh.link === 'online');
  return { net, host, old, anna, fresh, state: host.room.state };
}

test('место переезжает с номером, очками и голосом; прежний пульт выходит и не возвращается', async () => {
  const { net, host, old, anna, fresh, state } = await openGame();
  startPrologue(state);
  syncEmbeddedGame(state, { active: true, key: 'q1', kind: 'choices', show: 'millionaire', question: 'Вопрос?', attemptSig: 'open:A,B',
    options: [{ id: 'A', label: 'а' }, { id: 'B', label: 'б' }] });
  host.room.publish();
  await net.advance(100);
  old.ballot.choose('A');
  await net.advance(300);
  const seat = state.players.find(p => p.id === old.id);
  Object.assign(seat, { correctVotes: 3, totalVotes: 5 });

  assert.equal((await signIn(net, fresh)).code, 'NAME_IN_USE', 'без кнопки место не отдаётся');
  const moved = await signIn(net, fresh, '', true);
  assert.ok(moved.ok);
  assert.equal(moved.player.id, old.id);
  assert.equal(moved.vote.answer, 'A');
  assert.equal(count(old.tab, 'TAKEN_OVER'), 1);
  assert.equal(count(anna.tab, 'TAKEN_OVER'), 0);

  // Its page forgets the seat, as play.mjs does through setPresencePlayerId('').
  old.tab.room.identity = null;
  old.tab.room.request({ type: 'vote', optionId: 'B', key: 'q1' });
  await net.advance(60_000);
  assert.equal(state.votes[old.id], 'A', 'прежний пульт больше не голосует');
  assert.equal(count(fresh, 'TAKEN_OVER'), 0);
  assert.equal(state.players.length, 2);
  assert.deepEqual([seat.number, seat.correctVotes, seat.totalVotes], [1, 3, 5]);
  assert.ok(host.room.online().has(old.id));
});

test('вторая вкладка того же браузера с тем же сохранённым входом', async () => {
  const { net, old, fresh } = await openGame();
  const { token } = old.tab.room.identity;
  assert.equal((await signIn(net, fresh, token)).code, 'NAME_IN_USE');
  const moved = await signIn(net, fresh, token, true);
  assert.deepEqual([moved.ok, moved.player.id, moved.token], [true, old.id, token]);
  assert.equal(count(old.tab, 'TAKEN_OVER'), 1);
});

test('прежний телефон спал: проснувшись, он не отбирает место обратно', async () => {
  const { net, host, old, fresh } = await openGame();
  old.tab.socket.die();
  await net.advance(1_000);
  assert.ok((await signIn(net, fresh, '', true)).ok);
  old.tab.fire('visibilitychange');
  await net.until('пульт узнал', () => old.tab.resumed.length > 0, 60_000);
  assert.equal(old.tab.resumed[0].code, 'NAME_IN_USE');
  assert.equal(count(fresh, 'TAKEN_OVER'), 0);
  assert.ok(host.room.online().has(old.id));
});

test('после обрыва новый пульт возвращается сам, но уже без права отбирать место', async () => {
  const { net, host, old, fresh, state } = await openGame();
  await signIn(net, fresh, '', true);
  old.tab.room.identity = null;
  fresh.socket.kill();
  await net.until('вернулся', () => fresh.resumed.some(r => r.ok), 30_000);
  assert.equal(state.players.length, 2);
  assert.ok(host.room.online().has(old.id));
});

test('отключённый ведущим не возвращается этой кнопкой с прежним входом', async () => {
  const { net, host, old, fresh } = await openGame();
  const { token } = old.tab.room.identity;
  host.room.kick(old.id);
  assert.equal((await signIn(net, fresh, token, true)).code, 'KICKED');
});
