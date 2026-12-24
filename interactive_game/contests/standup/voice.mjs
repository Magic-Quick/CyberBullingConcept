import { hostMix } from '../../shared/host-mix.mjs';
// The Lord reads a finalist joke. Order of preference:
//   1. a pre-recorded mp3 (jokes from the Google Form, voiced in advance
//      with tools/audio_pipeline/generate_voiceover.py) — entry.meta.voice;
//   2. text-to-speech through the show's worker (ElevenLabs, the Lord's
//      voice; the API key is a worker secret and never reaches the page);
//   3. the browser's own speech synthesis as a last resort.
// Finalists are fetched in advance (`prefetch`) while the stage shows the
// review, so the reading starts without a wait.
//
// Worker contract (not in this repo yet): POST {ttsUrl} with JSON
// { text } and header Authorization: Bearer <host token>; answers audio/mpeg.

export function createVoice({ ttsUrl = null, token = null, lang = 'ru-RU', fetchImpl = globalThis.fetch } = {}) {
  const cache = new Map();          // entry id → Promise<object URL | null>
  let cancel = null;
  let generation = 0;

  function load(entry) {
    if (!entry) return Promise.resolve(null);
    if (entry.meta?.voice) return Promise.resolve(entry.meta.voice);
    if (!ttsUrl) return Promise.resolve(null);
    if (!cache.has(entry.id)) {
      cache.set(entry.id, fetchImpl(ttsUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
        body: JSON.stringify({ text: entry.text }),
      }).then(r => (r.ok ? r.blob() : null))
        .then(blob => (blob ? URL.createObjectURL(blob) : null))
        .catch(() => null));
    }
    return cache.get(entry.id);
  }

  function stop() {
    generation++;
    cancel?.();
    cancel = null;
  }

  function synth(text) {
    const s = globalThis.speechSynthesis;
    if (!hostMix.voice || !s || !globalThis.SpeechSynthesisUtterance) return Promise.resolve(false);
    return new Promise(resolve => {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = lang;
      u.rate = 0.95;
      u.pitch = 0.8;
      u.volume = hostMix.voice;
      // Browsers snapshot utterance volume at speak(). Cancel on mute.
      const unsubscribe = hostMix.observe(() => {
        if (!hostMix.voice) cancel?.();
      });
      const finish = ok => {
        unsubscribe();
        if (cancel === abort) cancel = null;
        resolve(ok);
      };
      const abort = () => { finish(false); s.cancel(); };
      cancel = abort;
      u.onend = () => finish(true);
      u.onerror = () => finish(false);
      s.speak(u);
    });
  }

  return {
    prefetch(entries) { for (const e of entries || []) load(e); },

    async speak(entry) {
      stop();
      if (!entry) return 'none';
      const id = generation;
      const url = await load(entry);
      if (id !== generation) return 'none';
      if (url) {
        const audio = new Audio(url);
        const binding = hostMix.bind(audio, 'voice');
        try {
          const ended = new Promise(resolve => {
            audio.onended = audio.onerror = resolve;
            cancel = () => { audio.pause(); binding.dispose(); resolve(); };
          });
          await audio.play();
          await ended;
          return id === generation ? 'audio' : 'none';
        } catch {
          if (id !== generation) return 'none';
        } finally {
          binding.dispose();
          audio.onended = audio.onerror = null;
          if (id === generation) cancel = null;
        }
      }
      return (await synth(entry.text)) ? 'synth' : 'none';
    },

    stop,

    dispose() {
      stop();
      for (const p of cache.values()) p.then(url => url && URL.revokeObjectURL(url));
      cache.clear();
    },
  };
}
