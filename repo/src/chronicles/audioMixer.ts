import type { Clip, Project } from './model';
import { clipRange, resolveTime } from './timeline';

interface Sound {
  audio: HTMLAudioElement; clip: Clip; url: string; failed: boolean; target: number;
  pendingPlay: boolean; audible: boolean; metadata: () => void; error: () => void; timelineStart:number; timelineEnd:number;
  smoothedVolume?: number;
  selectedTrack?: string;
  musicPaused?: boolean;
  wantsPlayback?: boolean; retryAt?: number;
}
interface Bed extends Sound {
  identity: string; gain: number; once: boolean; project?: Project; ownedClip?: Clip;
  elapsed: number; lastClock: number; active: boolean; commandStart: number;
}
interface AudioControl { clip: Clip; start: number; }
const AUDIO_KINDS = new Set(['voice', 'audio', 'sfx']);
const PRELOAD_LIMIT = 16;
const clamp = (value: number) => Math.max(0, Math.min(1, value));
function trackAllowed(project: Project | undefined, clip: Clip | undefined): boolean {
  if (!clip) return true;
  const track = project?.tracks.find(t => t.id === clip.trackId);
  return clip.enabled !== false && !track?.hidden && !track?.muted;
}
function channel(project: Project | undefined, clip: Clip): string | undefined {
  return (project?.tracks.find(t => t.id === clip.trackId)?.channel || ({ A2: 'BASE', A3: 'DREAD', A4: 'PEACE', A5: 'GAME_THINK' } as Record<string, string>)[clip.trackId])?.trim().toUpperCase();
}
/** BASE gain ceiling before envelope/master/voice duck; absent preserves the normal mix. */
function baseCeiling(clip: Clip | undefined): number | undefined {
  const value = clip?.duckBaseTo;
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1 ? value : undefined;
}
function sourceLength(project: Project | undefined, clip: Clip | undefined, audio?: HTMLAudioElement): number | undefined {
  const start = clip?.sourceIn || 0;
  const asset = project?.assets.find(a => a.id === clip?.assetId);
  const utterance = project?.utterances.find(u => u.id === clip?.utteranceId);
  const actual = audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : undefined;
  const ends = [clip?.sourceOut, asset?.duration, utterance?.duration, actual].filter((value): value is number => typeof value === 'number' && Number.isFinite(value));
  return ends.length ? Math.max(0, Math.min(...ends) - start) : undefined;
}
function envelope(clip: Clip | undefined, local: number): number {
  const points = clip?.envelope?.filter(p => Number.isFinite(p.time) && Number.isFinite(p.value)).slice().sort((a, b) => a.time - b.time);
  if (!points?.length) return 1;
  if (local <= points[0].time) return points[0].value;
  for (let i = 1; i < points.length; i++) {
    const left = points[i - 1], right = points[i];
    if (local < right.time) return left.value + (right.value - left.value) * (local - left.time) / Math.max(.0001, right.time - left.time);
  }
  return points[points.length - 1].value;
}

/** One owner per sound; the director and public player execute identical clip parameters. */
export class AudioMixer {
  private sounds = new Map<string, Sound>();
  private oneShots = new Map<string, { sound: Sound; project: Project }>();
  private ambience: { sound: Sound; project: Project } | null = null;
  private bed: Bed | null = null;
  private paused = true;
  private playedSfx = new Set<string>();
  private missingVoice = new Set<string>();
  private failedKeys = new Set<string>();
  private epoch = '';
  private activeKeys = new Set<string>();
  private controls: AudioControl[] = [];
  private controlTime = 0;
  private voiceActive = false;
  private lastSyncAt = 0;
  private preloaded = new Map<string, HTMLAudioElement>();
  voiceVolume = 1; musicVolume = .5; effectsVolume = .5; muted = false;
  onPlaybackBlocked: () => void = () => {};
  onAudioError: (id: string, kind?: Clip['kind']) => void = () => {};
  constructor(private readonly url: (id: string) => string | undefined) {}

  private voteCountdown = false;
  setVoteCountdown(active: boolean): void {
    if (this.voteCountdown === active) return;
    this.voteCountdown = active;
    const sound = this.ambience?.sound;
    if (sound) this.transport(sound, !!sound.wantsPlayback, () => this.ambience?.sound === sound);
  }

  private currentMusic(): Sound | undefined {
    return this.ambience?.sound ?? this.bed ??
      [...this.sounds.values()].find(s => s.clip.kind === 'audio' && s.clip.trackId === 'A2');
  }

  get musicStatus() {
    const sound = this.currentMusic();
    if (!sound) return null;
    return { id: sound.selectedTrack ?? sound.clip.assetId, paused: !!sound.musicPaused,
      playing: !sound.audio.paused && !sound.audio.ended && sound.audio.readyState >= 3,
      silent: this.muted || sound.audio.volume === 0, failed: sound.failed,
      locked: Boolean(sound.clip.locked) };
  }

  // Keep the original cue as owner so transitions, ducking and fades still follow the film.
  controlMusic(trackId?: string): void {
    const sound = this.currentMusic();
    if (!sound || sound.clip.locked) return;
    if (trackId) {
      const url = this.url(trackId);
      if (!url) return;
      sound.selectedTrack = trackId;
      sound.musicPaused = false;
      sound.audio.src = url;
      sound.audio.loop = true;
    } else {
      sound.musicPaused = !sound.musicPaused;
    }
    this.transport(sound, !!sound.wantsPlayback, () => this.currentMusic() === sound);
  }

  private blocksSpeech(sound:Sound):boolean {
    return Boolean(sound.clip.pauseSpeech && !sound.failed && !sound.audio.ended &&
      (sound.clip.speechResumeAfter===undefined || sound.audio.currentTime<sound.clip.speechResumeAfter));
  }
  get speechBlocked(): boolean {
    for(const {sound} of this.oneShots.values())if(!sound.failed&&!sound.audio.ended)return this.blocksSpeech(sound);
    return false;
  }

  /** Transfer the running BASE sample into the live handoff, without restarting it. */
  holdAmbience(project: Project, sceneId?:string, assetPrefix=''): void {
    const clip=sceneId?project.clips.find(c=>c.sceneId===sceneId&&c.kind==='audio'&&c.assetId?.startsWith(assetPrefix)&&c.loop&&c.enabled!==false&&channel(project,c)==='BASE'):undefined;
    if(sceneId&&!clip){this.clearAmbience();return;}
    const source=[...this.sounds.entries()].find(([,s])=>s.clip.kind==='audio'&&s.clip.loop&&channel(project,s.clip)==='BASE'&&!s.failed&&(!clip||s.clip.assetId===clip.assetId));
    if(source){const [key,sound]=source;this.sounds.delete(key);this.clearAmbience();this.ambience={sound,project};return;}
    if(this.ambience&&(!clip||this.ambience.sound.clip.assetId===clip.assetId))return;
    const owner=clip??project.clips.find(c=>c.kind==='audio'&&c.assetId&&c.loop&&channel(project,c)==='BASE');
    const url=owner?.assetId?this.url(owner.assetId):undefined;if(!owner||!url)return;
    this.clearAmbience();const sound=this.createSound({...owner},url,candidate=>this.ambience?.sound===candidate);this.ambience={sound,project};
  }
  /** A live speaker talks over the music: it stays as quiet as under the Lord. */
  liveSpeech=false;
  syncAmbience(playing:boolean,voiceActive=this.voiceActive):void{
    voiceActive||=this.liveSpeech;
    const entry=this.ambience;if(!entry)return;const {sound,project}=entry;
    sound.audio.loop=true;
    // Loop only the authored excerpt, not the whole recording around it.
    // The file itself wraps to zero, so a missing sourceOut needs no check here.
    const from=sound.clip.sourceIn||0,end=sound.clip.sourceOut??Infinity;
    if(sound.audio.currentTime<from-.02||sound.audio.currentTime>=end){sound.target=from;this.seek(sound);}
    sound.audio.volume=this.muted||!trackAllowed(project,sound.clip)?0:clamp((sound.clip.gain??.15)*this.musicVolume*(voiceActive?(sound.clip.voiceDuck??.25):1)*(this.oneShots.size?.2:1));
    this.transport(sound,playing,()=>this.ambience===entry);
  }
  clearAmbience():void{const previous=this.ambience;this.ambience=null;if(previous)this.release(previous.sound);}

  // Collect the current frame's sources before starting any of them.
  private batch?: Map<Sound, () => boolean>;
  private activeFrame: Sound[] = [];
  private synchronized = false;
  private unresolved = false;
  beginFrame(): void {
    this.synchronized = true;
    this.unresolved = false;
    this.batch = new Map();
  }
  finishFrame(waitForPicture: boolean): boolean {
    const batch = this.batch!;
    this.batch = undefined;
    const entries = [...batch].filter(([,current]) => current());
    this.activeFrame = entries.map(([sound]) => sound).filter(s => s.wantsPlayback &&
      !s.musicPaused && !(this.voteCountdown && s === this.ambience?.sound));
    const hold = waitForPicture || this.buffering;
    for (const [sound,current] of entries) {
      if (hold) sound.audio.pause();
      else this.transport(sound, !!sound.wantsPlayback, current);
    }
    return hold;
  }
  get buffering(): boolean {
    if (this.synchronized) return this.unresolved || this.activeFrame.some(s =>
      !s.audio.ended && (s.failed || s.audio.seeking || s.audio.readyState < 3));
    return [...this.sounds.values()].some(s => s.clip.kind === 'voice' && s.audible && !s.failed && s.audio.readyState < 3);
  }

  /** The sample clock drives speech, including an MP3's physical end/padding. */
  voiceTime(utteranceId:string|undefined):number|null{return this.sampleTime([...this.sounds.values()].find(s=>s.clip.kind==='voice'&&s.clip.utteranceId===utteranceId));}
  clipTime(clipId:string):number|null{return this.sampleTime([...this.sounds.values()].find(s=>s.clip.id===clipId));}
  private sampleTime(sound:Sound|undefined):number|null{if(!sound||sound.failed||!sound.audible||sound.audio.readyState<2)return null;return sound.audio.ended?sound.timelineEnd:Math.min(sound.timelineEnd,sound.timelineStart+Math.max(0,sound.audio.currentTime-(sound.clip.sourceIn??0)));}

  private release(sound: Sound): void {
    // Clearing src may itself dispatch events; remove listeners and owner before doing it.
    sound.audio.removeEventListener('loadedmetadata', sound.metadata);
    sound.audio.removeEventListener('error', sound.error);
    sound.audio.pause(); sound.audio.removeAttribute('src'); sound.audio.load();
  }
  private seek(sound: Sound): void {
    if (sound.selectedTrack) return;
    if (sound.audio.readyState < 1) return;
    if (this.synchronized && Math.abs(sound.audio.currentTime - sound.target) < .001) return;
    try { sound.audio.currentTime = Math.max(0, sound.target); } catch { /* The sole metadata listener retries the latest target. */ }
  }
  private createSound(clip: Clip, url: string, current: (sound: Sound) => boolean): Sound {
    const audio = this.preloaded.get(url) ?? new Audio(url); audio.preload = 'auto';
    this.preloaded.delete(url);
    const sound: Sound = { audio, clip, url, failed: false, target: clip.sourceIn || 0, pendingPlay: false, audible: false, metadata: () => {}, error: () => {},timelineStart:0,timelineEnd:Infinity };
    sound.metadata = () => { if (current(sound)) this.seek(sound); };
    sound.error = () => {
      if (!current(sound) || sound.failed) return;
      sound.failed = true;
      if (this.synchronized) {
        sound.retryAt = performance.now() + 1500;
        return;
      }
      this.failedKeys.add(`${this.epoch}:${sound.clip.id}`);
      if (sound.clip.kind === 'voice') this.onAudioError(sound.clip.id, 'voice');
    };
    audio.addEventListener('loadedmetadata', sound.metadata);
    audio.addEventListener('error', sound.error);
    return sound;
  }
  private transport(sound: Sound, playing: boolean, current: () => boolean): void {
    sound.wantsPlayback = playing;
    if (this.batch) {
      if (sound.failed && performance.now() >= (sound.retryAt ?? 0)) {
        sound.failed = false;
        sound.audio.load();
      }
      this.batch.set(sound,current);
      return;
    }
    if (!playing || sound.musicPaused || (this.voteCountdown && sound === this.ambience?.sound)) { sound.audio.pause(); return; }
    if (sound.failed || sound.pendingPlay || !sound.audio.paused || sound.audio.ended) return;
    sound.pendingPlay = true;
    void sound.audio.play().catch((error: unknown) => {
      if (!current() || this.paused || !sound.wantsPlayback) return;
      if (error instanceof DOMException) {
        if (error.name === 'AbortError') return;
        if (error.name === 'NotAllowedError') {
          this.onPlaybackBlocked();
          return;
        }
      }
      sound.error();
    }).finally(() => { sound.pendingPlay = false; });
  }

  /** Commands change gain, never ownership or source position. A later source reopens its channel. */
  private commandCeiling(clip: Clip, project?: Project, fallbackStart = 0): number | undefined {
    if (clip.kind !== 'audio') return undefined;
    const sourceStart = project && clip.sceneId ? resolveTime(project, clip.sceneId, clip.start) ?? fallbackStart : fallbackStart;
    const sourceChannel = channel(project, clip);
    let latest: AudioControl | undefined;
    for (const control of this.controls) {
      if (clip.sceneId && control.clip.sceneId !== clip.sceneId || control.start < sourceStart) continue;
      const command = control.clip.audioCommand!;
      const target = command.channel.trim().toUpperCase();
      if (target !== 'ALL_MUSIC' && target !== sourceChannel) continue;
      if (!latest || control.start >= latest.start) latest = control;
    }
    if (!latest) return undefined;
    const command = latest.clip.audioCommand!;
    return command.action === 'silence' ? 0 : typeof command.gain === 'number' && Number.isFinite(command.gain) ? clamp(command.gain) : .05;
  }

  private applyVolume(sound: Sound, target: number, immediate: boolean, dt: number): void {
    const v = clamp(target);
    if (immediate || this.muted || dt <= 0 || dt > 0.25 || sound.smoothedVolume === undefined) {
      sound.smoothedVolume = v;
    } else {
      const alpha = 1 - Math.exp(-12 * dt);
      sound.smoothedVolume += (v - sound.smoothedVolume) * alpha;
      if (Math.abs(v - sound.smoothedVolume) < 0.002) sound.smoothedVolume = v;
    }
    sound.audio.volume = clamp(sound.smoothedVolume);
  }
  /** Downloads sounds before their moment. createSound() takes the loaded element itself. */
  preload(urls: string[]): void {
    for (const url of urls) {
      if (this.preloaded.has(url)) continue;
      const audio = new Audio(url); audio.preload = 'auto';
      this.preloaded.set(url, audio);
      audio.addEventListener('error', () => { if (this.preloaded.get(url) === audio) this.preloaded.delete(url); });
    }
    for (const [url, audio] of this.preloaded) {
      if (this.preloaded.size <= PRELOAD_LIMIT) break;
      this.preloaded.delete(url); audio.removeAttribute('src'); audio.load();
    }
  }
  sync(project: Project, clips: Clip[], time: number, playing: boolean, epoch: string, seek = false): void {
    const nowMs = performance.now();
    const dt = this.lastSyncAt > 0 ? Math.max(0, (nowMs - this.lastSyncAt) / 1000) : 0;
    this.lastSyncAt = nowMs;
    this.paused = !playing;
    if (this.epoch !== epoch) {
      const old = [...this.sounds.values()]; this.sounds.clear(); old.forEach(s => this.release(s));
      this.playedSfx.clear(); this.missingVoice.clear(); this.failedKeys.clear(); this.epoch = epoch;
    }
    const keep = new Set<string>();
    // The handoff can still list the loop already owned by holdAmbience.
    // Compare the authored asset even when the host has switched its playback source.
    const heldAsset = this.ambience?.sound.clip.assetId;
    const eligible = clips.filter(c => AUDIO_KINDS.has(c.kind) && trackAllowed(project, c) &&
      !(heldAsset && c.kind === 'audio' && c.loop && c.assetId === heldAsset && channel(project, c) === 'BASE'));
    this.controlTime = time;
    this.controls = eligible.flatMap(clip => {
      if (clip.kind !== 'audio' || clip.assetId || !clip.audioCommand || !['silence', 'duck'].includes(clip.audioCommand.action)) return [];
      const range = clipRange(project, clip);
      return range && time >= range.start && time < range.end ? [{ clip, start: range.start }] : [];
    });
    this.activeKeys = new Set(eligible.map(c => `${epoch}:${c.id}`));
    const audibleAt = (c: Clip): boolean => {
      if (!c.assetId || !this.url(c.assetId) || this.failedKeys.has(`${epoch}:${c.id}`)) return false;
      const range = clipRange(project, c), length = sourceLength(project, c, this.sounds.get(`${epoch}:${c.id}`)?.audio);
      return Boolean(range && time >= range.start && time < Math.min(range.end, !c.loop && length !== undefined ? range.start + length : Infinity));
    };
    const voiceActive = eligible.some(c => c.kind === 'voice' && audibleAt(c));
    this.voiceActive = voiceActive;
    const willPlaySfx = (c: Clip): boolean => c.kind !== 'sfx' || !seek && (!this.playedSfx.has(`${epoch}:${c.id}`) || this.sounds.has(`${epoch}:${c.id}`));
    const dramatic = eligible.filter(c => ['DREAD', 'PEACE'].includes(channel(project, c) || '') && audibleAt(c) && willPlaySfx(c));
    // The newest cue wins, independently of the visual/audio track ordering.
    const chosenDramatic = dramatic.reduce<Clip | undefined>((latest, cue) => !latest || (clipRange(project, cue)?.start ?? -Infinity) >= (clipRange(project, latest)?.start ?? -Infinity) ? cue : latest, undefined);
    // A one-shot may explicitly request temporary ducking; ordinary SFX never add it.
    const duckingSfx = eligible.filter(c => c.kind === 'sfx' && baseCeiling(c) !== undefined && audibleAt(c) && willPlaySfx(c));
    const chosenSfx = duckingSfx.reduce<Clip | undefined>((latest, cue) => !latest || (clipRange(project, cue)?.start ?? -Infinity) >= (clipRange(project, latest)?.start ?? -Infinity) ? cue : latest, undefined);
    const ceilings = [baseCeiling(chosenDramatic), baseCeiling(chosenSfx)].filter((value): value is number => value !== undefined);
    const duckBaseTo = ceilings.length ? Math.min(...ceilings) : undefined;
    for (const clip of eligible) {
      if (!clip.assetId) continue;
      const cueChannel = channel(project, clip);
      if (['DREAD', 'PEACE'].includes(cueChannel || '') && chosenDramatic?.id !== clip.id) continue;
      if (cueChannel === 'GAME_THINK' && this.bed) continue;
      const key = `${epoch}:${clip.id}`;
      if (this.failedKeys.has(key)) continue;
      if (clip.kind === 'sfx' && clip.playToEnd && !clip.loop) {
        if (seek) { this.playedSfx.add(key); continue; }
        const range = clipRange(project, clip), url = this.url(clip.assetId);
        if (!playing || !url || !range || time < range.start || time >= range.end || this.playedSfx.has(key)) continue;
        this.playedSfx.add(key);
        if (!this.oneShots.has(key)) {
          const sound = this.createSound(clip, url, candidate => this.oneShots.get(key)?.sound === candidate);
          // Full jingles own their sample clock, independent of speech/branch time.
          sound.target = 0; sound.audio.loop = false;
          this.oneShots.set(key, { sound, project });
        }
        continue;
      }
      let sound = this.sounds.get(key);
      if (clip.kind === 'sfx') {
        if (seek) { this.playedSfx.add(key); continue; }
        // Pause keeps an existing one-shot. A not-yet-started one-shot is not consumed.
        if (!sound && (!playing || this.playedSfx.has(key))) continue;
      }
      const url = this.url(clip.assetId);
      if (!url) {
        if (this.synchronized) { this.unresolved = true; continue; }
        if (clip.kind === 'voice' && !this.missingVoice.has(key)) {
          this.missingVoice.add(key);
          queueMicrotask(() => { if (this.epoch === epoch && this.activeKeys.has(key)) this.onAudioError(clip.id, 'voice'); });
        }
        continue;
      }
      const range = clipRange(project, clip);
      if (!range || time < range.start) continue;
      const local = Math.max(0, time - range.start), source = clip.sourceIn || 0;
      const length = sourceLength(project, clip, sound?.audio);
      const end = !clip.loop && length !== undefined ? Math.min(range.end, range.start + length) : range.end;
      if (time >= end || end <= range.start) continue;
      if (sound && sound.url !== url) { this.sounds.delete(key); this.release(sound); sound = undefined; }
      const initialSound=!sound;
      if (!sound) {
        sound = this.createSound(clip, url, candidate => this.sounds.get(key) === candidate || this.ambience?.sound === candidate);
        this.sounds.set(key, sound); if (clip.kind === 'sfx') this.playedSfx.add(key);
      }
      keep.add(key); sound.clip = clip; sound.audible = true; sound.timelineStart=range.start;sound.timelineEnd=end;
      const audio = sound.audio; audio.loop = Boolean(sound.selectedTrack || clip.loop);
      sound.target = source + (clip.loop && length && length > 0 ? local % length : local);
      const outsideSource = audio.currentTime < source - .02 || length !== undefined && audio.currentTime >= source + length;
      // A delayed animation frame must not rewind speech repeatedly. Explicit
      // seeking still applies; normal playback follows the audio sample clock.
      if (seek || outsideSource || initialSound) this.seek(sound);
      let gain = clip.gain ?? 1;
      if (cueChannel === 'BASE' && duckBaseTo !== undefined) gain = Math.min(gain, duckBaseTo);
      const commandGain = this.commandCeiling(clip, project);
      if (commandGain !== undefined) gain = Math.min(gain, commandGain);
      gain *= envelope(clip, local);
      if (clip.fadeIn) gain *= Math.min(1, local / clip.fadeIn);
      if (clip.fadeOut) gain *= Math.min(1, Math.max(0, (end - time) / clip.fadeOut));
      // Cinematic gains were calibrated by AmbientManager at master .85 and -7 dB
      // speech ducking. Applying BASE's .2 again made every dread/peace cue disappear.
      const cinematic=['DREAD','PEACE'].includes(cueChannel??'');
      const master = clip.kind === 'voice' ? this.voiceVolume : clip.kind === 'sfx' ? this.effectsVolume : cinematic ? this.musicVolume/.85 : this.musicVolume;
      const speechDuck=voiceActive&&commandGain===undefined&&clip.kind!=='voice'?(clip.voiceDuck??(clip.kind==='audio'?(cinematic ? .45 : .2):1)):1;
      this.applyVolume(sound, this.muted ? 0 : clamp(gain * master * speechDuck), initialSound || seek, dt);
      this.transport(sound, playing&&!(clip.kind==='voice'&&this.speechBlocked), () => this.epoch === epoch && this.sounds.get(key) === sound);
    }
    for (const [key, sound] of this.sounds) if (!keep.has(key)) { this.sounds.delete(key); this.release(sound); }
    this.syncOneShots(playing, voiceActive);
    if(this.speechBlocked)for(const sound of this.sounds.values())if(sound.clip.kind==='voice')this.transport(sound,false,()=>true);
    this.syncAmbience(playing,voiceActive);
    this.syncBed(playing, voiceActive);
  }

  /** Trigger a scene-attached one-shot SFX (e.g. applause on host continue) that survives scene transitions. */
  playOneShot(project: Project, clip: Clip, key: string): void {
    const url = clip.assetId ? this.url(clip.assetId) : undefined;
    if (!url || this.oneShots.has(key)) return;
    const sound = this.createSound(clip, url, candidate => this.oneShots.get(key)?.sound === candidate);
    sound.target = clip.sourceIn || 0;
    sound.audio.loop = false;
    this.oneShots.set(key, { sound, project });
    this.syncOneShots(true, this.voiceActive);
  }

  /** Complete jingles in event order, even after the game advances to narration. */
  syncOneShots(playing: boolean, voiceActive = this.voiceActive): void {
    this.paused = !playing;
    let head = true;
    for (const [key, entry] of this.oneShots) {
      const { sound, project } = entry;
      if ((!this.synchronized && sound.failed) || sound.audio.ended) { this.oneShots.delete(key); this.release(sound); continue; }
      const active = head; head = false;
      const allowed = trackAllowed(project, sound.clip);
      sound.audio.volume = this.muted || !allowed ? 0 : clamp((sound.clip.gain ?? 1) * this.effectsVolume * (voiceActive&&!this.blocksSpeech(sound) ? (sound.clip.voiceDuck??.4) : 1));
      this.transport(sound, playing && active, () => this.oneShots.get(key) === entry);
    }
  }

  /** The game state owns its bed across waiting and reactions, independently of branch time. */
  setGameBed(id: string | undefined, gain = .2, once = false, clip?: Clip, project?: Project): void {
    if (!id) { this.clearBed(); return; }
    const url = this.url(id); if (!url) { this.clearBed(); return; }
    const identity = `${clip?.id || id}:${id}`;
    if (!this.bed || this.bed.identity !== identity || this.bed.url !== url) {
      this.clearBed();
      const ownerClip: Clip = clip || { id: `bed:${id}`, sceneId: '', trackId: 'A5', kind: 'audio', assetId: id, start: { type: 'scene', offset: 0 } };
      const base = this.createSound(ownerClip, url, candidate => this.bed === candidate);
      this.bed = Object.assign(base, { identity, gain, once, project, ownedClip: clip, elapsed: 0, lastClock: performance.now(), active: false, commandStart: this.controlTime });
    }
    const bed = this.bed;
    bed.clip = clip || bed.clip; bed.ownedClip = clip; bed.project = project; bed.gain = gain; bed.once = once;
    bed.audio.loop = bed.selectedTrack ? true : once ? false : clip?.loop ?? true;
    this.syncBed(!this.paused, this.voiceActive);
  }
  private syncBed(playing: boolean, voiceActive: boolean): void {
    const bed = this.bed; if (!bed) return;
    const clip = bed.ownedClip, source = clip?.sourceIn || 0;
    const length = sourceLength(bed.project, clip, bed.audio), loop = bed.audio.loop;
    const now = performance.now();
    if (bed.active && !bed.audio.paused && !bed.failed && bed.audio.readyState >= 3) bed.elapsed += Math.max(0, (now - bed.lastClock) / 1000);
    bed.lastClock = now;
    const allowed = trackAllowed(bed.project, clip);
    let end = clip?.duration !== undefined && clip.duration > 0 ? clip.duration : undefined;
    if (end === undefined && clip?.duration !== 0 && clip?.end && bed.project) { const r = clipRange(bed.project, clip); if (r && r.end > r.start) end = r.end - r.start; }
    if (!loop && length !== undefined) end = end === undefined ? length : Math.min(end, length);
    const complete = end !== undefined && bed.elapsed >= end || bed.audio.ended && !loop;
    bed.active = playing && allowed && !complete;
    bed.audible = allowed;
    bed.target = source + (loop && length && length > 0 ? bed.elapsed % length : bed.elapsed);
    const outsideSource = bed.audio.currentTime < source - .02 || length !== undefined && bed.audio.currentTime >= source + length;
    if (outsideSource || bed.elapsed === 0 && Math.abs(bed.audio.currentTime - source) > .02) this.seek(bed);
    const commandGain = this.commandCeiling(clip || bed.clip, bed.project, bed.commandStart);
    let gain = clip?.gain ?? bed.gain;
    if (commandGain !== undefined) gain = Math.min(gain, commandGain);
    gain *= envelope(clip, bed.elapsed);
    if (clip?.fadeIn) gain *= Math.min(1, bed.elapsed / clip.fadeIn);
    if (clip?.fadeOut && end !== undefined) gain *= Math.min(1, Math.max(0, (end - bed.elapsed) / clip.fadeOut));
    bed.audio.volume = this.muted || !allowed ? 0 : clamp(gain * this.musicVolume * (voiceActive && commandGain === undefined ? .25 : 1) * (this.oneShots.size ? .2 : 1));
    this.transport(bed, bed.active, () => this.bed === bed);
  }
  clearBed(): void { const old = this.bed; this.bed = null; if (old) this.release(old); }
  stop(preserveJingles = false, preserveAmbience = false): void {
    const old = [...this.sounds.values()]; this.sounds.clear(); this.activeKeys.clear();
    old.forEach(sound => this.release(sound)); this.clearBed();
    this.activeFrame = []; this.unresolved = false;
    this.paused = true; this.playedSfx.clear(); this.missingVoice.clear(); this.failedKeys.clear(); this.epoch = '';
    this.controls = []; this.controlTime = 0; this.voiceActive = false;
    if (!preserveJingles) { const tails = [...this.oneShots.values()]; this.oneShots.clear(); tails.forEach(entry => this.release(entry.sound)); }
    this.voteCountdown = false;
    if(!preserveAmbience)this.clearAmbience();
  }
  resetSfx(): void { this.playedSfx.clear(); }
}
