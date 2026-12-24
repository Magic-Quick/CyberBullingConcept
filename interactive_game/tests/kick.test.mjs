// The host disconnects a remote that has signed in under somebody else's name.
import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openNet, openTab, openPlayer } from './net.mjs';
import { startPrologue, syncEmbeddedGame } from '../shared/engine.mjs';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

async function openGame(...names) {
  const net = openNet();
  const host = await openTab(net, { host: true });
  await net.until('ведущий в эфире', () => /LIVE/.test(host.badge.textContent));
  const players = [];
  for (const name of names) players.push(await openPlayer(net, name));
  return { net, host, players, state: host.room.state };
}
const names = state => state.players.map(p => p.name);
const kicked = tab => tab.resumed.filter(r => r.code === 'KICKED').length;
async function signIn(net, tab, name, token = '') {
  const reply = tab.room.register(name, token);
  await net.advance(200);
  return reply;
}

test('отключённый пульт узнаёт об этом и сам не возвращается, остальные и их голоса на месте', async () => {
  const { net, host, players: [joker, anna, oleg], state } = await openGame('Иван', 'Анна', 'Олег');
  startPrologue(state);
  syncEmbeddedGame(state, { active: true, key: 'q1', kind: 'choices', show: 'millionaire', question: 'Вопрос?', attemptSig: 'open:A,B',
    options: [{ id: 'A', label: 'а' }, { id: 'B', label: 'б' }] });
  host.room.publish();
  await net.advance(100);
  joker.ballot.choose('A');
  anna.ballot.choose('B');
  await net.advance(300);
  const sockets = net.clients.length;
  assert.equal(host.room.kick(joker.id).ok, true);
  await net.advance(300);
  assert.equal(kicked(joker.tab), 1);
  assert.ok(!host.room.online().has(joker.id), 'место не числится занятым');
  await net.advance(60_000);
  assert.deepEqual(names(state), ['Анна', 'Олег']);
  assert.deepEqual(state.votes, { [anna.id]: 'B' });
  assert.equal(net.clients.length, sockets, 'никто не переподключался');
  assert.ok([anna, oleg].every(p => p.tab.link === 'online' && host.room.online().has(p.id)));
  assert.equal(kicked(anna.tab) + kicked(oleg.tab), 0);
});

test('имя свободно сразу: настоящий человек входит под ним, шутник входит под своим', async () => {
  const { net, host, players: [joker], state } = await openGame('Иван');
  const real = await openTab(net);
  await net.until('на связи', () => real.link === 'online');
  assert.equal((await signIn(net, real, 'Иван')).code, 'NAME_IN_USE');
  host.room.kick(joker.id);
  const seat = await signIn(net, real, 'Иван');
  assert.ok(seat.ok);
  assert.notEqual(seat.player.id, joker.id);
  assert.ok((await signIn(net, joker.tab, 'Пётр')).ok);
  assert.deepEqual(names(state), ['Иван', 'Пётр']);
});

test('телефон спал, пока его отключали: проснувшись, он не входит обратно', async () => {
  const { net, host, players: [joker], state } = await openGame('Иван');
  joker.tab.socket.die();
  await net.advance(1_000);
  host.room.kick(joker.id);
  joker.tab.fire('visibilitychange');
  await net.until('пульт узнал', () => kicked(joker.tab) > 0, 20_000);
  await net.advance(20_000);
  assert.deepEqual(names(state), []);
});

test('перезагрузка пульта с сохранённым входом не возвращает его, даже если ведущий тоже обновил страницу', async () => {
  const { net, host, players: [joker] } = await openGame('Иван');
  const { token } = joker.tab.room.identity;
  joker.tab.room.identity = null;
  host.room.kick(joker.id);
  await joker.tab.close();
  await host.close();
  const again = await openTab(net, { host: true, storage: host.storage });
  const phone = await openTab(net);
  await net.until('на связи', () => phone.link === 'online');
  assert.equal((await signIn(net, phone, 'Иван', token)).code, 'KICKED');
  assert.deepEqual(names(again.room.state), []);
});

test('отключили, пока ведущий сам был без связи: место не держится за отключённым', async () => {
  const { net, host, players: [joker, anna] } = await openGame('Иван', 'Анна');
  net.refuse = true;
  net.open('/host')[0].die();
  await net.until('обрыв замечен', () => !/LIVE/.test(host.badge.textContent));
  host.room.kick(joker.id);
  assert.deepEqual([...host.room.online()], [anna.id]);
  net.refuse = false;
  await net.until('пульт узнал', () => kicked(joker.tab) > 0, 30_000);
  assert.deepEqual(names(host.room.state), ['Анна']);
});
