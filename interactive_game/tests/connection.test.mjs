// Breaks and returns through the real relay code; see net.mjs.
import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openNet, openTab, openPlayer } from './net.mjs';
import { startPrologue, syncEmbeddedGame } from '../shared/engine.mjs';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

async function openGame(count, options) {
  const net = openNet(options);
  const host = await openTab(net, { host: true });
  await net.until('ведущий в эфире', () => /LIVE/.test(host.badge.textContent));
  const players = [];
  for (let i = 1; i <= count; i++) players.push(await openPlayer(net, `Игрок ${i}`));
  return { net, host, players, state: host.room.state };
}
function ask(host, key = 'q1') {
  if (host.room.state.phase !== 'prologue') startPrologue(host.room.state);
  syncEmbeddedGame(host.room.state, { active: true, key, kind: 'choices', show: 'millionaire', question: 'Вопрос?', attemptSig: 'open:A,B',
    options: [{ id: 'A', label: 'а' }, { id: 'B', label: 'б' }] });
  host.room.publish();
}
const isOnline = (host, player) => host.room.online().has(player.id);

test('сеть телефона сменилась, игрок голосует: голос доходит сам меньше чем за 10 с', async () => {
  const { net, host, players: [a, b], state } = await openGame(2);
  ask(host);
  await net.advance(5_000);
  a.tab.socket.die();
  a.ballot.choose('B');
  assert.equal(a.ballot.view().status, 'sending');
  const took = await net.until('голос у ведущего', () => state.votes[a.id] === 'B');
  await net.advance(100);
  assert.ok(took < 10_000, `${took} мс`);
  assert.equal(a.ballot.view().status, 'accepted');
  assert.deepEqual(state.votes, { [a.id]: 'B' });
  assert.equal(state.players.length, 2);
  assert.ok(a.tab.resumed.every(r => r.ok), 'место не пришлось делить со своей же старой связью');
  assert.ok(isOnline(host, b));
});

test('телефон разблокировали, сокет закрыла система: связь сразу, без паузы', async () => {
  const { net, host, players: [a] } = await openGame(1);
  a.tab.socket.kill();
  a.tab.fire('visibilitychange');
  const took = await net.until('возврат', () => a.tab.link === 'online' && isOnline(host, a));
  assert.ok(took < 500, `${took} мс`);
});

test('сеть сменилась и телефон об этом сообщил: возврат за 3–4 с', async () => {
  const { net, host, players: [a] } = await openGame(1);
  const old = a.tab.socket;
  old.die();
  a.tab.fire('online');
  const took = await net.until('возврат', () => a.tab.socket !== old && a.tab.link === 'online' && isOnline(host, a));
  assert.ok(took < 4_000, `${took} мс`);
});

test('связь умерла молча, игрок ничего не нажимал: возврат до 10 с', async () => {
  const { net, host, players: [a] } = await openGame(1);
  for (const wait of [70_000, 71_300, 72_900]) {
    await net.advance(wait);
    const old = a.tab.socket;
    old.die();
    const took = await net.until('возврат', () => a.tab.socket !== old && a.tab.link === 'online' && isOnline(host, a));
    assert.ok(took <= 10_000, `${took} мс`);
  }
});

test('медленная, но живая сеть: пульт не переподключается', async () => {
  const { net, host, players: [a] } = await openGame(1);
  net.slow(1_500);
  const before = net.clients.length;
  for (let i = 0; i < 12; i++) { await net.advance(10_000); a.tab.fire('visibilitychange'); }
  assert.ok(net.clients.length - before <= 2, `подключений: ${net.clients.length - before}`);
  assert.ok(isOnline(host, a));
});

test('сеть то и дело пропадает: паузы между попытками растут', async () => {
  const { net, players: [a] } = await openGame(1);
  const before = net.clients.length;
  for (let i = 0; i < 1_200; i++) { if (a.tab.socket) a.tab.socket.die(); await net.advance(100); }
  assert.ok(net.clients.length - before <= 14, `подключений за 2 минуты: ${net.clients.length - before}`);
});

test('сервер перезапустился: пульты возвращаются все, но не разом', async () => {
  const { net, host, players } = await openGame(30);
  const at = [];
  const seen = net.clients.length;
  [...net.clients].filter(c => c.readyState === 1 && c.path === '/play').forEach(c => c.kill());
  let known = seen;
  await net.until('все вернулись', () => {
    for (; known < net.clients.length; known++) at.push(Date.now());
    return players.every(p => isOnline(host, p) && p.tab.link === 'online');
  }, 5_000);
  const busiest = Math.max(...at.map(t => at.filter(x => x >= t && x < t + 100).length));
  assert.ok(busiest <= 10, `за 100 мс подключились ${busiest} из 30`);
});

test('ответа на повторный вход нет: игрока не выбрасывает на экран регистрации', async () => {
  const { net, host, players: [a] } = await openGame(1);
  net.open('/host')[0].die();
  host.room.stopped = true;
  a.tab.socket.kill();
  await net.advance(45_000);
  assert.deepEqual(a.tab.resumed, []);
});

test('второй пульт с тем же именем по-прежнему не занимает место первого', async () => {
  const { net, host, players: [a] } = await openGame(1);
  const twin = await openTab(net, { storage: new Map(a.tab.storage) });
  await net.until('на связи', () => twin.link === 'online');
  const { token } = host.room.state.players[0];
  const reply = twin.room.register(a.name, token);
  await net.advance(200);
  assert.equal((await reply).code, 'NAME_IN_USE');
  assert.ok(isOnline(host, a));
});
