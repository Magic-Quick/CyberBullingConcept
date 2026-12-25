// The host's connection breaks and comes back; the game lives in the host's tab.
import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openNet, openTab, openPlayer } from './net.mjs';
import { startPrologue, syncEmbeddedGame, submitVote, resolveEmbeddedWhenReady } from '../shared/engine.mjs';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

const live = host => /LIVE/.test(host.badge.textContent);
async function openGame(count, options) {
  const net = openNet(options);
  const host = await openTab(net, { host: true });
  await net.until('ведущий в эфире', () => live(host));
  const players = [];
  for (let i = 1; i <= count; i++) players.push(await openPlayer(net, `Игрок ${i}`));
  return { net, host, players, state: host.room.state };
}
function ask(host) {
  startPrologue(host.room.state);
  syncEmbeddedGame(host.room.state, { active: true, key: 'q1', kind: 'choices', show: 'millionaire', question: 'Вопрос?', attemptSig: 'open:A,B',
    options: [{ id: 'A', label: 'а' }, { id: 'B', label: 'б' }] });
  host.room.publish();
}
function hostVotes(host, optionId) {
  submitVote(host.room.state, 'host', optionId);
  resolveEmbeddedWhenReady(host.room.state, host.room.online());
  host.room.publish();
}

test('у ведущего сменилась сеть: обрыв замечен и игра вернулась до 15 с', async () => {
  const { net, host, players } = await openGame(5);
  await net.advance(3_700);
  net.open('/host')[0].die();
  const noticed = await net.until('замечен обрыв', () => !live(host));
  const back = noticed + await net.until('вернулся', () => live(host) && players.every(p => p.tab.link === 'online' && host.room.online().has(p.id)));
  assert.ok(back <= 15_000, `замечен через ${noticed} мс, вернулся через ${back} мс`);
});

test('ведущий один в лобби: обрыв тоже замечен до 15 с', async () => {
  const { net, host } = await openGame(0);
  await net.advance(31_000);
  net.open('/host')[0].die();
  const noticed = await net.until('замечен обрыв', () => !live(host));
  const back = noticed + await net.until('вернулся', () => live(host));
  assert.ok(back <= 15_000, `${back} мс`);
});

test('ведущий пропал на 20 с посреди вопроса: голоса на месте, вопрос закрылся один раз', async () => {
  const { net, host, players, state } = await openGame(30);
  let closed = 0, was = null;
  const emit = host.room.transport.emit;
  host.room.transport.emit = snap => { emit(snap); const now = snap.embeddedGame?.resolvedOptionId ?? null; if (now && !was) closed += 1; was = now; };
  ask(host);
  await net.advance(300);
  players.slice(0, 10).forEach(p => p.ballot.choose('B'));
  await net.advance(300);
  net.refuse = true;
  net.open('/host')[0].die();
  await net.advance(1_000);
  hostVotes(host, 'B');
  players.slice(10, 20).forEach(p => p.ballot.choose('B'));
  await net.advance(19_000);
  assert.equal(state.embeddedGame.resolvedOptionId, null, 'пока ведущий без связи, вопрос ждёт остальных');
  net.refuse = false;
  await net.until('все на связи', () => live(host) && players.every(p => p.tab.link === 'online'), 15_000);
  await net.advance(3_000);
  assert.equal(Object.keys(state.votes).length, 21);
  assert.ok(players.slice(0, 20).every(p => p.ballot.view().status === 'accepted'));
  assert.equal(closed, 0);
  players.slice(20).forEach(p => p.ballot.choose('A'));
  await net.advance(1_000);
  assert.equal(state.embeddedGame.resolvedOptionId, 'B');
  assert.equal(closed, 1);
  assert.equal(state.players.length, 30);
});

test('кто не вернулся вслед за ведущим, вопрос не держит', async () => {
  const { net, host, players: [a, b], state } = await openGame(2);
  ask(host);
  hostVotes(host, 'B');
  await net.advance(200);
  a.ballot.choose('B');
  await net.advance(200);
  net.open('/host')[0].die();
  await b.tab.close();
  await net.until('вопрос закрылся', () => state.embeddedGame.resolvedOptionId === 'B', 40_000);
});

test('другая вкладка и другой человек получают 4001, игра у первого не прерывается', async () => {
  const { net, host, players: [a] } = await openGame(1);
  const [socket] = net.open('/host');
  const other = await openTab(net, { host: true });
  const copy = await openTab(net, { host: true, storage: new Map(host.storage) });   // "Duplicate tab" copies sessionStorage
  await net.advance(30_000);
  for (const tab of [other, copy]) assert.match(tab.badge.textContent, /уже подключён/);
  assert.equal(net.open('/host')[0], socket);
  assert.ok(live(host) && a.tab.link === 'online');
});

test('вкладку закрыли: её место занимает ждавшая вкладка', async () => {
  const { net, host } = await openGame(0);
  const other = await openTab(net, { host: true });
  await host.close();
  await net.until('вторая вкладка в эфире', () => live(other), 6_000);
});

test('ведущий обновил страницу на мёртвой сети: новая страница вытесняет старую связь', async () => {
  const { net, host, players: [a] } = await openGame(1);
  net.open('/host')[0].die();
  await host.close();
  const again = await openTab(net, { host: true, storage: host.storage });
  const took = await net.until('в эфире', () => live(again) && again.room.online().has(a.id));
  assert.ok(took < 2_000, `${took} мс`);
});

test('две вкладки с одним идентификатором не выбивают друг друга по кругу', async () => {
  const { net, host } = await openGame(0);
  const twin = await openTab(net, { host: true, storage: new Map([['plbx_live_tab_v1', host.room.tab]]) });
  await net.until('вторая в эфире', () => live(twin));
  const before = net.clients.length;
  await net.advance(60_000);
  assert.equal(net.clients.length, before);
  assert.match(host.badge.textContent, /другой вкладке/);
  assert.ok(live(twin));
});

test('страница без идентификатора на новом сервере: прежние правила', async () => {
  const net = openNet();
  const open = path => { const s = new WebSocket('wss://relay' + path); s.got = []; s.onmessage = e => s.got.push(JSON.parse(e.data)); s.onclose = e => { s.code = e.code; }; return s; };
  const first = open('/host'), second = open('/host'), third = open('/host?tab=x'), player = open('/play');
  await net.advance(200);
  assert.deepEqual([first.got[0], second.code, third.code], [{ type: 'ready', broadcast: true }, 4001, 4001]);
  assert.equal(first.got[1].type, 'join');
  first.close();
  await net.advance(200);
  assert.deepEqual(player.got.map(m => m.type), ['ready', 'waiting']);
  const fourth = open('/host');
  await net.advance(200);
  assert.equal(fourth.got[0].type, 'ready');
});

test('новая страница на прежнем сервере: ждёт, пока сервер отпустит старую связь, и возвращается', async () => {
  const { net, host, players: [a] } = await openGame(1, { ignoreTab: true });
  ask(host);
  await net.advance(100);
  const [dead] = net.open('/host');
  dead.die();
  await net.advance(20_000);
  assert.ok(!live(host));
  assert.equal(a.tab.link, 'waiting');
  a.ballot.choose('B');
  await net.advance(1_000);
  assert.equal(a.ballot.view().status, 'waiting');
  dead.dead = false; dead.kill();               // the server gives up on the dead socket
  await net.until('в эфире', () => live(host) && host.room.online().has(a.id), 6_000);
  await net.advance(3_000);
  assert.deepEqual(host.room.state.votes, { [a.id]: 'B' });
});

// A page opened before the marker existed: a tab forgotten since another day.
function openForgotten(net) {
  const socket = new WebSocket('wss://relay/host?tab=forgotten');
  socket.got = [];
  socket.onmessage = event => socket.got.push(JSON.parse(event.data));
  socket.onclose = event => { socket.code = event.code; };
  return socket;
}

test('забытая вкладка со старой страницей уступает комнату новой, пульты переходят к новой', async () => {
  const net = openNet();
  const forgotten = openForgotten(net);
  await net.advance(100);
  assert.equal(forgotten.got[0].type, 'ready');
  const remote = await openTab(net);
  await net.advance(200);
  const host = await openTab(net, { host: true });
  const took = await net.until('новая в эфире', () => live(host));
  assert.ok(took < 1_000, `${took} мс`);
  await net.advance(200);
  assert.equal(forgotten.code, 4003, 'после 4003 старая страница больше не подключается');
  await net.until('пульт у новой', () => remote.link === 'online' && host.room.links.size === 1);
});

test('забытая вкладка не может забрать комнату у новой страницы', async () => {
  const { net, host, players: [a] } = await openGame(1);
  const forgotten = openForgotten(net);
  await net.advance(1_000);
  assert.equal(forgotten.code, 4001);
  assert.ok(live(host) && a.tab.link === 'online');
});

// «Вести отсюда»: the host has left a tab on another device and takes the room back.
test('«Вести отсюда» забирает комнату у открытой вкладки, та отключается и не возвращается', async () => {
  const { net, host, players: [a] } = await openGame(1);
  const other = await openTab(net, { host: true });
  const offers = [];
  for (const tab of [host, other]) tab.room.transport.onOccupied = on => { tab.offered = on; offers.push(on); };
  let reloads = 0;
  other.room.transport.onTakeover = () => { reloads += 1; };
  await net.until('вторая ждёт', () => other.offered);
  assert.ok(live(host) && !host.offered);

  other.room.relay.takeOver();
  const took = await net.until('вторая в эфире', () => live(other));
  assert.ok(took < 1_000, `${took} мс`);
  await net.advance(200);
  assert.equal(reloads, 1, 'страница перечитает сохранённую игру');
  assert.equal(other.offered, false);
  assert.ok(!live(host) && host.offered, 'прежняя может забрать комнату обратно только кнопкой');
  assert.equal(host.room.rival, true, 'прежняя больше не пишет в сохранение');
  await net.until('пульт перешёл', () => a.tab.link === 'online' && other.room.links.size === 1);

  const before = net.clients.length;
  await net.advance(60_000);
  host.fire('visibilitychange');
  await net.advance(10_000);
  assert.equal(net.clients.length, before, 'никто не переподключался');
  assert.ok(live(other) && !live(host));

  host.room.relay.takeOver();
  await net.until('комната снова у первой', () => live(host) && !live(other));
});

test('забрав комнату, вкладка после обрыва не вытесняет никого сама', async () => {
  const { net, host } = await openGame(0);
  const other = await openTab(net, { host: true });
  await net.advance(200);
  other.room.relay.takeOver();
  await net.until('вторая в эфире', () => live(other));
  net.open('/host')[0].kill();
  await net.until('вернулась', () => live(other));
  assert.equal(net.clients.filter(c => c.path.includes('take=1')).length, 1);
  assert.ok(!live(host));
});

test('«Вести отсюда» без сети: комната забирается, когда сеть появилась', async () => {
  const { net, host } = await openGame(0);
  const other = await openTab(net, { host: true });
  await net.advance(200);
  net.refuse = true;
  other.room.relay.takeOver();
  await net.advance(5_000);
  assert.ok(live(host) && !live(other));
  net.refuse = false;
  await net.until('вторая в эфире', () => live(other), 10_000);
});

test('«Вести отсюда» на прежнем сервере: игра у первого не прерывается, кнопка остаётся', async () => {
  const { net, host } = await openGame(0, { ignoreTab: true });
  const other = await openTab(net, { host: true });
  await net.advance(200);
  other.room.transport.onOccupied = on => { other.offered = on; };
  other.room.relay.takeOver();
  await net.advance(500);
  assert.equal(other.offered, true);
  assert.match(other.badge.textContent, /уже подключён/);
  assert.ok(live(host));
});
