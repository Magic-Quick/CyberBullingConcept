import type { OpeningTiming } from './model';

/** Map the trailer clock onto the unchanged artwork/animation of the film. */
export function openingSourceTime(config: OpeningTiming, time: number): number {
  const points = config.timeMap;
  if (!points?.length) return time;
  if (time <= points[0].time) return points[0].sourceTime;
  for (let i = 1; i < points.length; i++) {
    const left = points[i - 1], right = points[i];
    if (time < right.time) return left.sourceTime + (right.sourceTime - left.sourceTime) *
      (time - left.time) / Math.max(.0001, right.time - left.time);
  }
  return points[points.length - 1].sourceTime;
}
