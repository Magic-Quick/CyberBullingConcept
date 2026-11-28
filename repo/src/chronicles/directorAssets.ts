import type { Asset, Clip, Project } from './model';

export type SoundCategory = 'VOICE' | 'BASE' | 'DREAD' | 'PEACE' | 'GAME_THINK' | 'SFX';
export interface SoundOption { key: string; name: string; }
export interface SoundCatalog {
  ambient: readonly SoundOption[];
  dread: readonly SoundOption[];
  peace: readonly SoundOption[];
  effects: readonly SoundOption[];
}
export const SOUND_CATEGORY_NAMES: Record<SoundCategory, string> = {
  VOICE: 'Голос', BASE: 'Атмосфера', DREAD: 'Нагнетание', PEACE: 'Передышка',
  GAME_THINK: 'Музыка игры', SFX: 'Звуковые эффекты',
};
const TRACK_CHANNELS: Record<string, SoundCategory> = {
  A1: 'VOICE', A2: 'BASE', A3: 'DREAD', A4: 'PEACE', A5: 'GAME_THINK', A6: 'SFX',
};

export function soundCategory(project: Project, clip: Clip): SoundCategory {
  const track = project.tracks.find(t => t.id === clip.trackId);
  const channel = track?.channel?.trim().toUpperCase();
  if (channel && channel in SOUND_CATEGORY_NAMES) return channel as SoundCategory;
  return TRACK_CHANNELS[clip.trackId] ?? (clip.kind === 'voice' || track?.kind === 'voice' ? 'VOICE' : clip.kind === 'sfx' || track?.kind === 'sfx' ? 'SFX' : 'BASE');
}

/** Category membership comes from the sound catalog and actual project use. */
export function clipAssetChoices(project: Project, clip: Clip, catalog: SoundCatalog): Asset[] {
  if (!['voice', 'audio', 'sfx'].includes(clip.kind)) {
    return project.assets.filter(a => a.kind === 'image' || clip.kind === 'frame' && a.kind === 'video');
  }
  const category = soundCategory(project, clip);
  const members = new Map<string, Set<SoundCategory>>();
  const titles = new Map<string, string>();
  const assets = new Map(project.assets.filter(a => a.kind === 'audio').map(a => [a.id, a]));
  const add = (id: string | undefined, channel: SoundCategory) => {
    if (!id) return;
    const channels = members.get(id) ?? new Set<SoundCategory>();
    channels.add(channel); members.set(id, channels);
  };
  for (const [channel, options] of [
    ['BASE', catalog.ambient], ['DREAD', catalog.dread], ['PEACE', catalog.peace], ['SFX', catalog.effects],
  ] as const) {
    for (const option of options) {
      if (option.key === 'random') continue;
      const existing = project.assets.find(a => a.kind === 'audio' && a.key === option.key);
      const asset: Asset = existing ?? { id: 'audio:' + option.key, kind: 'audio', key: option.key };
      assets.set(asset.id, asset); titles.set(asset.id, option.name); add(asset.id, channel);
    }
  }
  const gameBeds = new Set(project.stops.map(s => s.game.thinkingAssetId));
  for (const source of project.clips) if (soundCategory(project, source) === 'GAME_THINK') gameBeds.add(source.assetId);
  for (const asset of assets.values()) {
    if (/\/voice\//i.test(asset.path ?? '') || asset.key === 'servotorization') add(asset.id, 'VOICE');
    if (/^dread_/i.test(asset.key ?? '')) add(asset.id, 'DREAD');
    if (/^peace_/i.test(asset.key ?? '')) add(asset.id, 'PEACE');
    if (/^(trailer_|braam_|melodic_tension_)/i.test(asset.key ?? '')) add(asset.id, 'SFX');
    if (/\/(millionaire|pole_chudes|chgk)\/audio\/|\/chronicles\/cues\//i.test(asset.path ?? '')) {
      add(asset.id, gameBeds.has(asset.id) ? 'GAME_THINK' : 'SFX');
    }
  }
  for (const utterance of project.utterances) add(utterance.audioAssetId, 'VOICE');
  for (const source of project.clips) {
    if (!source.assetId || !['voice', 'audio', 'sfx'].includes(source.kind)) continue;
    add(source.assetId, soundCategory(project, source));
    if (source.label && !titles.has(source.assetId)) titles.set(source.assetId, source.label);
  }
  for (const { game } of project.stops) {
    add(game.thinkingAssetId, 'GAME_THINK');
    for (const id of [game.correctAssetId, game.wrongAssetId, game.winAssetId]) add(id, 'SFX');
  }
  return [...assets.values()].filter(a => members.get(a.id)?.has(category)).map(a => ({
    ...a, label: titles.get(a.id) ?? a.label ?? a.key ?? a.path?.split('/').pop() ?? a.id,
  })).sort((a, b) => a.label!.localeCompare(b.label!, 'ru'));
}
