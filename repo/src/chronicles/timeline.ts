import type { Asset, Clip, Diagnostic, Project, Scene, TimeRef, Track, Utterance } from './model';

export interface UtteranceRange { id: string; start: number; end: number; }

interface ProjectIndex {
  clipsRef: Clip[];
  clipsLen: number;
  scenesLen: number;
  assetsLen: number;
  utterancesLen: number;
  tracksLen: number;
  assetsById: Map<string, Asset>;
  scenesById: Map<string, Scene>;
  tracksById: Map<string, Track>;
  utterancesById: Map<string, Utterance>;
  clipsByScene: Map<string, Clip[]>;
  voiceBySceneUtterance: Map<string, Clip[]>;
  utteranceRanges: Map<string, UtteranceRange[]>;
  utteranceRangeById: Map<string, Map<string, UtteranceRange>>;
  sceneDuration: Map<string, number>;
}

const projectIndexCache = new WeakMap<Project, ProjectIndex>();

export function invalidateTimelineCache(project: Project): void {
  projectIndexCache.delete(project);
}

function getIndex(project: Project): ProjectIndex {
  const existing = projectIndexCache.get(project);
  if (
    existing &&
    existing.clipsRef === project.clips &&
    existing.clipsLen === project.clips.length &&
    existing.scenesLen === project.scenes.length &&
    existing.assetsLen === project.assets.length &&
    existing.utterancesLen === project.utterances.length &&
    existing.tracksLen === project.tracks.length
  ) {
    return existing;
  }
  const assetsById = new Map<string, Asset>();
  for (const a of project.assets) assetsById.set(a.id, a);
  const scenesById = new Map<string, Scene>();
  for (const s of project.scenes) scenesById.set(s.id, s);
  const tracksById = new Map<string, Track>();
  for (const t of project.tracks) tracksById.set(t.id, t);
  const utterancesById = new Map<string, Utterance>();
  for (const u of project.utterances) utterancesById.set(u.id, u);
  const clipsByScene = new Map<string, Clip[]>();
  const voiceBySceneUtterance = new Map<string, Clip[]>();
  for (const c of project.clips) {
    let list = clipsByScene.get(c.sceneId);
    if (!list) { list = []; clipsByScene.set(c.sceneId, list); }
    list.push(c);
    if (c.kind === 'voice' && c.utteranceId) {
      const k = c.sceneId + '\0' + c.utteranceId;
      let vlist = voiceBySceneUtterance.get(k);
      if (!vlist) { vlist = []; voiceBySceneUtterance.set(k, vlist); }
      vlist.push(c);
    }
  }
  const idx: ProjectIndex = {
    clipsRef: project.clips,
    clipsLen: project.clips.length,
    scenesLen: project.scenes.length,
    assetsLen: project.assets.length,
    utterancesLen: project.utterances.length,
    tracksLen: project.tracks.length,
    assetsById,
    scenesById,
    tracksById,
    utterancesById,
    clipsByScene,
    voiceBySceneUtterance,
    utteranceRanges: new Map(),
    utteranceRangeById: new Map(),
    sceneDuration: new Map(),
  };
  projectIndexCache.set(project, idx);
  return idx;
}

/** Timeline length and source trim are the same contract for playback and anchors. */
function clipLength(project: Project, clip: Clip | undefined, utterance?: Utterance): number | undefined {
  const idx = getIndex(project);
  const assetId = clip?.assetId ?? utterance?.audioAssetId;
  const asset = assetId ? idx.assetsById.get(assetId) : undefined;
  const sourceDuration = asset?.duration ?? utterance?.duration ?? undefined;
  // Imported music holds to its authored end (duration: 0 means no fixed
  // length). It must still play up to that end or the real source out-point.
  const requested = clip?.kind === 'audio' && clip.duration === 0 && clip.end ? undefined : clip?.duration;
  if (!clip || !['voice', 'audio', 'sfx'].includes(clip.kind) || clip.loop) {
    return requested ?? sourceDuration;
  }
  const sourceIn = clip.sourceIn ?? 0;
  const sourceEnd = clip.sourceOut !== undefined
    ? sourceDuration !== undefined ? Math.min(clip.sourceOut, sourceDuration) : clip.sourceOut
    : sourceDuration;
  const available = sourceEnd !== undefined ? Math.max(0, sourceEnd - sourceIn) : undefined;
  if (requested !== undefined && available !== undefined) return Math.min(requested, available);
  return requested ?? available;
}

export function utteranceRanges(project: Project, sceneId: string): UtteranceRange[] {
  const idx = getIndex(project);
  const cached = idx.utteranceRanges.get(sceneId);
  if (cached) return cached;
  const scene = idx.scenesById.get(sceneId);
  if (!scene) return [];
  let cursor = 0;
  const byId = new Map<string, UtteranceRange>();
  const ranges = scene.utteranceIds.map(id => {
    const u = idx.utterancesById.get(id);
    const voices = idx.voiceBySceneUtterance.get(sceneId + '\0' + id) ?? [];
    const voice = voices.find(c => c.enabled !== false);
    const disabled = voices.length > 0 && !voice;
    const start = voice?.start.type === 'scene' ? voice.start.offset : cursor;
    const length = disabled ? 0 : clipLength(project, voice, u) ?? 0;
    const end = voice?.end?.type === 'scene'
      ? Math.min(voice.end.offset, start + Math.max(0, length))
      : start + Math.max(0, length);
    cursor = Math.max(cursor, end);
    const r = { id, start, end };
    byId.set(id, r);
    return r;
  });
  idx.utteranceRanges.set(sceneId, ranges);
  idx.utteranceRangeById.set(sceneId, byId);
  return ranges;
}

export function resolveTime(project: Project, sceneId: string, ref: TimeRef): number | null {
  if (!ref || !Number.isFinite(ref.offset)) return null;
  if (ref.type === 'scene') return ref.offset;
  const idx = getIndex(project);
  if (!idx.utteranceRangeById.has(sceneId)) utteranceRanges(project, sceneId);
  const range = ref.utteranceId ? idx.utteranceRangeById.get(sceneId)?.get(ref.utteranceId) : undefined;
  if (!range) return null;
  if (ref.type === 'utterance') return (ref.edge === 'end' ? range.end : range.start) + ref.offset;
  const u = ref.utteranceId ? idx.utterancesById.get(ref.utteranceId) : undefined;
  const word = u?.words?.[ref.wordIndex ?? -1];
  if (!word) return null;
  const voices = u ? (idx.voiceBySceneUtterance.get(sceneId + '\0' + u.id) ?? []) : [];
  const voice = voices.find(c => c.enabled !== false);
  return range.start + (ref.edge === 'end' ? word.end : word.start) - (voice?.sourceIn ?? 0) + ref.offset;
}

export function clipRange(project: Project, clip: Clip): { start: number; end: number } | null {
  const start = resolveTime(project, clip.sceneId, clip.start);
  if (start === null) return null;
  const idx = getIndex(project);
  const u = clip.utteranceId ? idx.utterancesById.get(clip.utteranceId) : undefined;
  const length = clipLength(project, clip, u);
  let end = clip.end ? resolveTime(project, clip.sceneId, clip.end)
    : length !== undefined && length !== null ? start + length : idx.scenesById.get(clip.sceneId)?.duration ?? start;
  if (end !== null && length !== undefined && !clip.loop && ['voice', 'audio', 'sfx'].includes(clip.kind)) {
    end = Math.min(end, start + length);
  }
  if (end !== null && end < start && start - end < .000001) end = start;
  return end === null ? null : { start, end };
}

export function sceneDuration(project: Project, sceneId: string): number {
  const idx = getIndex(project);
  const cached = idx.sceneDuration.get(sceneId);
  if (cached !== undefined) return cached;
  let duration = idx.scenesById.get(sceneId)?.duration ?? 0;
  for (const r of utteranceRanges(project, sceneId)) duration = Math.max(duration, r.end);
  const sceneClips = idx.clipsByScene.get(sceneId) ?? [];
  for (const clip of sceneClips) {
    if (clip.enabled === false) continue;
    const range = clipRange(project, clip);
    if (range && Number.isFinite(range.end)) duration = Math.max(duration, range.end);
  }
  idx.sceneDuration.set(sceneId, duration);
  return duration;
}

/** Sticker targets stay attached to speech after voice duration/ripple edits. */
export function navigationRanges(project:Project){
  const entries=(project.navigation??[]).map(cue=>({...cue,time:resolveTime(project,cue.sceneId,cue.at)})).filter((cue):cue is typeof cue & {time:number}=>cue.time!==null);
  return entries.map(cue=>({...cue,end:Math.min(sceneDuration(project,cue.sceneId),...entries.filter(other=>other.sceneId===cue.sceneId&&other.time>cue.time).map(other=>other.time))}));
}

export function activeClips(project: Project, sceneId: string, time: number, event?: string): Clip[] {
  const idx = getIndex(project);
  const scene = idx.scenesById.get(sceneId);
  const sceneClips = idx.clipsByScene.get(sceneId);
  if (!sceneClips || sceneClips.length === 0) return [];
  const out: Clip[] = [];
  for (const clip of sceneClips) {
    if (clip.enabled === false || (clip.event && clip.event !== event && scene?.kind === 'game')) continue;
    const track = idx.tracksById.get(clip.trackId);
    if (track?.hidden || (track?.muted && ['voice', 'audio', 'sfx'].includes(clip.kind))) continue;
    const r = clipRange(project, clip);
    if (r !== null && r.end > r.start && time >= r.start && time < r.end) out.push(clip);
  }
  return out.sort((a, b) => (idx.tracksById.get(a.trackId)?.order ?? 0) - (idx.tracksById.get(b.trackId)?.order ?? 0));
}

/** Game speech belongs to the queued segment, even when the clock is parked
 * exactly where the next (unselected) reaction begins. */
export function limitGameSpeech(clips: Clip[], segmentId?: string): Clip[] {
  return clips.filter(clip => !['voice', 'subtitle'].includes(clip.kind)
    || Boolean(segmentId && clip.utteranceId === segmentId));
}

/** Identical phrase boundaries drive the displayed captions and ⏮ / ⏭ buttons. */
export interface CaptionLayout { maxWidth:number; measureText:(text:string)=>number; }
type CaptionWord={text:string;start:number;end:number;joiner?:string};
const phraseCache=new WeakMap<Utterance,{words:Utterance['words'];text:string;subtitle:Utterance['subtitleText'];duration:Utterance['duration'];layout?:CaptionLayout;phrases:{start:number;text:string}[]}>();

/** Keep unchanged subtitle words on their recorded timings, including after a client-name replacement. */
function subtitleWords(u:Utterance):CaptionWord[]{
  const source=u.words??[],text=u.subtitleText??u.text;
  if(u.subtitleText==null&&source.length)return source;
  const display=text.match(/\S+/gu)??[];
  const duration=u.duration??source[source.length-1]?.end??Math.max(1,text.length/14);
  if(!source.length){
    let offset=0;const length=display.reduce((sum,word)=>sum+word.length+1,0);
    return display.map(word=>{const start=duration*offset/length;offset+=word.length+1;return {text:word,start,end:duration*offset/length};});
  }
  const normalize=(word:string)=>word.toLocaleLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
  const a=display.map(normalize),b=source.map(word=>normalize(word.text));
  const lengths=Array.from({length:a.length+1},()=>new Uint32Array(b.length+1));
  for(let i=a.length-1;i>=0;i--)for(let j=b.length-1;j>=0;j--)lengths[i][j]=a[i]&&a[i]===b[j]?lengths[i+1][j+1]+1:Math.max(lengths[i+1][j],lengths[i][j+1]);
  const anchors=[{screen:-1,voice:-1}];
  for(let i=0,j=0;i<a.length&&j<b.length;){
    if(a[i]&&a[i]===b[j]){anchors.push({screen:i++,voice:j++});}
    else if(lengths[i+1][j]>=lengths[i][j+1])i++;else j++;
  }
  anchors.push({screen:a.length,voice:b.length});
  const out:CaptionWord[]=[];
  for(let n=1;n<anchors.length;n++){
    const left=anchors[n-1],right=anchors[n],count=right.screen-left.screen-1;
    const start=source[left.voice+1]?.start??duration,end=source[right.voice]?.start??duration;
    for(let i=0;i<count;i++)out.push({text:display[left.screen+1+i],start:start+(end-start)*i/count,end:start+(end-start)*(i+1)/count});
    if(right.screen<a.length)out.push({...source[right.voice],text:display[right.screen]});
  }
  return out;
}

function layoutCaptions(u:Utterance,layout:CaptionLayout):{start:number;text:string}[]{
  // Split an unusually long word only when it cannot fit even on an empty line.
  const words=subtitleWords(u).flatMap(word=>{
    if(layout.measureText(word.text)<=layout.maxWidth)return [word];
    const chars=Array.from(word.text),parts:{text:string;offset:number}[]=[];let text='',offset=0;
    for(let i=0;i<chars.length;i++){
      if(text&&layout.measureText(text+chars[i])>layout.maxWidth){parts.push({text,offset});text='';offset=i;}
      text+=chars[i];
    }
    if(text)parts.push({text,offset});
    return parts.map((part,i)=>({...word,text:part.text,joiner:i?'':' ',start:word.start+(word.end-word.start)*part.offset/chars.length}));
  });
  const out:{start:number;text:string}[]=[];let lines:string[]=[],line='',start=0;
  const flush=()=>{if(line)lines.push(line);if(lines.length)out.push({start,text:lines.join('\n')});lines=[];line='';};
  for(const [i,word] of words.entries()){
    const candidate=line+(line?(word.joiner??' '):'')+word.text;
    if(line&&layout.measureText(candidate)>layout.maxWidth){
      lines.push(line);line='';if(lines.length===2)flush();
    }
    if(!line&&!lines.length)start=word.start;
    line+=(line?(word.joiner??' '):'')+word.text;
    // «Что? Где? Когда?» is one name, not three phrases.
    if(/\?$/.test(word.text)&&/\?[»”"')\]]*$/u.test(words[i+1]?.text??''))continue;
    if(/[.!?…][»”"')\]]*$/u.test(word.text))flush();
  }
  flush();return out;
}

export function captionPhrases(u: Utterance,layout?:CaptionLayout): {start:number;text:string}[] {
  // Explicit verse stanzas (separated by blank lines) stay intact as whole quatrains synced to speech.
  if (u.subtitleText && u.subtitleText.includes('\n\n')) {
    const cached=phraseCache.get(u);if(cached&&cached.words===u.words&&cached.text===u.text&&cached.subtitle===u.subtitleText&&cached.duration===u.duration&&cached.layout===undefined)return cached.phrases;
    const stanzas=u.subtitleText.split(/\n{2,}/).map(s=>s.trim()).filter(Boolean);
    const words=u.words??[];
    let cursor=0;
    const phrases=stanzas.map((text,idx)=>{
      const start=idx===0?0:(words[Math.min(cursor,Math.max(0,words.length-1))]?.start??0);
      const count=(text.match(/\S+/gu)??[]).length;
      cursor+=count;
      return {start,text};
    });
    phraseCache.set(u,{words:u.words,text:u.text,subtitle:u.subtitleText,duration:u.duration,phrases});
    return phrases;
  }
  const cached=phraseCache.get(u);if(cached&&cached.words===u.words&&cached.text===u.text&&cached.subtitle===u.subtitleText&&cached.duration===u.duration&&cached.layout===layout)return cached.phrases;
  if(layout){
    const phrases=layoutCaptions(u,layout);
    phraseCache.set(u,{words:u.words,text:u.text,subtitle:u.subtitleText,duration:u.duration,layout,phrases});return phrases;
  }
  if(u.subtitleText!=null||!u.words?.length)return [{start:0,text:u.subtitleText??u.text}];
  const out:{start:number;text:string}[]=[];let start=0;
  for(let end=0;end<u.words.length;end++)if(end===u.words.length-1||/[.!?…]$/.test(u.words[end].text)||end-start>=17){
    out.push({start:u.words[start].start,text:u.words.slice(start,end+1).map(w=>w.text).join(' ')});start=end+1;
  }
  phraseCache.set(u,{words:u.words,text:u.text,subtitle:u.subtitleText,duration:u.duration,phrases:out});return out;
}
export function spokenCaption(u: Utterance, localTime: number,layout?:CaptionLayout): string {
  if(localTime<0||u.duration!=null&&localTime>=u.duration)return '';
  // Partition once by phrase boundaries. Hold each phrase through pauses;
  // never slide the text window or blank it between adjacent spoken words.
  const phrases=captionPhrases(u,layout);let text='';for(const p of phrases){if(p.start>localTime+1e-7)break;text=p.text;}return text;
}

export function subtitlePhraseStarts(project: Project, sceneId: string): { id: string; time: number }[] {
  return project.clips
    .filter(c => c.sceneId === sceneId && c.kind === 'subtitle' && !c.utteranceId && c.enabled !== false && Boolean(c.text?.trim()))
    .map(c => ({ id: c.id, time: clipRange(project, c)?.start }))
    .filter((p): p is { id: string; time: number } => p.time !== undefined)
    .sort((a, b) => a.time - b.time);
}

export function validateProject(project: Project): Diagnostic[] {
  const out: Diagnostic[] = [];
  const add = (code: string, message: string, id?: string, severity: 'error'|'warning' = 'error') => out.push({code,message,id,severity});
  for (const field of ['tracks','assets','utterances','scenes','clips','stops'] as const) {
    const seen = new Set<string>();
    for (const x of project[field]) {
      if (!x || typeof x.id !== 'string' || !x.id.trim() || seen.has(x.id)) add('duplicate_id', `Неверный или повторный ID в ${field}.`, x?.id);
      seen.add(x?.id);
    }
  }
  const utterances = new Set(project.utterances.map(u => u.id)), scenes = new Set(project.scenes.map(s => s.id));
  const tracks = new Set(project.tracks.map(t => t.id)), assets = new Set(project.assets.map(a => a.id));
  for (const scene of project.scenes) {
    if (!Number.isFinite(scene.duration) || scene.duration < 0) add('invalid_duration','Неверная длительность сцены.',scene.id);
    if(scene.transition&&(!['cut','line_lr','line_rl','line_tb','circle_iris','circle_iris_corner'].includes(scene.transition.type)||!Number.isFinite(scene.transition.duration)||scene.transition.duration<=0))add('invalid_transition','Неверные параметры оптического перехода.',scene.id);
    for (const id of scene.utteranceIds) if (!utterances.has(id)) add('missing_utterance',`Сцена ссылается на отсутствующую реплику ${id}.`,scene.id);
  }
  for (const u of project.utterances) {
    if (!u.text?.trim()) add('empty_voice','Пустая реплика.',u.id);
    if (u.subtitleText === '') add('empty_subtitle','Для скрытия субтитров используйте дорожку, а не пустую строку.',u.id);
    if (!u.audioAssetId || !assets.has(u.audioAssetId)) add('missing_voice','Нужна запись голоса.',u.id,'warning');
    if (u.textHash && u.audioTextHash && u.textHash !== u.audioTextHash) add('stale_voice','Текст изменился после записи. Нужна новая запись и выравнивание.',u.id,'warning');
    if (!u.words?.length && u.audioAssetId) add('missing_alignment','Нет выравнивания слов; привязки к словам требуют проверки.',u.id,'warning');
  }
  for (const c of project.clips) {
    if (!scenes.has(c.sceneId) || !tracks.has(c.trackId)) add('missing_owner','Не найдена сцена или дорожка клипа.',c.id);
    if (c.assetId && !assets.has(c.assetId)) add('missing_asset','Не найден ресурс клипа.',c.id);
    if (c.utteranceId && !utterances.has(c.utteranceId)) add('missing_utterance','Не найдена реплика клипа.',c.id);
    if(c.audioCommand&&(!['silence','duck'].includes(c.audioCommand.action)||!c.audioCommand.channel?.trim()||c.audioCommand.gain!==undefined&&(!Number.isFinite(c.audioCommand.gain)||c.audioCommand.gain<0||c.audioCommand.gain>1)))add('invalid_audio_command','Неверная команда музыкального канала.',c.id);
    const r = clipRange(project,c);
    if (!r) add('unresolved_anchor','Не удалось определить момент события.',c.id);
    else if (!Number.isFinite(r.start) || !Number.isFinite(r.end) || r.start < 0 || r.end < r.start) add('invalid_range','Неверные границы клипа.',c.id);
    for (const n of ['duration','sourceIn','sourceOut','gain','fadeIn','fadeOut','cleanExposure','duckBaseTo','voiceDuck','speechResumeAfter'] as const) if (c[n] !== undefined && (!Number.isFinite(c[n]) || c[n]! < 0 || ['duckBaseTo','voiceDuck'].includes(n)&&c[n]!>1)) add('invalid_number',`Неверное значение ${n}.`,c.id);
    if (c.sourceOut !== undefined && c.sourceOut < (c.sourceIn ?? 0)) add('invalid_source_range','Конец исходника раньше начала.',c.id);
    if (c.envelope?.some(p=>!Number.isFinite(p.time)||!Number.isFinite(p.value)||p.time<0||p.value<0)) add('invalid_envelope','Неверные точки огибающей.',c.id);
  }
  for(const cue of project.navigation??[]){const scene=project.scenes.find(s=>s.id===cue.sceneId),at=resolveTime(project,cue.sceneId,cue.at);if(!scene||at===null||!Number.isFinite(at)||at<0||at>sceneDuration(project,cue.sceneId)||cue.at.utteranceId&&!scene.utteranceIds.includes(cue.at.utteranceId))add('invalid_navigation','Не удалось определить адрес наклейки.',cue.id);}
  for (const stop of project.stops) {
    if (![stop.handoffSceneId,stop.gameSceneId,...stop.roomSceneId?[stop.roomSceneId]:[]].every(id=>scenes.has(id))) add('missing_stop_scene','Не найдена сцена остановки.',stop.id);
    const g=stop.game;
    if(g.show&&!['millionaire','pole_chudes','chgk'].includes(g.show))add('invalid_game_show','Неизвестное оформление передачи.',g.id);
    for(const id of Object.values(g.graphics??{}))if(!project.assets.some(a=>a.id===id&&a.kind==='image'))add('missing_game_graphic','Не найдена графика передачи.',g.id);
    if (g.kind==='choice' && !g.options?.length) add('missing_options','Не заданы варианты игры.',g.id);
    for(const option of g.options??[])if(option.revealAt){const at=resolveTime(project,stop.gameSceneId,option.revealAt);if(at===null||!Number.isFinite(at)||at<0||option.revealAt.utteranceId&&!g.introIds.includes(option.revealAt.utteranceId))add('invalid_option_reveal','Не удалось определить момент появления варианта.',g.id+'.'+option.id);}
    if (g.kind!=='choice' && !g.answer?.trim()) add('missing_answer','Не задан ответ.',g.id);
    for (const id of [...g.introIds,...Object.values(g.reactions).flat()]) if (!utterances.has(id)) add('missing_reaction',`Не найдена игровая реплика ${id}.`,g.id);
    if (g.id==='I-02' && (!g.revealAll || g.maxWrong)) add('househunt_rules','Househunt: один выбор, без ошибок, раскрытие всех пунктов.',g.id);
    if (g.id==='I-03' && g.maxWrong!==1) add('chgk_rules','ЧГК: один окончательный содержательный ответ.',g.id);
  }
  for (const node of [...project.sequence,...project.extras??[]]) {
    if (node.kind==='scene' && !scenes.has(node.sceneId) || node.kind==='stop' && !project.stops.some(s=>s.id===node.stopId)) add('missing_route_node','Не найден узел маршрута.');
  }
  return out;
}
