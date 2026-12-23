// The game outlives the host's tab: what is saved, by whom, and what «История» keeps.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mock } from 'node:test';
import { openNet, openTab } from './net.mjs';
import { createInitialState, registerPlayer, submitVote, syncEmbeddedGame, evaluateEmbeddedGame, showGroup, resetSession, buildPublicSnapshot } from '../shared/engine.mjs';
import { recordContest } from '../shared/history.mjs';

const local = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: (k) => local.get(k) ?? null, setItem: (k, v) => local.set(k, String(v)), removeItem: (k) => local.delete(k) } });
test.beforeEach(() => { local.clear(); mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_700_000_000_000 }); });
test.afterEach(() => mock.timers.reset());
const live = (tab) => tab.room.relay?.socket?.readyState === 1 && /LIVE/.test(tab.badge.textContent);

test('вкладку закрыли: новая берёт игроков и историю и предлагает продолжить', async () => {
  const net = openNet();
  const host = await openTab(net, { host: true });
  await net.until('в эфире', () => live(host));
  registerPlayer(host.room.state, 'Аня');
  host.room.state.history = [{ id: 'x' }];
  host.room.publish();
  await host.close();
  const again = await openTab(net, { host: true });
  assert.equal(again.room.restored, true);
  assert.equal(again.room.state.players[0].name, 'Аня');
  assert.equal(again.room.state.history.length, 1);
  await again.close();
});

test('обновление той же вкладки продолжает игру без вопроса', async () => {
  const net = openNet();
  const host = await openTab(net, { host: true });
  registerPlayer(host.room.state, 'Аня');
  host.room.publish();
  await host.close();
  const again = await openTab(net, { host: true, storage: host.storage });
  assert.equal(again.room.restored, false);
  assert.equal(again.room.state.players.length, 1);
  await again.close();
});

test('вторая вкладка не портит сохранение, а дождавшись места, берёт свежее', async () => {
  const net = openNet();
  const host = await openTab(net, { host: true });
  await net.until('в эфире', () => live(host));
  const other = await openTab(net, { host: true });
  await net.until('вторая узнала о первой', () => other.room.rival);
  let taken = 0;
  other.room.transport.onTakeover = () => { taken++; };
  registerPlayer(host.room.state, 'Аня');
  host.room.publish();
  other.room.publish();
  assert.equal(JSON.parse(local.get(host.room.id)).players.length, 1);
  await host.close();
  await net.until('вторая заняла место', () => live(other));
  assert.equal(taken, 1);
  await other.close();
});

test('история: группы с именами и прозвищами, повтор вопроса заменяет запись, сброс стирает', () => {
  const state = createInitialState();
  state.phase = 'prologue';
  const id = registerPlayer(state, 'Аня').player.id;
  const ask = (key) => syncEmbeddedGame(state, { active: true, key, gameId: 'G', groups: true, kind: 'choices', question: 'Кто вы?', attemptSig: 'open:A,B', options: [{ id: 'A', label: 'Коты' }, { id: 'B', label: 'Псы' }] });
  for (const key of ['1', '2']) {
    ask(key);
    submitVote(state, id, 'A'); submitVote(state, 'host', 'B');
    evaluateEmbeddedGame(state, new Set([id]));
  }
  showGroup(state, { id: 'A', nickname: 'мурлыки' });
  state.players = [];
  assert.equal(state.history.length, 1);
  assert.equal(state.history[0].title, 'Кто вы?');
  assert.deepEqual(state.history[0].groups.map((g) => [g.label, g.nickname, g.names]), [['Коты', 'мурлыки', ['Аня']], ['Псы', '', ['Ведущий']]]);
  assert.equal('history' in buildPublicSnapshot(state), false);
  resetSession(state, true);
  assert.deepEqual(state.history, []);
});

test('история: победитель конкурса с рисунком; скрытая ведущим работа из неё уходит', () => {
  const state = createInitialState();
  recordContest(state, 'k', { winner: { authorName: null, votes: 2, px: '01' } }, 'Кот');
  recordContest(state, 'k', { winner: { authorName: 'Ира', votes: 1, px: '10' } }, 'Кот');
  assert.deepEqual(state.history.map((e) => [e.title, e.winner.authorName, e.winner.px]), [['Кот', 'Ира', '10']]);
  recordContest(state, 'k', { winner: null });
  assert.equal(state.history.length, 0);
});
