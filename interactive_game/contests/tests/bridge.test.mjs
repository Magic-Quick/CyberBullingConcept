import test from 'node:test';
import assert from 'node:assert/strict';
import { createContest } from '../core/contest-core.mjs';
import pixel, { blankPixels, decodePixels, encodePixels } from '../pixel/logic.mjs';
import standup from '../standup/logic.mjs';
import { makePlayers } from './helpers.mjs';
import { fakeTime, settle, simulate } from './sim.mjs';

const players = makePlayers(40);

// Player i paints one more pixel every step.
function stroke(i, step) {
  const px = decodePixels(blankPixels(0));
  for (let k = 0; k <= step; k++) px[(i * 3 + k) % 256] = 1 + ((i + k) % 15);
  return encodePixels(px);
}

async function runDuels(sim, time, pickFor) {
  let guard = 0;
  while (sim.bridge.contest.phase === 'review' && guard++ < 50) {
    for (const p of players) {
      const me = sim.clients.get(p.id).view().me;
      if (me.task?.pair?.length === 2 && !me.task.voted) sim.clients.get(p.id).duel(pickFor(me.task.pair));
    }
    await settle();
    await time.advance(100);
  }
}

test('bridge + 40 remotes: pixel contest end to end, drafts throttled, budget kept', async () => {
  const time = fakeTime(0);
  const contest = createContest(pixel, { seed: 21, now: 0 });
  const sim = simulate({ plugin: pixel, contest, players, time });
  sim.bridge.start();
  sim.bridge.hostAction({ type: 'open' });
  await settle();
  assert.equal(sim.clients.get('p1').view().pub.phase, 'collect');

  for (let step = 0; step < 120; step++) {             // a stroke every 0.5 s for 60 s
    players.forEach((p, i) => sim.clients.get(p.id).draft(stroke(i, step)));
    await time.advance(500);
  }
  await time.advance(2_000);                            // buzzer + grace + tick
  assert.equal(contest.phase, 'review');

  players.forEach((p, i) => {
    const entry = contest.entries.find(e => e.authorId === p.id);
    assert.equal(entry.payload.px, stroke(i, 119), `${p.id}: the last stroke before the buzzer counts`);
    assert.ok(sim.stats.get(p.id).requests <= 33, `${p.id}: ${sim.stats.get(p.id).requests} draft uploads`);
  });

  const star = contest.entries.find(e => e.authorId === 'p7').id;
  await runDuels(sim, time, pair => (pair.some(x => x.id === star) ? star : pair[0].id));
  assert.equal(contest.phase, 'finale');
  assert.equal(contest.finalists[0], star);

  await settle();
  for (const p of players) {
    const c = sim.clients.get(p.id);
    const finalists = c.view().shared.finalists;
    assert.equal(finalists.length, 6, 'finalists arrive once, to everyone');
    c.finalVote(p.id === 'p7' ? finalists[1].id : star);
  }
  await settle();
  await time.advance(300);
  assert.equal(contest.phase, 'reveal');
  assert.equal(sim.clients.get('p1').view().shared.winner.authorName, 'Игрок 7');

  const worst = Math.max(...[...sim.stats.values()].map(s => s.bytes));
  assert.ok(worst < 24_000, `a remote moved ${worst} B in the whole contest`);
  assert.ok(sim.publishes() < 80, `${sim.publishes()} snapshot publishes`);
  sim.bridge.stop();
});

test('bridge + 40 remotes: stand-up end to end within budget', async () => {
  const time = fakeTime(0);
  const contest = createContest(standup, { seed: 8, now: 0 });
  const sim = simulate({ plugin: standup, contest, players, time });
  sim.bridge.start();
  sim.bridge.hostAction({ type: 'open' });
  for (const p of players) {
    const res = await sim.clients.get(p.id).submit({ text: `Шутка игрока ${p.id} ${'ж'.repeat(200)}` });
    assert.ok(res.ok);
    assert.equal(sim.clients.get(p.id).view().me.mine.length, 1, 'own joke confirmed in the reply');
  }
  sim.bridge.hostAction({ type: 'close' });
  await settle();
  for (const p of players) {
    const c = sim.clients.get(p.id);
    for (const item of c.view().me.task.items) c.rate(item.id, item.id === 'e3' ? 2 : 1);
  }
  await settle();
  await time.advance(300);
  assert.equal(contest.phase, 'finale');
  assert.equal(contest.finaleOpen, false);
  sim.bridge.hostAction({ type: 'open_vote' });
  await settle();
  for (const p of players) {
    const c = sim.clients.get(p.id);
    assert.equal(c.view().pub.open, true);
    c.finalVote(p.id === 'p3' ? contest.finalists[1] : 'e3');
  }
  await settle();
  assert.equal(contest.phase, 'reveal');
  const worst = Math.max(...[...sim.stats.values()].map(s => s.bytes));
  assert.ok(worst < 16_000, `a remote moved ${worst} B in the whole contest`);
  sim.bridge.stop();
});

test('bridge: a reconnecting remote gets its task back; a refused vote rolls back', async () => {
  const time = fakeTime(0);
  const contest = createContest(pixel, { seed: 4, now: 0 });
  const sim = simulate({ plugin: pixel, contest, players, time });
  sim.bridge.hostAction({ type: 'open' });
  players.forEach((p, i) => sim.clients.get(p.id).draft(stroke(i, 20)));
  await settle();
  sim.bridge.hostAction({ type: 'close' });
  await settle();

  const c5 = sim.clients.get('p5');
  const pair = c5.view().me.task.pair.map(x => x.id);
  c5.receive({ type: 'contest_task', view: {} });       // the page lost its state
  assert.equal(c5.view().me.task, undefined);
  sim.bridge.reconnect('p5');
  assert.deepEqual(c5.view().me.task.pair.map(x => x.id), pair);

  const res = await c5.duel('e999');
  assert.equal(res.error, 'not_assigned');
  assert.equal(c5.view().me.task.voted, null, 'optimistic vote rolled back');
});

test('bridge: a remote that drops out while drawing still delivers its last drawing', async () => {
  const time = fakeTime(0);
  const online = new Set(players.map(p => p.id));
  const contest = createContest(pixel, { seed: 6, now: 0 });
  const sim = simulate({ plugin: pixel, contest, players, time, onlineSet: online });
  sim.bridge.start();
  sim.bridge.hostAction({ type: 'open' });
  for (let step = 0; step < 120; step++) {
    if (step === 40) online.delete('p3');                // 20 s: phone loses the network
    if (step === 80) { online.add('p3'); sim.bridge.reconnect('p3'); sim.clients.get('p3').reconnected(); }
    players.forEach((p, i) => sim.clients.get(p.id).draft(stroke(i, step)));
    await time.advance(500);
  }
  await time.advance(2_000);
  assert.equal(contest.entries.find(e => e.authorId === 'p3').payload.px, stroke(2, 119));
  sim.bridge.stop();
});
