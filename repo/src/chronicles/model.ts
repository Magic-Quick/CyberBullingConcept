/** The authoring model is shared by playback, the director and Markdown storage. */
export interface Clip {
  /** Resume speech at this second of the jingle; its tail continues underneath. */
  speechResumeAfter?: number;
  /** Screenshots with the same group occupy stable, separate cells. */
  imageGroup?: string;
  /** Optional per-frame optical wipe transition (e.g. trailer cuts). */
  transition?: Scene['transition'];
}
export interface OpeningTiming {
  /** A shorter opening can share a scene with the rest of a linear trailer. */
  activeUntil?: number;
  /** Reuse the original animation, trimming its pauses rather than its artwork. */
  timeMap?: { time: number; sourceTime: number }[];
}
export interface Scene {
  /** In speech-free gaps, follow this music track's sample clock for beat cuts. */
  clockTrackId?: string;
  /** Optional standalone HTML clip launched automatically after the scene's spoken intro. */
  htmlClip?: { src: string; startSlide?: number;
    /** It plays inside the film: seconds of its parts on the timeline, from the start slide on. */
    parts: number[];
    /** Slides of a live speaker: a part waits for the speaker instead of ending by itself. */
    live?: boolean };
}
export type TrackKind = 'frame' | 'image' | 'nameplate' | 'screen' | 'subtitle' | 'voice' | 'audio' | 'sfx' | 'interactive';
export interface Track { id: string; label: string; kind: TrackKind; order: number; channel?: string; muted?: boolean; locked?: boolean; hidden?: boolean; }
export interface Asset { id: string; kind: 'image' | 'audio' | 'video'; key?: string; path?: string; label?: string; duration?: number; sha256?: string; }
export interface WordTiming { text: string; start: number; end: number; }
export interface Utterance { id: string; text: string; subtitleText?: string | null; speakerId?: string; audioAssetId?: string; duration?: number | null; words?: WordTiming[]; textHash?: string; audioTextHash?: string; sourceLine?: number; }
export interface TimeRef { type: 'scene' | 'utterance' | 'word'; offset: number; utteranceId?: string; wordIndex?: number; edge?: 'start' | 'end'; }
export interface Transform { x?: number; y?: number; width?: number; height?: number; scale?: number; rotation?: number; opacity?: number; crop?: { x: number; y: number; width: number; height: number }; }
export interface EnvelopePoint { time: number; value: number; }
export interface Clip { id: string; sceneId: string; trackId: string; kind: TrackKind; label?: string; assetId?: string; utteranceId?: string; start: TimeRef; end?: TimeRef; duration?: number; sourceIn?: number; sourceOut?: number; gain?: number; voiceDuck?: number; duckBaseTo?: number; audioCommand?: { action: 'silence' | 'duck'; channel: string; gain?: number }; cleanExposure?: number; layout?: 'character' | 'location' | 'screenshot' | 'manual'; screenStyle?: 'location' | 'title' | 'trailer' | 'trailer-line'; avatarAssetId?: string; typewriter?: boolean; loop?: boolean; locked?: boolean; playToEnd?: boolean; pauseSpeech?: boolean; fadeIn?: number; fadeOut?: number; transform?: Transform; text?: string; title?: string; color?: string; event?: string; enabled?: boolean; envelope?: EnvelopePoint[]; }
export interface OpeningConfig extends OpeningTiming { trackKey:'desolate_cry'|'titan_forge';logoDisperseTime:number;logoFadeOutTime:number;titleDropTime:number;titleFadeOutTime:number;cycleStartTime:number;cycleFadeOutTime:number;introEndTime:number;disclaimerStart:number;disclaimerTypeEnd:number;disclaimerHoldEnd:number;disclaimerFadeEnd:number;disclaimerText:string;skullLogoKey:string;studioLogoKey:string;seriesLogoKey?:string;studiosText:string;presentsText:string;seriesSubtitle?:string;cycleText?:string; }
export interface Scene { id: string; title: string; kind: 'intro' | 'room' | 'shared' | 'handoff' | 'game' | 'verdict' | 'epilogue' | 'song'; utteranceIds: string[]; duration: number; opening?:OpeningConfig; transition?:{type:'cut'|'line_lr'|'line_rl'|'line_tb'|'circle_iris'|'circle_iris_corner';duration:number;randomSound?:boolean}; }
export interface GameOption { id: string; text: string; correct?: boolean; revealAt?: TimeRef; /** «Лорд делит на группы»: what the lord calls those who chose it. */ nickname?: string; }
export type GameShow = 'millionaire' | 'pole_chudes' | 'chgk';
export type GameGraphic = 'question' | 'answer' | 'selected' | 'correct' | 'wrong' | 'tile' | 'ring';
export interface Game { /** Lines of the introduction that only make sense when somebody has drawn in the contest before it. */ drawnIntroIds?: string[]; id: string; kind: 'choice' | 'word' | 'free'; show?: GameShow; lordFormat?: string; graphics?: Partial<Record<GameGraphic,string>>; question: string; answer?: string; acceptedAnswers?: string[]; options?: GameOption[]; maxWrong?: number | null; revealAll?: boolean; /** «Лорд делит на группы»: no right answer, no points; reactions group.A, group.B… */ groups?: boolean; introIds: string[]; reactions: Record<string, string[]>; contextAssetId?: string; thinkingAssetId?: string; correctAssetId?: string; wrongAssetId?: string; winAssetId?: string; }
export interface MemoryClip { label: string; src: string; startSlide?: number; }
export interface Stop { topic?: string; hostCue?: string; holdHandoffFrame?: boolean; /** Nobody speaks live here: the question starts by itself after the handoff scene. */ autoStart?: boolean; /** Optional standalone HTML memory clips playable during a live host break. */ memories?: MemoryClip[]; id: string; label: string; theme: string; handoffSceneId: string; gameSceneId: string; /** The story after the question; a question may have none. */ roomSceneId?: string; game: Game; }
export type Verdict = 'ZERO' | 'LOW' | 'NEAR' | 'EXACT' | 'OVER' | 'FULL';
export type RouteNode = { kind: 'scene'; sceneId: string; scoreFor?: number; /** The same moment when some of the scored questions were skipped. */ verdictFor?: Verdict } | { kind: 'stop'; stopId: string };
export interface NavigationCue {id:string;sceneId:string;title:string;sticker:'logo'|'speech'|'punishment'|'reward';at:TimeRef;}
export interface Project { nearMissScore?: number; awardShare?: number; /** The award when some of the scored questions were skipped: this share of the played ones, rounded up. */ shortAward?: { right: number; of: number }; schemaVersion: 1; id: string; title: string; sourceScript?: string; subtitleStyle?: 'verse'; tracks: Track[]; assets: Asset[]; utterances: Utterance[]; scenes: Scene[]; clips: Clip[]; stops: Stop[]; sequence: RouteNode[]; extras?: RouteNode[]; navigation?:NavigationCue[]; }
export interface Diagnostic { severity: 'error' | 'warning'; code: string; message: string; id?: string; }

export const DEFAULT_TRACKS: Track[] = [
  { id: 'V1', label: 'Основной кадр', kind: 'frame', order: 1 },
  { id: 'V2', label: 'Скриншоты', kind: 'image', order: 2 },
  { id: 'V3', label: 'Имена и титулы', kind: 'nameplate', order: 3 },
  { id: 'V4', label: 'Экранные подписи', kind: 'screen', order: 4 },
  { id: 'T1', label: 'Субтитры', kind: 'subtitle', order: 5 },
  { id: 'A1', label: 'Голос', kind: 'voice', channel: 'VOICE', order: 6 },
  { id: 'A2', label: 'Атмосфера', kind: 'audio', channel: 'BASE', order: 7 },
  { id: 'A3', label: 'Нагнетание', kind: 'audio', channel: 'DREAD', order: 8 },
  { id: 'A4', label: 'Передышка', kind: 'audio', channel: 'PEACE', order: 9 },
  { id: 'A5', label: 'Музыка игры', kind: 'audio', channel: 'GAME_THINK', order: 10 },
  { id: 'A6', label: 'Звуковые эффекты', kind: 'sfx', channel: 'SFX', order: 11 },
  { id: 'I1', label: 'Живые блоки и игры', kind: 'interactive', order: 12 },
];
