// What the remote's badge says: online, restoring, waiting for the host; see net.mjs.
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

test('ведущий молча пропал, сервер жив: пульты ждут ведущего и не дёргают сервер', async () => {
  const { net, host, players } = await openGame(12);
  const before = net.clients.length;
  net.open('/host')[0].die();
  host.room.stopped = true;
  await net.advance(12_000);
  assert.ok(players.every(p => p.tab.link === 'waiting'));
  assert.equal(net.clients.length, before);
  await net.advance(60_000);
  const born = net.clients.slice(before).length;
  assert.ok(born <= players.length * 2, `подключений: ${born}`);
  assert.ok(players.every(p => p.tab.link === 'waiting'), 'подключение к серверу — ещё не связь с ведущим');
});

test('пульт различает три состояния', async () => {
  const { net, host, players: [a] } = await openGame(1);
  assert.equal(a.tab.link, 'online');
  net.refuse = true;
  a.tab.socket.kill();
  await net.advance(100);
  assert.equal(a.tab.link, 'restoring');
  net.refuse = false;
  await net.until('на связи', () => a.tab.link === 'online', 10_000);
  await host.close();
  await net.advance(500);
  assert.equal(a.tab.link, 'waiting');
});

test('оборвалась связь самого телефона: пульт не сваливает это на ведущего', async () => {
  const { net, host, players: [a] } = await openGame(1);
  ask(host);
  for (const press of [false, true]) {
    await net.advance(70_000);
    const old = a.tab.socket;
    old.die();
    a.tab.links.length = 0;
    if (press) a.ballot.choose('B');
    const took = await net.until('значок изменился', () => a.tab.links.length);
    assert.equal(a.tab.link, 'restoring');
    assert.ok(took <= (press ? 2_600 : 8_000), `${took} мс`);
    if (press) assert.equal(a.ballot.view().status, 'waiting');
    await net.until('новое подключение', () => a.tab.socket !== old);
    assert.deepEqual(a.tab.links, ['restoring']);
  }
});
