import test from 'node:test';
import assert from 'node:assert/strict';
import { createContest, act, publicView, playerView, sharedView, hostView } from '../core/contest-core.mjs';
import { ELO_START } from '../core/scoring.mjs';
import pixel, { blankPixels, paintedCount, encodePixels, decodePixels } from '../pixel/logic.mjs';
import { bytes, makePlayers, HOST, P } from './helpers.mjs';

const players = makePlayers(40);
const ctx = (now, online) => ({ now, players, online });

function drawing(seed, painted = 24, bg = 0) {
  const px = decodePixels(blankPixels(bg));
  for (let i = 0; i < painted; i++) px[(seed * 7 + i * 5) % 256] = 1 + ((seed + i) % 15);
  return encodePixels(px);
}

test('pixel format helpers', () => {
  assert.equal(blankPixels(1), '1'.repeat(256));
  assert.equal(paintedCount(drawing(3, 9), 0), 9);
  assert.equal(encodePixels(decodePixels('0123456789ABCDEF'.repeat(16))), '0123456789ABCDEF'.repeat(16));
});

test('pixel: full show with 40 players, Elo duels and a 60 s buzzer', () => {
  const c = createContest(pixel, { seed: 5, now: 0, config: { backgroundIndex: 0 } });
  act(c, pixel, HOST, { type: 'open' }, ctx(0));
  assert.equal(c.endsAt, 60_000, 'exactly one minute to draw');

  assert.equal(act(c, pixel, P('p1'), { type: 'submit', payload: { px: 'XYZ' } }, ctx(10)).error, 'bad_format');
  for (const [i, p] of players.entries()) {
    if (p.id === 'p39') continue;                                    // never draws
    const painted = p.id === 'p40' ? 3 : 24;                          // p40 barely draws
    act(c, pixel, P(p.id), { type: 'submit', payload: { px: drawing(i, 2) } }, ctx(2_000));
    const res = act(c, pixel, P(p.id), { type: 'submit', payload: { px: drawing(i, painted) } }, ctx(58_000));
    assert.ok(res.ok && res.replaced, 'a new draft replaces the old one');
  }
  assert.equal(c.entries.length, 39);

  const big = hostView(c);
  assert.equal(big.entries.length, 39, 'the host wall shows every drawing');
  assert.ok(!JSON.stringify(big).includes('Игрок'));

  assert.equal(act(c, pixel, HOST, { type: 'tick' }, ctx(60_500)).changed, false, 'grace period');
  act(c, pixel, P('p2'), { type: 'submit', payload: { px: drawing(1, 20) } }, ctx(61_000));
  act(c, pixel, HOST, { type: 'tick' }, ctx(61_500));
  assert.equal(c.phase, 'review');
  assert.equal(c.entries.find(e => e.authorId === 'p40').out, true, 'fewer than 15 pixels drops out');
  assert.equal(c.review.rounds, 6, '31–50 players → 6 rounds');

  const star = c.entries.find(e => e.authorId === 'p7').id;
  const offline = new Set(players.map(p => p.id).filter(id => !['p1', 'p2', 'p3', 'p4', 'p5'].includes(id)));
  let rounds = 0;
  while (c.phase === 'review') {
    rounds += 1;
    const round = c.review.round;
    const online = round === 2 ? offline : undefined;               // five players drop out in round 2
    for (const p of players) {
      const pair = c.review.tasks[p.id];
      if (!pair) continue;
      if (online && !online.has(p.id)) continue;
      for (const id of pair) assert.notEqual(c.entries.find(e => e.id === id).authorId, p.id, 'never your own drawing');
      assert.ok(bytes(playerView(c, p.id)) <= 700, 'a duel task is tiny');
      const winnerId = pair.includes(star) ? star : pair[0];
      assert.ok(act(c, pixel, P(p.id), { type: 'duel', winnerId }, ctx(62_000 + round * 5_000, online)).ok);
      if (c.phase !== 'review' || c.review.round !== round) break;
    }
    assert.ok(bytes(publicView(c)) <= 200);
  }
  assert.equal(rounds, 6, 'every round ended early once all online players voted');

  const shows = Object.values(c.review.shows);
  assert.ok(Math.max(...shows) - Math.min(...shows) <= 2, `uneven exposure: ${shows}`);
  const eloSum = Object.values(c.review.elo).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(eloSum - 38 * ELO_START) < 1e-6, 'Elo only moves points between entries');

  assert.equal(c.phase, 'finale');
  assert.equal(c.finaleOpen, true);
  assert.equal(c.finalists.length, 6, 'top 10% of 40, at least 6');
  assert.equal(c.finalists[0], star);
  for (const p of players) {
    const pick = p.id === 'p7' ? c.finalists[1] : star;
    act(c, pixel, P(p.id), { type: 'final_vote', entryId: pick }, ctx(100_000));
  }
  assert.equal(c.phase, 'reveal');
  assert.equal(c.winner.id, star);
  assert.equal(c.winner.authorName, 'Игрок 7');
  assert.equal(sharedView(c).results.length, 6);
});

test('pixel: timers alone carry a small game to the end', () => {
  const few = makePlayers(3);
  const k = now => ({ now, players: few });
  const c = createContest(pixel, { seed: 11, now: 0 });
  act(c, pixel, HOST, { type: 'open' }, k(0));
  few.forEach((p, i) => act(c, pixel, P(p.id), { type: 'submit', payload: { px: drawing(i, 20) } }, k(1_000)));
  let t = 0;
  while (c.phase !== 'reveal' && t < 200_000) {
    t += 500;
    act(c, pixel, HOST, { type: 'tick' }, k(t));
  }
  assert.equal(c.phase, 'reveal');
  assert.equal(c.review.rounds, 3);
  assert.ok(c.winner, 'with no votes the best review score wins');
});

test('pixel: fewer than two drawings skip the duels', () => {
  const c = createContest(pixel, { seed: 2, now: 0 });
  act(c, pixel, HOST, { type: 'open' }, ctx(0));
  act(c, pixel, P('p1'), { type: 'submit', payload: { px: drawing(1, 20) } }, ctx(1));
  act(c, pixel, HOST, { type: 'close' }, ctx(2));
  assert.equal(c.phase, 'reveal');
  assert.equal(c.winner.authorName, 'Игрок 1');
});

test('host controls: extend, finish, wrong phase', () => {
  const c = createContest(pixel, { seed: 2, now: 0 });
  assert.equal(act(c, pixel, HOST, { type: 'extend', ms: 10_000 }, ctx(0)).error, 'no_timer');
  act(c, pixel, HOST, { type: 'open' }, ctx(0));
  act(c, pixel, HOST, { type: 'extend', ms: 10_000 }, ctx(5));
  assert.equal(c.endsAt, 70_000);
  assert.equal(act(c, pixel, HOST, { type: 'open_vote' }, ctx(6)).error, 'not_in_phase');
  act(c, pixel, HOST, { type: 'finish' }, ctx(7));
  assert.equal(c.phase, 'done');
});
