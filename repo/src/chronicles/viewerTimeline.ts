import type { Game, Project, RouteNode, Stop, Verdict } from './model';
import { groupLines, reactionCandidates } from './gameRound';
import { sceneDuration, utteranceRanges } from './timeline';

export interface ViewerChapter {
  id: string; title: string; start: number; duration: number;
  sceneId?: string; sceneTime?: number; sceneIds?: string[]; stopId?: string;
  /** Where a live speaker takes over with slides. */ liveStart?: number;
  /** Where a presentation or a recorded clip begins inside its scene. */ insertStart?: number;
  gameStart?: number; /** The question has been read, the answers are open. */ voteStart?: number; topic?: string; color?: number; interactiveDuration?: number;
  sticker?: 'logo' | 'speech' | 'punishment' | 'reward' | 'song';
}

// Only the batch rooms have a signal colour; the other chapters use white lamps.
export const ROOM_COLORS: Record<string, number> = {
  'ROOM-II': 0xff334e, 'ROOM-III': 0xffd34e, 'ROOM-IV': 0x56e38b,
};
export const NEUTRAL_COLOR = 0xffffff;

/** Seconds the game page (interactive_game/host.mjs, groups_card.mjs) adds around the lord's comments. */
export const HOST_CARDS = { groupLead: 2.5, groupTail: 1.2, groupsSummary: 8, verdict: 8.7, names: 6.5, score: 8 };

export const spokenSeconds = (project: Project, ids: string[]): number =>
  ids.reduce((sum, id) => sum + Math.max(0, project.utterances.find(u => u.id === id)?.duration ?? 0), 0);

/** The comments on the named groups, with the names and the summary on the game page. */
export function groupTalkSeconds(project: Project, game: Game, groups: string[], hosted: boolean): number {
  const cards = hosted ? groups.length * (HOST_CARDS.groupLead + HOST_CARDS.groupTail) + HOST_CARDS.groupsSummary : 0;
  return cards + groups.reduce((sum, id) => sum + spokenSeconds(project, groupLines(game, id).slice(0, 1)), 0);
}

/** What the lord is expected to say after the vote; the player replaces it by the real answer. */
export function plannedComments(project: Project, stop: Stop, hosted = false): number {
  const { game } = stop;
  if (game.groups) {
    const all = (game.options ?? []).map(o => o.id);
    return groupTalkSeconds(project, game, hosted ? all : all.slice(0, 1), hosted);
  }
  const event = game.revealAll ? 'reveal_all' : 'correct';
  const ids = reactionCandidates(game, { event, final: true }).slice(0, 1);
  if (game.revealAll) ids.push(...game.reactions.reveal ?? []);
  return spokenSeconds(project, ids) + (hosted ? HOST_CARDS.verdict + HOST_CARDS.names + HOST_CARDS.score : 0);
}

/** The introduction and the lord's comments count; the vote and live speeches cannot be known in advance. */
export function stopTimelineDuration(project: Project, stop: Stop, comments = plannedComments(project, stop)): { handoff: number; game: number; comments: number; total: number } {
  const handoff = sceneDuration(project, stop.handoffSceneId);
  const intro = new Set(stop.game.introIds);
  const game = Math.max(0, ...utteranceRanges(project, stop.gameSceneId).filter(r => intro.has(r.id)).map(r => r.end));
  return { handoff, game, comments, total: handoff + game + comments };
}

/** The questions of the evening in playing order. */
export function questionStops(project: Project): Stop[] {
  return project.sequence.flatMap(node => node.kind === 'stop' ? project.stops.filter(s => s.id === node.stopId) : []);
}

/** Those with a right answer: their number is the top score. */
export const scoredStops = (project: Project): Stop[] => questionStops(project).filter(s => !s.game.groups);

/** The questions that count now: those behind the current place of the film only if they were answered. */
export function countedQuestions(project: Project, played: Set<string>, route: number): number {
  const all = scoredStops(project);
  const counted = all.filter(s => played.has(s.id) || project.sequence.findIndex(n => n.kind === 'stop' && n.stopId === s.id) >= route);
  return counted.length || all.length;
}
/** What the lord says about the score of a shortened game; undefined when all the questions count. */
export function shortVerdict(project: Project, score: number, total: number): Verdict | undefined {
  if (!project.shortAward || total >= scoredStops(project).length) return undefined;
  const award = Math.ceil(total * project.shortAward.right / project.shortAward.of);
  return score <= 0 ? 'ZERO' : score >= total ? 'FULL' : score === award ? 'EXACT' : score > award ? 'OVER' : score === award - 1 ? 'NEAR' : 'LOW';
}
/** Of the score readings only one is played. */
export function isRouteSkipped(project: Project, node: RouteNode, score: number, total: number): boolean {
  if (node.kind !== 'scene') return false;
  const verdict = shortVerdict(project, score, total);
  return node.scoreFor !== undefined && (verdict !== undefined || node.scoreFor !== score) || node.verdictFor !== undefined && node.verdictFor !== verdict;
}

/** The share of right answers for the good and the bad ending; anything between is neutral. Change it only here.
 *  Two endings without the neutral one: the same share twice, { GOOD: .5, BAD: .5 } — a half and more is good. */
const ENDING_SHARE = { GOOD: 1, BAD: 0 };
export function newYearEnding(score: number, total: number, shares = ENDING_SHARE) {
  const share = total ? score / total : 0;
  return 'NY-END-' + (share >= shares.GOOD ? 'GOOD' : share <= shares.BAD ? 'BAD' : 'NEUTRAL');
}
export function projectEnding(project: Project, score: number, total: number) {
  const verdict = shortVerdict(project, score, total);
  if (verdict) return 'NY-END-' + (verdict === 'NEAR' ? 'NEUTRAL' : verdict === 'ZERO' || verdict === 'LOW' ? 'BAD' : 'GOOD');
  if (score === project.nearMissScore) return 'NY-END-NEUTRAL';
  const target = project.awardShare;
  return newYearEnding(score, total, target === undefined ? undefined : { GOOD: target, BAD: target });
}
export const isEnding = (sceneId?: string) => Boolean(sceneId?.startsWith('NY-END-'));

/** Viewer chapters group a stop, its continuation and its room without changing playback order. */

export function viewerTimeline(project: Project, score = 0, previewEnding?: string, comments = (stop: Stop) => plannedComments(project, stop), total = scoredStops(project).length) {
  const chapters: ViewerChapter[] = [], routeStarts: number[] = [], routeDurations: number[] = [];
  const earned = previewEnding ?? projectEnding(project, score, total);
  let questionNumber = 0;
  let cursor = 0, group: ViewerChapter | undefined;
  for (const route of project.sequence) {
    routeStarts.push(cursor);
    if (route.kind === 'stop') {
      const stop = project.stops.find(s => s.id === route.stopId);
      const room = project.scenes.find(s => s.id === stop?.roomSceneId);
      const timing = stop && stopTimelineDuration(project, stop, comments(stop));
      const duration = timing?.total ?? 0;
      routeDurations.push(duration);
      group = undefined;
      if (stop) {
        questionNumber++;
        const format = stop.game.groups ? 'Опрос' : stop.game.lordFormat ? stop.game.lordFormat : stop.game.kind === 'choice' ? 'Миллионер'
          : stop.game.kind === 'word' ? 'Поле чудес' : 'Что? Где? Когда?';
        const title = stop.topic ? '№' + questionNumber + ' · ' + format + ' · ' + stop.topic : room?.title ?? stop.label;
        group = { id: room?.id ?? stop.gameSceneId, title, topic: stop.topic, start: cursor, gameStart: cursor + (timing?.handoff ?? 0),
          voteStart: cursor + (timing?.handoff ?? 0) + (timing?.game ?? 0), duration,
          sceneIds: [stop.handoffSceneId, stop.gameSceneId], stopId: stop.id,
          color: ROOM_COLORS[room?.id ?? ''] ?? NEUTRAL_COLOR, interactiveDuration: duration };
        chapters.push(group);
      }
      cursor += duration;
      continue;
    }
    if (isRouteSkipped(project, route, score, total)) {
      routeDurations.push(0);
      continue;
    }
    // Preserve route indices for seeking, but count only the selected or earned ending.
    if (project.id === 'chronicles-new-year-2027' && isEnding(route.sceneId) && route.sceneId !== earned) {
      routeDurations.push(0);
      continue;
    }
    const scene = project.scenes.find(s => s.id === route.sceneId);
    const spoken = scene ? sceneDuration(project, scene.id) : 0;
    const insert = scene?.htmlClip;
    const duration = spoken + (insert ? insert.parts.reduce((sum, part) => sum + part, 0) : 0);
    routeDurations.push(duration);
    if (scene) {
      if (group && (scene.id === group.id || scene.kind === 'shared')) {
        group.sceneIds!.push(scene.id);
        group.duration += duration;
        if (scene.id === group.id) group = undefined;
      } else {
        group = undefined;
        chapters.push({ id: scene.id, title: scene.title, start: cursor, duration, ...(insert ? { insertStart: cursor + spoken } : {}), ...(insert?.live ? { liveStart: cursor + spoken } : {}),
          color: ROOM_COLORS[scene.id] ?? NEUTRAL_COLOR, ...(scene.kind === 'song' ? { sticker: 'song' as const } : {}) });
      }
    }
    cursor += duration;
  }
  return { chapters, routeStarts, routeDurations, total: cursor };
}

/** The clock stands during the vote and goes on with the comments: `commented` seconds of them have passed. */
export function stopTimelineTime(project: Project, stop: Stop, phase: string, time: number, commented = 0): number {
  const span = stopTimelineDuration(project, stop);
  if (phase === 'handoff') return Math.min(span.handoff, Math.max(0, time));
  if (phase === 'host') return span.handoff;
  if (phase === 'game_intro') return span.handoff + Math.min(span.game, Math.max(0, time));
  return span.handoff + span.game + commented;
}
