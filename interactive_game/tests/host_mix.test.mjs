import test from 'node:test';
import assert from 'node:assert/strict';
import { HostMix, hostMix } from '../shared/host-mix.mjs';
import { createVoice } from '../contests/standup/voice.mjs';

test('master silences current and future media, including gain changes during reveal', () => {
  const mix = new HostMix();
  const music = {}, effect = {}, voice = {};
  const track = mix.bind(music, 'music', .34);
  mix.bind(effect, 'effects', .8);
  mix.set(0, 1, .5, .25);
  track.setGain(.18);
  mix.bind(voice, 'voice');
  for (const media of [music, effect, voice]) {
    assert.equal(media.volume, 0);
    assert.equal(media.muted, true);
  }
  mix.set(.5, 1, .5, .25);
  assert.deepEqual(music, { volume: .045, muted: false });
  assert.equal(effect.volume, .1);
  assert.equal(voice.volume, .5);
  mix.set(1, 0, 1, 1);
  assert.equal(music.volume, .18);
  assert.equal(voice.muted, true);
});

test('film and video follow master without unmuting silent video or compounding gain', () => {
  const mix = new HostMix();
  const video = { muted: true };
  const film = { picture: {video}, audio: {}, render() { this.rendered = true; } };
  mix.set(0, 1, .75, .85);
  mix.applyToFilm(film);
  assert.ok(film.rendered && film.audio.muted);
  assert.equal(video.volume, 0);
  mix.set(.5, 1, .75, .85);
  mix.applyToFilm(film);
  mix.applyToFilm(film);
  assert.deepEqual(film.audio, {voiceVolume:.5, musicVolume:.375, effectsVolume:.425, muted:false});
  assert.deepEqual(video, {muted:true, volume:.5});
});

test('local mute survives master changes and detached voices stop receiving updates', () => {
  const mix = new HostMix(), audio = {};
  let muted = true;
  const binding = mix.bind(audio, 'voice', 1, () => muted);
  mix.set(.5, 1, 1, 1);
  assert.equal(audio.muted, true);
  muted = false;
  binding.refresh();
  assert.equal(audio.muted, false);
  binding.dispose();
  mix.set(0, 1, 1, 1);
  assert.equal(audio.volume, .5);
});

test('browser speech stops on mute and cannot start at zero', async t => {
  let spoken = 0, canceled = 0;
  globalThis.SpeechSynthesisUtterance = class {};
  globalThis.speechSynthesis = { speak() { spoken++; }, cancel() { canceled++; } };
  t.after(() => {
    delete globalThis.speechSynthesis;
    delete globalThis.SpeechSynthesisUtterance;
    hostMix.set(1, 1, 1, 1);
  });
  const reader = createVoice();
  const pending = reader.speak({text:'test'});
  await Promise.resolve();
  hostMix.set(0, 1, 1, 1);
  assert.equal(await pending, 'none');
  assert.equal(await reader.speak({text:'test'}), 'none');
  assert.equal(spoken, 1);
  assert.equal(canceled, 1);
});
