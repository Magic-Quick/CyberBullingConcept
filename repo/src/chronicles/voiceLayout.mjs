// Timing of lines that have no recording yet. Shared by the film and by
// tools/chronicles/apply_questions.mjs, so both agree on every second.

/** Calm reading: the lord speaks 13 characters a second, a silent line gets a little more time. */
export const readingSeconds = text => Math.round(Math.max(2.5, 1 + text.trim().length / 13) * 1000) / 1000;

/** A recording counts only while it says exactly what the text says. */
export function hasVoice(project, u) {
  return Boolean(u.audioAssetId && u.duration && project.assets.some(a => a.id === u.audioAssetId)
    && !(u.textHash && u.audioTextHash && u.textHash !== u.audioTextHash));
}

/** Lay the lines of a scene one after another again, after the duration of any of them has changed. */
export function layoutScene(project, sceneId) {
  const scene = project.scenes.find(s => s.id === sceneId);
  const clips = project.clips.filter(c => c.sceneId === sceneId);
  const utterances = new Map(project.utterances.map(u => [u.id, u]));
  let before = 0, after = 0;
  for (const id of scene.utteranceIds) {
    const { duration = 0 } = utterances.get(id);
    const voice = clips.find(c => c.kind === 'voice' && c.utteranceId === id && c.enabled !== false);
    const start = voice?.start.type === 'scene' ? voice.start.offset : before;
    after += Math.max(0, start - before);
    before = start + (voice?.duration ?? 0);
    if (voice) Object.assign(voice, { start: { type: 'scene', offset: after }, duration });
    const subtitle = clips.find(c => c.kind === 'subtitle' && c.utteranceId === id);
    if (subtitle?.duration !== undefined) subtitle.duration = duration;
    after += duration;
  }
  if (after === before) return;
  // Whatever lasted until the end of the speech, or past it, still does.
  const old = before;
  const moved = time => time >= old - 1e-6 ? after + Math.round((time - old) * 1e6) / 1e6 : time;
  scene.duration = moved(Math.max(scene.duration, old));
  for (const clip of clips) {
    if (['voice', 'subtitle'].includes(clip.kind) || clip.start.type !== 'scene') continue;
    const from = clip.start.offset, to = from && moved(from);
    if (clip.kind === 'frame' && clip.duration) clip.duration = moved(from + clip.duration) - to;
    clip.start.offset = to;
    if (clip.end?.type === 'scene') clip.end.offset = moved(clip.end.offset);
  }
}

/** Give every line without a usable recording its reading time and evenly spread words. */
export function prepareSilentLines(project, playable = () => true) {
  const silent = new Map();
  for (const u of project.utterances) {
    if (hasVoice(project, u) && playable(u.audioAssetId)) continue;
    delete u.audioAssetId;
    u.duration = readingSeconds(u.text);
    const words = u.text.match(/\S+/g) ?? [], length = words.reduce((n, w) => n + w.length + 1, 0);
    let passed = 0;
    u.words = words.map(text => {
      const start = u.duration * passed / length;
      passed += text.length + 1;
      return { text, start, end: u.duration * passed / length };
    });
    silent.set(u.id, words.length);
  }
  if (!silent.size) return;
  const scenes = new Set();
  for (const clip of project.clips) {
    if (clip.kind === 'voice' && silent.has(clip.utteranceId)) {
      delete clip.assetId; delete clip.sourceIn; delete clip.sourceOut;
      scenes.add(clip.sceneId);
    }
    // Pictures and music tied to a word of the former text stay within the new one.
    for (const ref of [clip.start, clip.end])
      if (ref?.type === 'word' && silent.has(ref.utteranceId)) ref.wordIndex = Math.min(ref.wordIndex, silent.get(ref.utteranceId) - 1);
  }
  for (const id of scenes) layoutScene(project, id);
}
