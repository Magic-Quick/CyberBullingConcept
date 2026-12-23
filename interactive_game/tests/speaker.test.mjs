// Tolya speaks live: every open remote shows him, signed in or not.
import test, { mock, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import { openNet, openTab, openPlayer } from './net.mjs';
import { createInitialState, startPrologue, setSpeaker, resetSession, buildPublicSnapshot } from '../shared/engine.mjs';
import { tolyaOnStage } from '../shared/oscar-speaker.mjs';

beforeEach(() => mock.timers.enable({ apis: ['setTimeout', 'setInterval', 'Date'], now: 1_000_000 }));
afterEach(() => mock.timers.reset());

test('Толя появляется и у вошедшего, и у пульта на экране входа', async () => {
  const net = openNet();
  const host = await openTab(net, { host: true });
  await net.until('ведущий в эфире', () => /LIVE/.test(host.badge.textContent));
  const player = await openPlayer(net, 'Игрок 1');
  const guest = await openTab(net);
  await net.until('гость на связи', () => guest.link === 'online');
  const shown = () => [player.tab, guest].map(tab => Boolean(tab.snap?.speaker));
  const say = async on => { setSpeaker(host.room.state, on); host.room.publish(); await net.advance(500); };
  startPrologue(host.room.state);
  await say(true);
  assert.deepEqual(shown(), [true, true]);
  await say(false);
  assert.deepEqual(shown(), [false, false]);
});

test('вне фильма и после сброса игры Толи на пультах нет', () => {
  const state = createInitialState();
  setSpeaker(state, true);
  assert.equal('speaker' in buildPublicSnapshot(state), false);
  startPrologue(state);
  setSpeaker(state, true);
  assert.equal(buildPublicSnapshot(state).speaker, true);
  assert.equal(setSpeaker(state, true).unchanged, true);
  resetSession(state);
  assert.equal('speaker' in buildPublicSnapshot(state), false);
});

test('Толя на сцене — это его кадр у микрофона, а не кадр награждения', () => {
  const img = src => src && { getAttribute: () => src };
  const film = (frame, held, hidden = false) => ({ querySelector: q => q === '.chronicles-overlay'
    ? { hidden, querySelector: () => img(held) } : img(frame) });
  assert.equal(tolyaOnStage(film('assets/ny_oscar_tolya--aZNqFPR.jpg')), true);
  assert.equal(tolyaOnStage(film('assets/ny_oscar_tolya_table-TZoKO3Pk.jpg')), false);
  assert.equal(tolyaOnStage(film('assets/ny_oscar_lord_wide-abc.jpg', 'assets/ny_oscar_tolya-abc.jpg')), true);
  assert.equal(tolyaOnStage(film('assets/ny_oscar_tolya-abc.jpg', 'assets/ny_oscar_lord_painting-abc.jpg')), false);
  assert.equal(tolyaOnStage(film('assets/ny_oscar_lord_wide-abc.jpg', 'assets/ny_oscar_tolya-abc.jpg', true)), false);
  assert.equal(tolyaOnStage(null), false);
});
