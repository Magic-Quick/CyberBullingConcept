import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const sourcePath = path.join(root, 'repo/src/chronicles/new-year-project.md');
const outPath = path.join(root, 'repo/src/chronicles/universe-explorer-project.md');

const source = fs.readFileSync(sourcePath, 'utf8').replace(/\r/g, '');
const match = source.match(/```chronicles-config\s*([^]*?)\n```/);
if (!match) throw new Error('Не найден блок chronicles-config в new-year-project.md');

const full = JSON.parse(match[1]);

const keepSceneIds = new Set(['NY-LORD', 'NY-R2-HAND', 'NY-R2-GAME', 'NY-R2-STORY']);
const keepStopIds = new Set(['NY-R2']);
const cutUtteranceIds = new Set(['INTRO.04']);
const cutDuration = full.utterances
  .filter(u => cutUtteranceIds.has(u.id))
  .reduce((sum, u) => sum + (u.duration || 0), 0);

const scenes = full.scenes
  .filter(s => keepSceneIds.has(s.id))
  .map(s => {
    if (s.id !== 'NY-LORD') return s;
    return {
      ...s,
      utteranceIds: (s.utteranceIds || []).filter(id => !cutUtteranceIds.has(id)),
      duration: Number(((s.duration || 0) - cutDuration).toFixed(4)),
    };
  });
const lordDuration = scenes.find(s => s.id === 'NY-LORD')?.duration ?? 90.4216;
const stops = full.stops
  .filter(s => keepStopIds.has(s.id))
  .map(s => ({ ...s, label: 'Рубрика · Куклодинг' }));

const sequence = [
  { kind: 'scene', sceneId: 'NY-LORD' },
  { kind: 'stop', stopId: 'NY-R2' },
  { kind: 'scene', sceneId: 'NY-R2-STORY' },
];

const refsCut = clip =>
  clip.id !== 'ny.music.NY-LORD.ny-open' && (
    cutUtteranceIds.has(clip.utteranceId) ||
    cutUtteranceIds.has(clip.start?.utteranceId) ||
    cutUtteranceIds.has(clip.end?.utteranceId) ||
    clip.id === 'ny.music.NY-LORD.kurants-drop'
  );

const clips = full.clips
  .filter(c => (!c.sceneId || keepSceneIds.has(c.sceneId)) && !refsCut(c))
  .map(c => {
    // Shift INTRO.05 voice clip earlier by the removed INTRO.04 duration
    if (c.sceneId === 'NY-LORD' && c.utteranceId === 'INTRO.05' && c.start?.type === 'scene') {
      return {
        ...c,
        start: { ...c.start, offset: Number((c.start.offset - cutDuration).toFixed(4)) },
      };
    }
    return c;
  });

// Only the Ark demo alternates the waltz and the existing trailer riff.
const openingIndex = clips.findIndex(c => c.id === 'ny.music.NY-LORD.ny-open');
const waltz = clips[openingIndex];
const riff = clips.find(c => c.id === 'ny.rock.before-show.2');
function voiceStart(id) {
  const cue = clips.find(c => c.sceneId === 'NY-LORD' && c.utteranceId === id && c.kind === 'voice');
  if (cue?.start.type !== 'scene') throw new Error('Missing opening cue ' + id);
  return cue.start.offset;
}
const ark = voiceStart('INTRO.02');
const lights = voiceStart('INTRO.03');
const clock = voiceStart('INTRO.05');
function musicCue(id, track, start, end, sourceIn, gain, fadeIn, fadeOut) {
  return {
    ...waltz, id: 'ny.music.NY-LORD.' + id, assetId: track.assetId,
    start: { type: 'scene', offset: start }, end: { type: 'scene', offset: end },
    sourceIn, sourceOut: track.sourceOut, loop: false, gain,
    voiceDuck: track.voiceDuck, fadeIn, fadeOut,
  };
}
clips.splice(openingIndex, 1,
  musicCue('ny-open', waltz, 0, ark + 0.6, 0, 0.65, 0.45, 0.6),
  musicCue('ark', riff, ark, lights + 0.7, 45, 0.78, 0.6, 0.7),
  musicCue('lights', waltz, lights, clock + 0.8, lights, 0.55, 0.7, 0.8),
  musicCue('clock', riff, clock, lordDuration, 68, 0.84, 0.8, 1),
);

const usedUtteranceIds = new Set();
for (const scene of scenes) {
  for (const id of scene.utteranceIds || []) usedUtteranceIds.add(id);
}
for (const stop of stops) {
  const g = stop.game || {};
  for (const id of g.introIds || []) usedUtteranceIds.add(id);
  for (const list of Object.values(g.reactions || {})) {
    if (Array.isArray(list)) list.forEach(id => usedUtteranceIds.add(id));
  }
}
for (const clip of clips) {
  if (clip.utteranceId) usedUtteranceIds.add(clip.utteranceId);
  if (clip.start?.utteranceId) usedUtteranceIds.add(clip.start.utteranceId);
  if (clip.end?.utteranceId) usedUtteranceIds.add(clip.end.utteranceId);
}

const utterances = full.utterances.filter(u => usedUtteranceIds.has(u.id));

const usedAssetIds = new Set();
const collectAssetRefs = value => {
  if (!value) return;
  if (typeof value === 'string') {
    if (/^(image|audio|video):/.test(value)) usedAssetIds.add(value);
    return;
  }
  if (Array.isArray(value)) {
    value.forEach(collectAssetRefs);
    return;
  }
  if (typeof value === 'object') {
    for (const v of Object.values(value)) collectAssetRefs(v);
  }
};
collectAssetRefs(utterances);
collectAssetRefs(clips);
collectAssetRefs(stops);
collectAssetRefs(scenes);

const assets = full.assets.filter(a => usedAssetIds.has(a.id));

const project = {
  schemaVersion: full.schemaVersion ?? 1,
  // Keep New Year project ID so ChroniclesApp applies the same music/ambience/game_wait audio rules.
  id: 'chronicles-new-year-2027',
  title: 'Лаборатория вселенных · Укороченное демо',
  tracks: full.tracks,
  assets,
  utterances,
  scenes,
  clips,
  stops,
  sequence,
  extras: [],
};

// Re-emit markdown text blocks for kept utterances
const blocks = new Map(
  [...source.matchAll(/\[ГОЛОС ЛОРДА ([^\]]+)\]\n([\s\S]*?)\n\[КОНЕЦ РЕПЛИКИ\]/g)].map(m => [m[1], m[0]])
);
const scriptSection = utterances
  .map(u => blocks.get(u.id) || `[ГОЛОС ЛОРДА ${u.id}]\n${u.text}\n[КОНЕЦ РЕПЛИКИ]`)
  .join('\n\n');

const markdown = `# Лаборатория вселенных · Укороченное демо\n\n${scriptSection}\n\n\`\`\`chronicles-config\n${JSON.stringify(project, null, 2)}\n\`\`\`\n`;

fs.writeFileSync(outPath, markdown, 'utf8');
console.log(
  `Built ${path.relative(root, outPath)}: ${scenes.length} scenes, ${stops.length} stop, ${utterances.length} utterances, ${clips.length} clips, ${assets.length} assets.`
);
