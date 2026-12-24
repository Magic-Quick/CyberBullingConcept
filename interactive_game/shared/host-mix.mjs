// One mix per host document. Keep authored gains separate from slider values.
const clamp = value => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0;

export class HostMix {
  #listeners = new Set();
  master = 1;
  voice = 1;
  music = 1;
  effects = 1;

  set(master, voice, music, effects) {
    this.master = clamp(master);
    this.voice = this.master * clamp(voice);
    this.music = this.master * clamp(music);
    this.effects = this.master * clamp(effects);
    for (const refresh of this.#listeners) refresh();
  }

  applyToFilm(movie) {
    if (!movie?.audio) return;
    Object.assign(movie.audio, {
      voiceVolume: this.voice, musicVolume: this.music, effectsVolume: this.effects,
      muted: this.master === 0,
    });
    // The picture owns its mute flag (including intentionally silent clips).
    if (movie.picture?.video) movie.picture.video.volume = this.master;
    movie.render?.();
  }

  observe(refresh) {
    this.#listeners.add(refresh);
    refresh();
    return () => this.#listeners.delete(refresh);
  }

  bind(audio, channel, gain = 1, muted = () => false) {
    const refresh = () => {
      const volume = clamp(gain * this[channel]);
      audio.volume = volume;
      audio.muted = volume === 0 || muted();
    };
    const dispose = this.observe(refresh);
    return { refresh, dispose, setGain(value) { gain = value; refresh(); } };
  }
}

export const hostMix = new HostMix();
