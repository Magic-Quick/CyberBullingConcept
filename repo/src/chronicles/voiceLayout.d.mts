import type { Project, Utterance } from './model';
export function readingSeconds(text: string): number;
export function hasVoice(project: Project, u: Utterance): boolean;
export function layoutScene(project: Project, sceneId: string): void;
export function prepareSilentLines(project: Project, playable?: (assetId: string) => boolean): void;
