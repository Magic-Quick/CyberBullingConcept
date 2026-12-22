// The player's answer: shown at once, confirmed only by the host, resent after a break.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createBallot, ballotText } from '../shared/ballot.mjs';
import {
  createInitialState, registerPlayer, startPrologue, syncEmbeddedGame, submitVote,
  resolveEmbeddedWhenReady, buildPublicSnapshot, voteKey,
} from '../shared/engine.mjs';
import { fakeTime } from '../contests/tests/sim.mjs';

const OFFLINE = { ok: false, code: 'OFFLINE', error: 'Нет связи' };
const film = (key, letters = 'ABC') => ({
  active: true, key, kind: 'choices', show: 'millionaire', question: 'Вопрос?', attemptSig: 'open:' + [...letters].join(','),
  options: [...letters].map(id => ({ id, label: id })),
});
const word = key => ({ active: true, key, kind: 'input', show: 'chgk', question: 'Слово?', attemptSig: 'input', options: [] });

// A host with a real engine and a wire that can be cut: 'ok', 'lost' (nothing arrives), 'deaf' (the reply is lost).
function game(payload = film('q1')) {
  const time = fakeTime(1_000);
  const state = createInitialState();
  const me = registerPlayer(state, 'Аня', '').player.id;
  startPrologue(state);
  syncEmbeddedGame(state, payload);
  const g = { state, me, time, wire: 'ok', sent: [], shown: 0 };
  g.ballot = createBallot({
    timers: time.timers,
    onChange: () => { g.shown += 1; },
    send: async (answer, key) => {
      g.sent.push(answer);
      if (g.wire === 'hang') return new Promise(() => {});
      if (g.wire === 'lost') return OFFLINE;
      const result = submitVote(state, me, answer, key);
      return g.wire === 'deaf' ? OFFLINE : result;
    },
  });
  g.snap = () => { const s = buildPublicSnapshot(state); g.ballot.sync(s); return s; };
  g.known = () => ({ key: voteKey(state), answer: state.votes[me] ?? null });
  g.view = () => g.ballot.view();
  g.snap();
  return g;
}

test('«засчитан» появляется только после ответа ведущего', async () => {
  const g = game();
  const done = g.ballot.choose('B');
  assert.deepEqual([g.view().answer, g.view().status], ['B', 'sending']);
  assert.match(ballotText(g.view()), /Отправляем/);
  await done;
  assert.equal(g.view().status, 'accepted');
  assert.match(ballotText(g.view()), /засчитан.*B/);
  assert.equal(g.state.votes[g.me], 'B');
});

test('без связи выбор остаётся на экране и сам досылается после возврата', async () => {
  const g = game();
  g.wire = 'lost';
  g.ballot.link(false);
  await g.ballot.choose('B');
  assert.deepEqual([g.view().answer, g.view().status], ['B', 'waiting']);
  assert.doesNotMatch(ballotText(g.view()), /засчитан/);
  g.wire = 'ok';
  g.ballot.connected(g.known());
  await g.time.advance(0);
  assert.equal(g.view().status, 'accepted');
  assert.deepEqual(g.state.votes, { [g.me]: 'B' });
});

test('обрыв, пока ждём ответа: сразу видно, что связи нет, а повтор уходит при возврате', async () => {
  const g = game();
  g.wire = 'hang';
  g.ballot.choose('B');
  g.ballot.link(false);
  assert.equal(g.view().status, 'waiting');
  g.wire = 'ok';
  g.ballot.connected(g.known());
  await g.time.advance(0);
  assert.equal(g.view().status, 'accepted');
});

test('потерян только ответ ведущего: второго голоса нет', async () => {
  const g = game();
  g.wire = 'deaf';
  await g.ballot.choose('B');
  assert.equal(g.view().status, 'waiting');
  const sent = g.sent.length;
  g.ballot.connected(g.known());
  assert.equal(g.view().status, 'accepted', 'ведущий уже знает этот голос');
  assert.equal(g.sent.length, sent);
  g.wire = 'ok';
  submitVote(g.state, g.me, 'B', voteKey(g.state));
  assert.deepEqual(g.state.votes, { [g.me]: 'B' });
  assert.equal(g.state.proposals.length, 1);
});

test('связь есть, но ответа нет: голос повторяется сам', async () => {
  const g = game();
  g.wire = 'lost';
  await g.ballot.choose('C');
  g.wire = 'ok';
  await g.time.advance(2_500);
  assert.equal(g.view().status, 'accepted');
  assert.equal(g.state.votes[g.me], 'C');
});

test('передумал без связи: дойдёт только последний выбор', async () => {
  const g = game();
  g.wire = 'lost';
  await g.ballot.choose('A');
  await g.ballot.choose('C');
  g.wire = 'ok';
  g.ballot.connected(g.known());
  await g.time.advance(0);
  assert.deepEqual(g.state.votes, { [g.me]: 'C' });
});

test('вопрос закрылся без связи: голос не засчитан, пульт так и пишет', async () => {
  const g = game();
  g.wire = 'lost';
  await g.ballot.choose('B');
  g.state.votes.host = 'A';
  resolveEmbeddedWhenReady(g.state, new Set());
  assert.equal(g.state.embeddedGame.resolvedOptionId, 'A');
  g.wire = 'ok';
  g.snap();
  g.ballot.connected(g.known());
  await g.time.advance(5_000);
  assert.equal(g.view().status, 'closed');
  assert.match(ballotText(g.view()), /закры/i);
  assert.equal(g.state.votes[g.me], undefined);
});

test('открылся следующий вопрос: старый голос туда не попадает, игрок об этом узнаёт', async () => {
  const g = game();
  g.wire = 'lost';
  await g.ballot.choose('B');
  syncEmbeddedGame(g.state, { active: false });
  syncEmbeddedGame(g.state, film('q2'));
  g.wire = 'ok';
  g.snap();
  assert.equal(g.view().answer, null);
  assert.match(g.view().notice, /закры/i);
  g.ballot.connected(g.known());
  await g.time.advance(5_000);
  assert.deepEqual(g.state.votes, {});
  await g.ballot.choose('A');
  assert.equal(g.view().notice, '');
  assert.deepEqual(g.state.votes, { [g.me]: 'A' });
});

test('ведущий не принимает голос за прошлый вопрос, а голос старой страницы без ключа принимает', () => {
  const g = game();
  const old = voteKey(g.state);
  syncEmbeddedGame(g.state, film('q1', 'AC'));          // wrong answer: the same question, fewer options
  assert.notEqual(voteKey(g.state), old);
  const late = submitVote(g.state, g.me, 'A', old);
  assert.deepEqual([late.ok, late.code], [false, 'CLOSED']);
  assert.deepEqual(g.state.votes, {});
  assert.ok(submitVote(g.state, g.me, 'A').ok);
  const first = voteKey(g.state);
  syncEmbeddedGame(g.state, film('q1-again', 'ABC'));   // the film opens a question anew under a new key
  assert.notEqual(voteKey(g.state), first, 'повтор того же вопроса — другой вопрос');
});

test('слово и свободный ответ: та же досылка и тот же ключ', async () => {
  const g = game(word('w1'));
  g.wire = 'lost';
  await g.ballot.choose({ key: 'w1', text: 'гос  услуги' });
  assert.match(ballotText(g.view()), /гос {2}услуги/);
  g.wire = 'ok';
  g.ballot.connected(g.known());
  await g.time.advance(0);
  assert.equal(g.view().status, 'accepted');
  assert.equal(g.state.votes[g.me], 'гос услуги');
  g.ballot.connected(g.known());
  assert.equal(g.sent.length, 2, 'ведущий знает этот ответ, повтор не нужен');
});

test('ведущий отказал не из-за закрытия: показываем его причину и не повторяем', async () => {
  const g = game({ ...word('w1'), show: 'pole_chudes' });
  await g.ballot.choose({ key: 'w1', text: 'два слова' });
  assert.equal(g.view().status, 'rejected');
  assert.match(ballotText(g.view()), /без пробелов/);
  await g.time.advance(10_000);
  assert.equal(g.sent.length, 1);
});

test('страница перезагружена: пульт берёт свой голос у ведущего', async () => {
  const g = game();
  submitVote(g.state, g.me, 'B', voteKey(g.state));
  g.ballot.connected(g.known());
  assert.deepEqual([g.view().answer, g.view().status], ['B', 'accepted']);
  assert.equal(g.sent.length, 0);

  const w = game(word('w1'));
  submitVote(w.state, w.me, { key: 'w1', text: 'почта' });
  w.ballot.connected(w.known());
  assert.match(ballotText(w.view()), /«почта»/);
});

test('старый ведущий без ключей и сверки: голос и досылка работают', async () => {
  const g = game();
  const old = () => { const { voteKey: _, ...snap } = buildPublicSnapshot(g.state); return snap; };
  g.ballot.sync(old());
  g.wire = 'lost';
  await g.ballot.choose('B');
  g.wire = 'ok';
  g.ballot.sync(old());
  g.ballot.connected(undefined);
  await g.time.advance(0);
  assert.equal(g.view().status, 'accepted');
  assert.deepEqual(g.state.votes, { [g.me]: 'B' });
});
