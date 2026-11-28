import type { Project, Stop } from './model';
import { resolveTime, utteranceRanges } from './timeline';

/** Reveals follow the film clock, including pauses, word edits and seeking. */
export function gamePresentation(project: Project, stop: Stop, time: number) {
  const game = stop.game;
  const ranges = utteranceRanges(project, stop.gameSceneId);
  const question = ranges.find(r => r.id === `${game.id}.ВОПРОС`)
    ?? ranges.find(r => game.introIds.includes(r.id)
      && project.utterances.find(u => u.id === r.id)?.text === game.question)
    ?? ranges.find(r => r.id === game.introIds[game.introIds.length - 1]);
  return {
    visible: Boolean(question && time >= question.start),
    options: (game.options ?? []).map(option => time >= (option.revealAt
      ? resolveTime(project, stop.gameSceneId, option.revealAt) ?? Infinity
      : question?.end ?? Infinity)),
  };
}
