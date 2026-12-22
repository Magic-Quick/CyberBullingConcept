import type { Project, Stop } from './model';
import { sceneDuration, utteranceRanges } from './timeline';

export interface ViewerChapter {
  id: string; title: string; start: number; duration: number;
  sceneId?: string; sceneTime?: number; sceneIds?: string[]; stopId?: string;
  color?: number; interactiveDuration?: number;
  sticker?: 'logo' | 'speech' | 'punishment' | 'reward' | 'song';
}

// Only the batch rooms have a signal colour; the other chapters use white lamps.
export const ROOM_COLORS: Record<string, number> = {
  'ROOM-II': 0xff334e, 'ROOM-III': 0xffd34e, 'ROOM-IV': 0x56e38b,
};
export const NEUTRAL_COLOR = 0xffffff;

/** Count the recorded introduction, never alternate answers or live waiting time. */
export function stopTimelineDuration(project: Project, stop: Stop): { handoff: number; game: number; total: number } {
  const handoff = sceneDuration(project, stop.handoffSceneId);
  const intro = new Set(stop.game.introIds);
  const game = Math.max(0, ...utteranceRanges(project, stop.gameSceneId).filter(r => intro.has(r.id)).map(r => r.end));
  return { handoff, game, total: handoff + game };
}

/** The questions of the evening in playing order. */
export function questionStops(project: Project): Stop[] {
  return project.sequence.flatMap(node => node.kind === 'stop' ? project.stops.filter(s => s.id === node.stopId) : []);
}

/** Those with a right answer: their number is the top score. */
export const scoredStops = (project: Project): Stop[] => questionStops(project).filter(s => !s.game.groups);

/** The share of right answers for the good and the bad ending; anything between is neutral. Change it only here.
 *  Two endings without the neutral one: the same share twice, { GOOD: .5, BAD: .5 } — a half and more is good. */
const ENDING_SHARE = { GOOD: 1, BAD: 0 };
export function newYearEnding(score: number, total: number, shares = ENDING_SHARE) {
  const share = total ? score / total : 0;
  return 'NY-END-' + (share >= shares.GOOD ? 'GOOD' : share <= shares.BAD ? 'BAD' : 'NEUTRAL');
}
export const isEnding = (sceneId?: string) => Boolean(sceneId?.startsWith('NY-END-'));

/** Viewer chapters group a stop, its continuation and its room without changing playback order. */

export function viewerTimeline(project: Project, score = 0, previewEnding?: string) {
  const chapters: ViewerChapter[] = [], routeStarts: number[] = [], routeDurations: number[] = [];
  const earned = previewEnding ?? newYearEnding(score, scoredStops(project).length);
  let cursor = 0, group: ViewerChapter | undefined;
  for (const route of project.sequence) {
    routeStarts.push(cursor);
    if (route.kind === 'stop') {
      const stop = project.stops.find(s => s.id === route.stopId);
      const room = project.scenes.find(s => s.id === stop?.roomSceneId);
      const duration = stop ? stopTimelineDuration(project, stop).total : 0;
      routeDurations.push(duration);
      group = undefined;
      if (stop) {
        group = { id: room?.id ?? stop.gameSceneId, title: room?.title ?? stop.label, start: cursor, duration,
          sceneIds: [stop.handoffSceneId, stop.gameSceneId], stopId: stop.id,
          color: ROOM_COLORS[room?.id ?? ''] ?? NEUTRAL_COLOR, interactiveDuration: duration };
        chapters.push(group);
      }
      cursor += duration;
      continue;
    }
    // Preserve route indices for seeking, but count only the selected or earned ending.
    if (project.id === 'chronicles-new-year-2027' && isEnding(route.sceneId) && route.sceneId !== earned) {
      routeDurations.push(0);
      continue;
    }
    const scene = project.scenes.find(s => s.id === route.sceneId);
    const duration = scene ? sceneDuration(project, scene.id) : 0;
    routeDurations.push(duration);
    if (scene) {
      if (group && (scene.id === group.id || scene.kind === 'shared')) {
        group.sceneIds!.push(scene.id);
        group.duration += duration;
        if (scene.id === group.id) group = undefined;
      } else {
        group = undefined;
        chapters.push({ id: scene.id, title: scene.title, start: cursor, duration,
          color: ROOM_COLORS[scene.id] ?? NEUTRAL_COLOR, ...(scene.kind === 'song' ? { sticker: 'song' as const } : {}) });
      }
    }
    cursor += duration;
  }
  return { chapters, routeStarts, routeDurations, total: cursor };
}

export function stopTimelineTime(project: Project, stop: Stop, phase: string, time: number): number {
  const span = stopTimelineDuration(project, stop);
  if (phase === 'handoff') return Math.min(span.handoff, Math.max(0, time));
  if (phase === 'host') return span.handoff;
  if (phase === 'game_intro') return span.handoff + Math.min(span.game, Math.max(0, time));
  return span.total;
}
