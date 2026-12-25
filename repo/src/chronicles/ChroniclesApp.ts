import { insertPage, preloadInserts } from './insertPages';
import { OscarFinale } from './OscarFinale';
import { ConcertLyrics } from './ConcertLyrics';
import source from './default-project.md?raw';
import './chronicles.css';
import './presentation.css';
import './gameShows.css';
import './filmControls.css';
import './boxy/poll.css';
import { DirectorPanel } from './DirectorPanel';
import { ProjectStorage } from './persistence';
import { parseProject, serializeProject, sha256 } from './markdown';
import type { Clip, GameGraphic, MemoryClip, OpeningConfig, Project, RouteNode, Stop, Utterance } from './model';
import { activeClips, captionPhrases, navigationRanges, clipRange, resolveTime, sceneDuration, spokenCaption, subtitlePhraseStarts, utteranceRanges, validateProject, limitGameSpeech, invalidateTimelineCache } from './timeline';
import type { CaptionLayout } from './timeline';
import { assetUrl, frameAssetUrl } from './assets';
import { AudioMixer } from './audioMixer';
import { GameRound, answerNotice, groupLines, reactionCandidates, type AnswerEvent, type AnswerResult } from './gameRound';
import { gamePresentation } from './gamePresentation';
import { ChroniclesTransport } from './ChroniclesTransport';
import { MovieOpening } from './MovieOpening';
import { MovieKaraoke } from './MovieKaraoke';
import { viewerShortcut } from './viewerShortcuts';
import * as filmSounds from '../filmSounds';
import { AudioTrackAnalyzer } from '../AudioTrackAnalyzer';
import { getAudioUrl } from '../assetsManager';
import { SFX } from '../SoundEffects';
import { MoviePicture } from './MoviePicture';
import { depthProfile } from './parallaxAssets';
import type { DepthMotion } from './depthGeometry';
import type { UpcomingPicture } from './DepthParallax';
import { sceneOrder, upcomingFrames, upcomingSounds } from './picturePreload';
import { ViewerHud } from './ViewerHud';
import { createCharacterBadge, updateCharacterBadge } from './CharacterBadge';
import { createLocationBadge, updateLocationBadge } from './LocationBadge';
import { fitPicture } from './presentation';
import { stopTimelineDuration, stopTimelineTime, viewerTimeline, plannedComments, groupTalkSeconds, spokenSeconds, HOST_CARDS, projectEnding, questionStops, countedQuestions, isRouteSkipped, isEnding } from './viewerTimeline';
import { prepareSilentLines } from './voiceLayout.mjs';
/** The remote of an insert page: a roast clip or a deck. `manual` marks slides turned by a live speaker. */
type MemBridge={prev():void;next():void;toggle?():void;autoStart?():void;seek?(s:number):void;go?(slide:number,time?:number):void;
  state():{slide:number;total:number;finished?:boolean;/** The part has played to its end. */done?:boolean;/** Seconds of the part, if it is a recording. */time?:number;/** The first slide as it opens. */atStart?:boolean;playing?:boolean;currentTime?:number;duration?:number;canSeek?:boolean}};
/** Common rules of the inserts: media/interactive/new_year_2027/clips/insert.js */
type InsertWindow=Window&{__memoryBridge?:MemBridge;__insert?:{freeze(on:boolean):void;mix(voice:number,music:number,effects:number,captions:boolean):void}};

interface SavedPlace{id:string;after:boolean;time:number;game:boolean;ending?:string}
type Phase='idle'|'scene'|'handoff'|'host'|'game_intro'|'game_wait'|'reaction'|'game_done'|'end';
const node=<T extends HTMLElement=HTMLElement>(tag:string,className='',text=''):T=>{const n=document.createElement(tag);n.className=className;n.textContent=text;return n as T};
const button=(text:string,callback:()=>void,className=''):HTMLButtonElement=>{const b=node<HTMLButtonElement>('button',className,text);b.type='button';b.addEventListener('click',callback);return b};
const clock=(time:number):string=>`${Math.floor(time/60).toString().padStart(2,'0')}:${Math.floor(time%60).toString().padStart(2,'0')}`;

/** «Лорд делит на группы»: the game page has counted the votes and draws the groups, the film speaks. */
interface GroupTalk {
  runId:string;
  /** The groups to speak about, in this order. */
  ids:string[];
  /** The group comes on; returns the seconds its names have the screen before the line. */
  onGroup:(id:string)=>number;
  /** The line about the group starts. */
  onLine:(id:string,nickname:string)=>void;
  /** After the line: the seconds until all the names have passed. */
  rest:()=>number;
  /** After the last group; the film goes on when it resolves. */
  onEnd:()=>Promise<void>;
  /** Set by the film once it has taken the talk: go to the next group, or past all of them. */
  next?:(all?:boolean)=>void;
}
/** The longest the start button waits for the first picture. */
const FIRST_PICTURE_MS=10000;
const LETTER_SOUNDS:Partial<Record<AnswerEvent,string>>={
  letter_correct:'/01_letter_correct_pole_letter_correct.mp3',letter_misplaced:'/01_letter_correct_pole_letter_correct.mp3',
  letter_wrong:'/07_letter_wrong_pole_letter_wrong.mp3',word_wrong:'/22_word_wrong_nevernoe-slovo.mp3',
};

/** V15 player and director use one project, one clock and one renderer. */
/** Seconds added to a slide each time its speaker needs longer. */
const SLIDE_EXTENSION=10;
export class ChroniclesApp {
  /** Questions answered right, and points added or taken by the host apart from them. */
  private solved=new Set<string>();
  private played=new Set<string>(); // the scored questions that got an answer, right or wrong
  private extraScore=0;
  private lastAnswered?:string;
  private previewEnding?:string;
  private project:Project;
  private markdown:string;
  private storage=new ProjectStorage();
  private version:string|undefined;
  private dirty=false;
  private editGeneration=0;
  private documentGeneration=0;
  private panel:DirectorPanel;
  private shell=node('section','chronicles-shell');
  private stage=node('div','chronicles-stage');
  private oscarFinale?: OscarFinale;
  private concertLyrics?: ConcertLyrics;
  private frame=node<HTMLImageElement>('img','chronicles-frame');
  private picture=new MoviePicture(this.frame);
  private depthPrefetchKey='';private soundPreloadKey='';
  private captions=node('div','chronicles-captions');
  private status=node('div','chronicles-status');
  private previewControls=node('div','chronicles-preview-controls');
  private previewPlay=button('▶ Воспроизвести',()=>this.toggle());
  private overlay=node('div','chronicles-overlay');
  private loadingCover=node('div','chronicles-loading-cover');
  private loadingBadge=node('div','chronicles-loading-badge');
  private overlayActions=node('div','chronicles-overlay-actions');
  private overlayButton=node<HTMLButtonElement>('button','primary chronicles-action','Начать просмотр');
  private memoriesPins=node('div','chronicles-memories-pins');
  private memoriesModal?:HTMLElement;
  /** The open insert: the buttons and keys of the film steer it while it covers the film. */
  private memoriesBridge?:()=>MemBridge|undefined;
  /** The open slides of a live speaker: the timeline of the film runs over them. */
  /** The HTML part of a scene that is open now: slides of a speaker or a recorded clip. The film keeps its clock, pause and mix. */
  private insert?:{sceneId:string;parts:number[];first:number;live:boolean;part:number;time:number;at:number;finish():void};
  get slidesOpen():boolean{return Boolean(this.insert?.live);}
  get insertOpen():boolean{return Boolean(this.insert);}
  private memoriesTimer?:number;
  private onMemoriesKey=(e:KeyboardEvent)=>{if(e.key==='Escape')this.closeMemories();};
  private gameView=node('section','chronicles-game');
  private gameQuestion=node('h2');
  private tieNotice=node('p','chronicles-tie-notice');
  private playerNotice=node('p','chronicles-tie-notice');
  /** The verdict on a letter or a word that has no spoken reaction. */
  private answerNotice=node('p','chronicles-answer-notice');
  /** «Лорд делит на группы» with the game page: how many have voted and the button that ends the vote. */
  private voteBar=node('div','chronicles-vote-bar');
  private voteText=node('span');
  private voteButton=button('Закончить голосование',()=>this.tellHost('ny-close-vote',{}),'chronicles-action');
  private onVoteState=(event:Event):void=>{
    const {runId,text,closing}=(event as CustomEvent<{runId:string;text:string;closing:boolean}>).detail;
    if(runId!==this.gameView.dataset.runId)return;
    this.voteBar.hidden=this.phase!=='game_wait';
    this.audio.setVoteCountdown(closing&&!this.voteBar.hidden);
    this.voteText.textContent=text;this.voteButton.disabled=closing;
  };
  private onGroups=(event:Event):void=>{
    const talk=(event as CustomEvent<GroupTalk>).detail,round=this.round,game=this.stop?.game;
    // During the introduction only after the game page was reloaded in the middle of the talk.
    if(!round||!game?.groups||this.preview||talk.runId!==this.gameView.dataset.runId||!['game_intro','game_wait'].includes(this.phase))return;
    const left=[...talk.ids];
    let line:(()=>void)|undefined; // tells the nickname once, also when the host skips the group before its line
    const startLine=():void=>{line?.();line=undefined;};
    const speak=():void=>{
      const id=left.shift();
      if(id===undefined){
        this.phase='game_done';this.audio.stop(false,true);
        void talk.onEnd().finally(()=>{if(this.round===round&&this.phase==='game_done')this.finishGame();});
        return;
      }
      line=()=>talk.onLine(id,game.options?.find(o=>o.id===id)?.nickname??'');
      this.wait(talk.onGroup(id),()=>{
        startLine();
        this.playQueue(this.nextVariant(groupLines(game,id)),()=>{
          const rest=talk.rest();
          this.planComments(rest+groupTalkSeconds(this.project,game,left,true));
          this.wait(rest,speak);
        });
      });
    };
    const skip=():void=>{
      this.hold=undefined;this.setVerdictHidden(false);
      this.audio.stop(false,true);this.epoch++;this.manualDone=undefined;this.queue=[];this.queueDone=undefined;this.missing.hidden=true;
    };
    talk.next=all=>{
      if(this.round!==round||this.phase!=='reaction')return;
      if(all)left.length=0;
      skip();startLine();speak();
    };
    skip();round.finished=true;this.audio.clearBed();
    this.phase='reaction';this.gameView.dataset.phase=this.phase;this.gameView.dataset.result='reveal_all';
    this.planComments(groupTalkSeconds(this.project,game,left,true));
    this.playing=true;this.last=performance.now();
    speak();
  };
  private onPlayerState=(event:Event):void=>{
    const name=String((event as CustomEvent<string>).detail||'');
    this.playerNotice.hidden=!name;
    this.playerNotice.textContent=name?'Выбран участник: '+name:'';
  };
  private tieLeaders:string[]=[];
  private tieAnnounced=false;
  private onTieState=(event:Event):void=>{
    const detail=(event as CustomEvent<{runId:string;leaders:string[]}>).detail;
    if(!detail||detail.runId!==this.gameView.dataset.runId||this.phase!=='game_wait')return;
    this.tieLeaders=detail.leaders.filter(id=>typeof id==='string');
    if(this.tieLeaders.length&&!this.tieAnnounced){this.tieAnnounced=true;this.prompt('near_tie');}
    else this.render();
  };
  private onAdjustScore=(event:Event):void=>{
    const delta=(event as CustomEvent<number>).detail;
    if(this.project.id!=='chronicles-new-year-2027'||(delta!==1&&delta!==-1))return;
    const score=this.newYearScore;
    if(score+delta<0||score+delta>this.questionTotal)return;
    // A correction usually concerns the question just played, so replaying it must not count twice.
    const last=this.lastAnswered;
    if(last&&this.solved.has(last)===(delta<0)){if(delta<0)this.solved.delete(last);else this.solved.add(last);}
    else this.extraScore+=delta;
    this.previewEnding=undefined;
    this.refreshTimeline();
    this.followScore();
    this.render();
  };
  /** The score or the number of questions has changed while its reading or the ending is on: show the right one. */
  private followScore():void{
    const ending=projectEnding(this.project,this.newYearScore,this.questionTotal);
    const reading=(n?:RouteNode)=>n?.kind==='scene'&&(n.scoreFor!==undefined||n.verdictFor!==undefined);
    if(this.phase==='scene' && reading(this.project.sequence[this.route])){
      const selected=this.project.sequence.findIndex(n=>reading(n)&&!isRouteSkipped(this.project,n,this.newYearScore,this.questionTotal));
      if(selected>=0 && selected!==this.route)this.enterRoute(selected);
    }
    // Only switch scenes when the host changes the outcome during an ending.
    if(this.phase==='scene'&&isEnding(this.sceneId)&&this.sceneId!==ending){
      const route=this.project.sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===ending);
      if(route>=0)this.seekRecorded(route,0);
    }
  }
  /** After the host page was reloaded the film starts anew, but the score goes on. */
  private onRestoreScore=(event:Event):void=>{
    const saved=(event as CustomEvent<{solved:string[];played?:string[];extra:number;last?:string}>).detail;
    this.solved=new Set(saved.solved);this.played=new Set(saved.played??saved.solved);this.extraScore=saved.extra;this.lastAnswered=saved.last;
    this.refreshTimeline();this.render();
  };
  /** The host page saves this place and gives it back when it is opened again. */
  private onReadProgress=(event:Event):void=>{
    if(this.phase==='idle'||this.preview||this.extra)return;
    const node=this.project.sequence[this.route],end=this.phase==='end'||!node;
    // An answered question is over: asking it again would let the answer be changed.
    const after=Boolean(this.stop&&this.gameResult?.final&&(this.phase==='reaction'||this.phase==='game_done'));
    (event as CustomEvent<{progress?:SavedPlace}>).detail.progress={
      id:end?'end':node.kind==='stop'?node.stopId:node.sceneId,after,
      time:end||this.stop?0:Math.floor(this.time),
      game:Boolean(this.stop)&&this.phase!=='handoff'&&this.phase!=='host',ending:this.previewEnding,
    };
  };
  private onRestoreProgress=(event:Event):void=>{
    const saved=(event as CustomEvent<SavedPlace>).detail,sequence=this.project.sequence;
    const route=saved.id==='end'?sequence.length:sequence.findIndex(n=>(n.kind==='stop'?n.stopId:n.sceneId)===saved.id);
    if(route<0)return; // the film was rebuilt without this place
    this.loadInserts();
    if(this.oscar)this.resumeButton.hidden=false;
    this.previewEnding=saved.ending;this.refreshTimeline();
    this.playing=true;this.last=performance.now();
    const stop=this.project.stops.find(s=>s.id===saved.id);
    if(saved.after)this.advanceScene(route);
    else if(stop&&saved.game)this.startStop(stop,true);
    else if(sequence[route]?.kind==='scene'){this.overlay.hidden=true;this.seekRecorded(route,saved.time);if(this.resumeButton.hidden)this.play();}
    else this.enterRoute(route);
    this.render(true);
  };
  private onJumpScene=(event:Event):void=>{
    const raw=(event as CustomEvent<{sceneId?:string}|string>).detail;
    const id=String(typeof raw==='string'?raw:raw?.sceneId??'');
    const route=this.project.sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===id);
    if(route>=0){
      if(this.project.id==='chronicles-new-year-2027'){
        this.previewEnding=isEnding(id)?id:undefined;
        this.refreshTimeline();
      }
      this.overlay.hidden=true;this.seekRecorded(route,0);this.play();this.render(true);
    }
  };
  private onSolveGame=():void=>{
    if(!this.stop||this.preview||this.stop.game.groups)return;
    const waited=this.phase==='game_wait';
    if(this.phase==='handoff')this.startStop(this.stop,true);
    if(this.phase==='game_intro')this.skipIntroduction();
    if(this.phase!=='game_wait'||!this.round||!this.stop)return;
    const ans=String(this.stop.game.answer??'');
    if(!ans)return;
    this.tieLeaders=[];this.playing=true;
    const result=this.round.submit(ans);
    // The game page counts the teams; before the question opened there are no votes to count.
    if(waited)this.tellHost('ny-solved',{round:this.round,result});
    this.reactToAnswer(result);
  };
  private skipIntroduction():void{
    this.audio.stop(false,true);this.epoch++;this.manualDone=undefined;this.queue=[];this.queueDone=undefined;
    this.missing.hidden=true;this.last=performance.now();this.waitForAnswer();
  }
  private tellHost(name:string,detail:unknown):void{
    if(window.parent!==window&&window.parent===window.frameElement?.ownerDocument.defaultView)
      window.parent.dispatchEvent(new CustomEvent(name,{detail}));
  }
  private context=node<HTMLImageElement>('img','context');
  private gameMedia=node('div','chronicles-game-media');
  private choices=node('div','chronicles-choices');
  private board=node('div','chronicles-wordboard');
  private answerForm=node<HTMLFormElement>('form','chronicles-answerline');
  private answer=node<HTMLInputElement>('input');
  private answerButton=node<HTMLButtonElement>('button','chronicles-action','Проверить');
  private missing=node('div','chronicles-textual');
  private missingText=node('div');
  private missingNext=button('Следующая фраза',()=>this.advanceManual(),'chronicles-action');
  private title=node('strong');
  private playButton=button('▶',()=>this.toggle());
  private ccButton=button('CC',()=>{this.cc=!this.cc;this.render()});
  private timeLabel=node('span','clock');
  private progress=node<HTMLInputElement>('input','chronicles-progress');
  private stopBar=node('div','chronicles-stops');
  private markers=new Map<string,{host:HTMLButtonElement;game:HTMLButtonElement}>();
  private layers=new Map<string,HTMLElement>();
  private audio:AudioMixer;
  private phase:Phase='idle';
  /** Seconds of the lord's comments after a vote: planned or real for every stop, and passed in the current one. */
  private comments=new Map<string,number>();
  private commented=0;
  private voted=0;
  /** Seconds the audience has been choosing; undefined when nobody votes. */
  get votingSeconds():number|undefined{return this.phase==='game_wait'&&!this.preview?this.voted:undefined;}
  private sceneId='';
  private time=0;
  private playing=false;
  private resumeButton=node<HTMLButtonElement>('button','chronicles-resume','Продолжить');
  pauseForResume():void{
    this.resumeButton.hidden=false;
    this.pause();
  }
  private cc=true;
  private route=0;
  private epoch=0;
  /** The film stands still between the lines about the groups; the time runs only while it plays. */
  private hold:{left:number;done:()=>void}|undefined;
  private wait(seconds:number,done:()=>void):void{this.hold={left:seconds,done};}
  private event:string|undefined;
  private stop:Stop|undefined;
  private round:GameRound|undefined;
  private gameResult:AnswerResult|undefined;
  private stopState=new Map<string,string>();
  private queue:string[]=[];
  private queueDone:(()=>void)|undefined;
  private segmentId:string|undefined;
  private segmentEnd:number|undefined;
  private manualIndex=0;
  private manual=false;
  private manualDone:(()=>void)|undefined;
  private preview=false;
  private extra=false;
  private draggingPreviewId='';
  private last=performance.now();
  private animation=0;
  private disposed=false;
  private hiddenPaused=false;
  private reactionCount=new Map<string,number>();
  private transport?:ChroniclesTransport;
  private transportChapters:Parameters<ChroniclesTransport['update']>[0]['chapters']=[];
  private transportStickers:Parameters<ChroniclesTransport['update']>[0]['stickers']=[];
  private transportStopPositions:{id:string;label:string;time:number}[]=[];
  private routeRecordedStarts:number[]=[];
  private routeDurations:number[]=[];
  /** The shares of the slides before a speaker has stretched them. */
  private readonly plannedParts=new Map<string,number[]>();
  private recordedDuration=0;
  private opening?:MovieOpening;
  private karaoke?:MovieKaraoke;
  private captionLayout='';
  private captionMeasureKey='';
  private captionSizingKey='';
  private captionSizing?:CaptionLayout;
  private captionFallback?:{clip:Clip;utterance:Utterance};
  private hud=new ViewerHud();
  private hudHovered=false;
  private branchIds:string[]=[];
  private lastClick={time:0,x:0,y:0};
  private centerRipple=node('div','chronicles-center-ripple');
  private sideRipple=node('div','chronicles-side-ripple');
  private feedbackAnimations:Animation[]=[];
  private baselineMusic:Clip[]=[];
  private baselineOpenings=new Map<string,OpeningConfig>();
  private selectedDread=filmSounds.DREAD_OPTIONS[0].key;
  private selectedPeace=filmSounds.PEACE_OPTIONS[0].key;
  private transitionSound?:string;
  private transitionPreview?:HTMLAudioElement;

  static async create():Promise<ChroniclesApp>{
    const app=new ChroniclesApp(source);
    if(app.oscar)app.queueVideo(sceneOrder(app.project)[0],-Infinity);
    // The Oscar opens on video. Stills can wait until that clip is ready.
    const firstPicture=app.oscar?Promise.resolve():app.prepareOpening();
    app.overlayButton.disabled=true;app.overlayButton.textContent='Загрузка…';
    // Optional Pixi interfaces must not strand the film: only the first picture holds the button.
    void firstPicture.then(()=>{if(app.phase==='idle'&&!app.disposed)app.showStartOverlay();});
    try{const loaded=app.project.id==='chronicles-new-year-2027'?null:await app.storage.load();if(loaded){app.version=loaded.version;app.replace(loaded.markdown);app.panel.markSaved();if(app.panel.isVisible)app.seekScene(app.project.scenes[0].id,0);else app.showOverlay('Начать просмотр',()=>app.start());}}
    catch(error){app.message(error instanceof Error?error.message:String(error));}
    const opening=app.project.scenes.find(s=>s.opening)?.opening;
    if(opening)try{app.opening=await MovieOpening.create(opening);app.stage.prepend(app.opening.element);}catch(error){app.message('Заставка недоступна. Основной просмотр готов.');}
    try{app.karaoke=await MovieKaraoke.create();app.stage.insertBefore(app.karaoke.element,app.captions);}catch(error){app.message('Караоке недоступно. Основной просмотр готов.');}
    try{await app.setupTransport();}catch(error){app.message('Панель управления недоступна. Основной просмотр готов.');}
    await firstPicture;
    (window as unknown as Record<string, unknown>).__chroniclesApp=app;
    return app;
  }
  constructor(markdown:string){
    const doc=parseProject(markdown);this.project=doc.project;this.markdown=doc.markdown;
    this.shuffleLordMusicPool();
    this.prepareVoices();this.rememberBaseline();
    this.audio=new AudioMixer(id=>assetUrl(this.project,id));
    if(this.project.id.includes('trailer')){this.audio.musicVolume=1;this.audio.effectsVolume=1;}
    if(this.project.id==='chronicles-new-year-2027'){this.audio.musicVolume=.75;this.audio.effectsVolume=.85;}
    this.audio.onPlaybackBlocked=()=>{if(this.playing)this.pauseForResume();};
    if(this.oscar)this.picture.onPlaybackBlocked=this.audio.onPlaybackBlocked;
    this.audio.onAudioError=id=>{this.message('Не загрузилась запись. Доступен текст реплики.');this.showMissing(this.segmentId??this.project.clips.find(c=>c.id===id)?.utteranceId,()=>this.endSegment());};
    this.build();
    this.panel=new DirectorPanel({
      getProject:()=>this.project,
      onChange:(next,label)=>{this.project=next;invalidateTimelineCache(next);this.dirty=true;this.editGeneration++;this.audio.stop();this.buildMarkers();this.render(true);this.message(label);},
      onSeek:(scene,time,event)=>this.seekScene(scene,time,event),
      onSave:()=>this.save(),onImport:text=>this.import(text),onExport:()=>{void this.storage.export(this.getMarkdown())},
      assetUrl:id=>assetUrl(this.project,id),onClose:()=>this.leaveDirector(),getMarkdown:()=>this.getMarkdown(),
      soundCatalog:{ambient:filmSounds.AMBIENT_OPTIONS,dread:filmSounds.DREAD_OPTIONS,peace:filmSounds.PEACE_OPTIONS,effects:filmSounds.TRANSITION_SOUNDS_METADATA},
      soundUrl:getAudioUrl,onAudition:()=>this.pause(),
      onEditSpeech:(id,text)=>{void this.editSpeech(id,text)},diagnostics:()=>validateProject(this.project),
      music:{dread:filmSounds.DREAD_OPTIONS,peace:filmSounds.PEACE_OPTIONS,transitions:filmSounds.TRANSITION_SOUNDS_METADATA,onCue:category=>this.addDirectorMusicCue(category),onSelect:(category,key)=>{if(category==='dread')this.selectedDread=key;else this.selectedPeace=key;},selected:category=>category==='dread'?this.selectedDread:this.selectedPeace,onIntro:variant=>this.setIntroTrackVariant(variant),onTransition:(key,scene)=>this.setLockedTransitionSound(key,scene),onTest:key=>this.testStarWarsTransition(key),onExport:()=>this.exportDirectorCuesJson(),onReset:()=>this.resetDirectorCuesToDefaults()},
    });
    this.buildMarkers();this.showStartOverlay();
    void document.fonts.ready.then(()=>{if(!this.disposed){this.captionMeasureKey='';this.captionSizingKey='';this.captionLayoutCacheKey='';this.render();}});
    document.addEventListener('keydown',this.keydown);
    document.addEventListener('chronicles-tie-state',this.onTieState);
    document.addEventListener('chronicles-player-state',this.onPlayerState);
    document.addEventListener('chronicles-adjust-score',this.onAdjustScore);
    document.addEventListener('chronicles-restore-score',this.onRestoreScore);
    document.addEventListener('chronicles-read-progress',this.onReadProgress);
    document.addEventListener('chronicles-restore-progress',this.onRestoreProgress);
    document.addEventListener('chronicles-jump-scene',this.onJumpScene);
    document.addEventListener('chronicles-solve-game',this.onSolveGame);
    document.addEventListener('chronicles-groups',this.onGroups);
    document.addEventListener('chronicles-vote-state',this.onVoteState);
    document.addEventListener('visibilitychange',this.visibility);
    window.addEventListener('beforeunload',this.beforeUnload);
    this.animation=requestAnimationFrame(this.tick);
    if(new URLSearchParams(location.search).has('director')){this.seekScene(this.project.scenes[0].id,0);this.panel.show(this.sceneId,0);}
  }
  private shuffleLordMusicPool():void{
    const pool=this.project.assets.filter(a=>a.kind==='audio'&&a.id.startsWith('audio:ny.jingle-melodic-'));
    if(pool.length<2)return;
    const bag:typeof pool=[];
    let lastId='';
    const nextTrack=()=>{
      if(!bag.length){
        bag.push(...pool);
        for(let i=bag.length-1;i>0;i--){const j=Math.floor(Math.random()*(i+1));[bag[i],bag[j]]=[bag[j],bag[i]];}
        if(bag[bag.length-1]?.id===lastId&&bag.length>1){[bag[0],bag[bag.length-1]]=[bag[bag.length-1],bag[0]];}
      }
      const picked=bag.pop()!;
      lastId=picked.id;
      return picked;
    };
    const sceneRank=new Map(this.project.scenes.map((s,i)=>[s.id,i]));
    const targets=this.project.clips
      .filter(c=>c.kind==='audio'&&c.trackId==='A2'&&c.assetId?.startsWith('audio:ny.jingle-melodic-'))
      .sort((a,b)=>(sceneRank.get(a.sceneId)??0)-(sceneRank.get(b.sceneId)??0));
    for(const clip of targets){
      const track=nextTrack();
      clip.assetId=track.id;
      clip.sourceIn=0;
      if(typeof track.duration==='number'&&track.duration>0)clip.sourceOut=track.duration;
    }
  }
  get isPlaying():boolean{return this.playing;}
  pictureUrl(assetId:string):string|undefined{return assetUrl(this.project,assetId);}
  get currentActIndex():number{return this.route;}
  get actTime():number{return this.time;}
  get voiceVolume():number{return this.audio.voiceVolume;}
  get musicVolume():number{return this.audio.musicVolume;}
  get sfxVolume():number{return this.audio.effectsVolume;}
  setVoiceVolume(value:number):void{this.audio.voiceVolume=Math.max(0,Math.min(1,value));this.render();}
  setMusicVolume(value:number):void{this.audio.musicVolume=Math.max(0,Math.min(1,value));this.render();}
  setSfxVolume(value:number):void{this.audio.effectsVolume=Math.max(0,Math.min(1,value));this.render();}
  togglePlayPause():void{this.toggle();this.showCenterRipple();}
  toggleMute():void{this.audio.muted=!this.audio.muted;this.render();}
  toggleSubtitles():void{this.cc=!this.cc;this.showSideRipple(this.cc?'CC: ВКЛ':'CC: ВЫКЛ',this.cc);this.render();}
  toggleFullscreen():void{SFX.playClick();if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{});else void document.documentElement.requestFullscreen().catch(()=>{});}
  toggleDevAudioDirector():void{this.toggleDirector();}
  play():void{this.resumeButton.hidden=true;if(this.phase==='idle'||this.phase==='end'){this.start();return;}this.playing=true;this.last=performance.now();this.render();}
  pause():void{this.playing=false;this.transitionPreview?.pause();this.render();}
  resize(_width:number,_height:number):void{this.resizeTransport();}
  update(_dt:number):void{}
  private async setupTransport():Promise<void>{
    this.transport=await ChroniclesTransport.create({
      onPlay:()=>{this.play();this.showCenterRipple();},onPause:()=>{this.pause();this.showCenterRipple();},onPrevious:()=>this.previousPhrase(),onNext:()=>this.nextPhrase(),onSeek:ratio=>this.seekGlobal(ratio),
      onCc:()=>this.toggleSubtitles(),onFullscreen:()=>this.toggleFullscreen(),
      onMute:()=>this.toggleMute(),
      onVolume:(kind,value)=>{if(kind==='voice')this.audio.voiceVolume=value;else if(kind==='music')this.audio.musicVolume=value;else this.audio.effectsVolume=value;this.render();},
      onDirector:()=>this.toggleDirector(),onChapter:(id,sceneTime)=>{
        const chapter=this.transportChapters?.find(c=>c.id===id);
        const stop=sceneTime===undefined&&chapter?.stopId?this.project.stops.find(s=>s.id===chapter.stopId):undefined;
        if(stop){this.startStop(stop,false);return;}
        const route=this.project.sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===id);
        if(route>=0){this.seekRecorded(route,sceneTime??0);this.play();}else if(id==='SONG')this.playExtra();
      },
      versionLabel:this.project.id==='chronicles-new-year-2027'?'WS-V213':this.project.id.match(/-(v\d+)$/i)?.[1]?.toUpperCase(),
    });
    this.shell.append(this.transport.element);this.transport.element.addEventListener('pointerenter',()=>{this.hudHovered=true;this.wakeHud();});this.transport.element.addEventListener('pointerleave',()=>{this.hudHovered=false;this.wakeHud();});window.addEventListener('resize',this.resizeTransport);this.resizeTransport();this.render(true);
  }
  private resizeTransport=():void=>{this.transport?.resize(window.innerWidth,window.innerHeight);this.captionLayout='';this.render();};
  private stageWidth=0;private stageHeight=0;private stageObserver?:ResizeObserver;private captionLayoutCacheKey='';
  private layoutStage():void{
    const w=this.stageWidth||this.stage.clientWidth,h=this.stageHeight||this.stage.clientHeight;
    const key=`${w}:${h}`;if(key===this.captionLayout)return;this.captionLayout=key;this.captionLayoutCacheKey='';this.opening?.resize(w,h);
    const portrait=h>w,scale=Math.max(.35,Math.min(1.25,portrait?Math.min(w/414,h/736):Math.min(w/1280,h/720))),font=Math.round((portrait?17:21)*scale);
    this.stage.style.setProperty('--scene-font',font+'px');this.stage.style.setProperty('--scene-scale',String(scale));this.stage.classList.toggle('chronicles-portrait',portrait);
    const badge=portrait?{avatar:52,pad:10,gap:12,name:15,role:11}:{avatar:62,pad:12,gap:16,name:17,role:13};
    for(const [name,value]of Object.entries(badge))this.stage.style.setProperty('--badge-'+name,Math.round(value*scale*1.5)+'px');
    const values:Record<string,number>={font:font*2,line:Math.round(font*1.35)*2,px:Math.round((portrait?20:26)*scale),py:Math.round((portrait?10:14)*scale),max:Math.min(w*.9,(portrait?520:960)*scale)+2*Math.round((portrait?20:26)*scale),minWidth:Math.round(200*scale),minHeight:Math.round(38*scale)};
    this.captions.style.setProperty('--caption-clearance',(portrait?36:24)+'px');this.captions.style.setProperty('--caption-gap',Math.round(20*scale)+'px');
    for(const [name,value]of Object.entries(values))this.captions.style.setProperty('--caption-'+name,value+'px');
  }
  private toggleDirector():void{if(this.panel.isVisible){this.panel.hide();this.leaveDirector();}else{if(!this.sceneId)this.seekScene(this.project.scenes[0].id,0);this.overlay.hidden=true;this.panel.show(this.sceneId,this.time);this.render();}}
  private build():void{
    this.shell.setAttribute('aria-label','Хроники · фильм и режим режиссёра');this.centerRipple.setAttribute('aria-hidden','true');this.sideRipple.setAttribute('aria-hidden','true');
    window.addEventListener('pointermove',this.wakeHud,{passive:true});window.addEventListener('pointerdown',this.wakeHud,{passive:true});this.shell.addEventListener('pointerenter',this.wakeHud);
    const toolbar=node('header','chronicles-toolbar');toolbar.append(this.title);
    const tools=node('div');tools.append(button('Режиссёр',()=>{this.overlay.hidden=true;this.panel.show(this.sceneId||this.project.scenes[0].id,this.time);this.render();}),button('Открыть проект',()=>{void this.openFile()}),button('Доп. трек',()=>this.playExtra()));toolbar.append(tools);
    this.frame.alt='';this.stage.append(this.picture.element,this.captions,this.status);
    if(this.project.nearMissScore!==undefined){this.oscarFinale=new OscarFinale(this.stage);this.concertLyrics=new ConcertLyrics();this.stage.insertBefore(this.concertLyrics.element,this.captions);}
    this.stage.addEventListener('pointerdown',e=>{if(this.panel.isVisible||!this.overlay.hidden||this.memoriesModal&&!this.insert||e.button!==0||(e.target instanceof Element&&e.target.closest('button,input,select,a,.chronicles-preview-controls,.chronicles-game,.chronicles-textual,.chronicles-missing,.chronicles-memories-modal:not(.insert)')))return;const now=performance.now(),previous=this.lastClick;if(now-previous.time<300&&Math.hypot(e.clientX-previous.x,e.clientY-previous.y)<50){this.lastClick.time=0;this.toggleFullscreen();}else{this.lastClick={time:now,x:e.clientX,y:e.clientY};this.togglePlayPause();}});
    this.stage.addEventListener('pointerdown',e=>this.dragPreview(e));
    this.previewControls.append(this.previewPlay,button('↤ К началу',()=>{this.time=0;this.render(true)}));this.stage.append(this.previewControls);
    this.memoriesPins.hidden=true;
    this.overlayActions.append(this.overlayButton);
    this.overlay.append(this.memoriesPins,this.overlayActions);
    this.loadingCover.hidden=true;
    this.loadingBadge.setAttribute('role','status');this.loadingBadge.setAttribute('aria-live','polite');
    this.loadingBadge.innerHTML='<span class="chronicles-loading-spinner" aria-hidden="true"></span><span>Загрузка…</span>';
    this.loadingCover.append(this.loadingBadge);
    this.resumeButton.hidden=true;
    this.resumeButton.type='button';
    this.resumeButton.onclick=()=>this.play();
    this.stage.append(this.overlay,this.loadingCover,this.centerRipple,this.sideRipple,this.resumeButton);
    this.gameQuestion.id='chronicles-game-question';this.gameView.setAttribute('aria-labelledby',this.gameQuestion.id);
    this.context.alt='Контекст из исходного сообщения; разгадка скрыта';this.context.hidden=true;
    this.answer.setAttribute('aria-label','Буква, слово или окончательный ответ');this.answer.autocomplete='off';this.answer.spellcheck=false;
    this.answerButton.type='submit';this.answerForm.append(this.answer,this.answerButton);
    this.answerForm.addEventListener('submit',e=>{e.preventDefault();void this.submit()});
    this.answer.addEventListener('input',()=>{if(this.round?.draft){if(this.answer.value.normalize('NFC').trim().length===this.round.letters?.answer.length)this.round.draft.startAt(0);this.round.draft.update(this.answer.value);this.renderBoard();if(this.answer.classList.contains('tile-input')){const end=this.answer.value.length;try{this.answer.setSelectionRange(end,end);}catch{}}}});
    this.answer.addEventListener('keydown',e=>{if(e.key==='Backspace'&&!this.answer.value&&this.round?.draft){this.round.draft.clear();this.renderBoard();}});
    this.answerNotice.setAttribute('role','status');
    this.playerNotice.hidden=true;this.voteBar.hidden=true;this.voteBar.append(this.voteText,this.voteButton);
    this.gameView.append(this.gameQuestion,this.gameMedia,this.tieNotice,this.playerNotice,this.choices,this.voteBar,this.answerNotice,this.board,this.answerForm);this.gameView.hidden=true;this.stage.append(this.gameView);
    this.missing.hidden=true;this.missing.append(this.missingText,this.missingNext);this.stage.append(this.missing);
    const bar=node('footer','chronicles-bar'),controls=node('div','chronicles-controls');
    this.playButton.setAttribute('aria-label','Воспроизведение / пауза');this.ccButton.setAttribute('aria-label','Субтитры');
    controls.append(this.playButton,button('⏮',()=>this.previousPhrase()),button('⏭',()=>this.nextPhrase()),this.ccButton,this.timeLabel);
    this.progress.type='range';this.progress.min='0';this.progress.max='10000';this.progress.value='0';this.progress.setAttribute('aria-label','Перейти к записанному фрагменту');this.progress.addEventListener('input',()=>this.seekGlobal(Number(this.progress.value)/10000));controls.append(this.progress);
    for(const [label,key]of [['Голос','voiceVolume'],['Музыка','musicVolume'],['SFX','effectsVolume']] as const){const l=node<HTMLLabelElement>('label','chronicles-volume',label),range=node<HTMLInputElement>('input');range.type='range';range.min='0';range.max='1';range.step='.01';range.value=String(this.audio[key]);range.setAttribute('aria-label',label);range.addEventListener('input',()=>{this.audio[key]=Number(range.value);this.render()});l.append(range);controls.append(l);}
    controls.append(button('⛶',()=>{if(document.fullscreenElement)void document.exitFullscreen();else void this.shell.requestFullscreen()}));
    bar.append(controls,this.stopBar);this.shell.append(toolbar,this.stage,bar);document.body.append(this.shell);
    document.getElementById('oscar-boot-splash')?.remove();
    if(typeof ResizeObserver!=='undefined'){
      this.stageObserver=new ResizeObserver(entries=>{
        for(const entry of entries){this.stageWidth=entry.contentRect.width;this.stageHeight=entry.contentRect.height;}
      });
      this.stageObserver.observe(this.stage);
    }
  }
  private getMarkdown():string{return serializeProject(this.project,this.markdown);}
  private async save():Promise<void>{
    const markdown=this.getMarkdown(), generation=this.editGeneration, documentGeneration=this.documentGeneration;
    const saved=await this.storage.save(markdown,this.version);
    if(this.documentGeneration===documentGeneration){this.markdown=markdown;this.version=saved.version;this.dirty=this.editGeneration!==generation;}
    this.message(this.dirty?'Снимок сохранён; более новые правки ещё не записаны.':'Сохранено в файл: '+saved.path);this.render();
  }
  private async openFile():Promise<void>{try{const text=await this.storage.pickAndOpen();if(text)await this.import(text);}catch(e){this.message(e instanceof Error?e.message:String(e));}}
  private async import(text:string):Promise<void>{
    const doc=parseProject(text),errors=validateProject(doc.project).filter(d=>d.severity==='error'&&d.code!=='unresolved_anchor');
    if(errors.length)throw new Error(errors.slice(0,3).map(e=>e.message).join(' '));
    this.replace(text);this.version=undefined;this.dirty=true;this.editGeneration++;this.seekScene(this.project.scenes[0].id,0);this.panel.refresh();this.message('Проект импортирован. Сохраните файл после проверки.');
  }
  private replace(text:string):void{const d=parseProject(text);this.cancel();this.documentGeneration++;this.project=d.project;this.markdown=d.markdown;this.prepareVoices();this.rememberBaseline();this.stopState.clear();this.comments.clear();this.phase='idle';this.buildMarkers();this.render();}
  private async editSpeech(id:string,text:string):Promise<void>{
    const u=this.project.utterances.find(u=>u.id===id);if(!u||u.text===text)return;
    u.text=text;u.textHash=await sha256(text);u.words=[];this.prepareVoices();invalidateTimelineCache(this.project);this.dirty=true;this.editGeneration++;this.audio.stop();this.panel.refresh();this.render();this.message('Текст изменён: запись и привязки к словам требуют обновления.');
  }
  /** A question the host has passed by without an answer does not count. */
  private get questionTotal():number{return countedQuestions(this.project,this.played,this.phase==='idle'?0:this.route);}
  private get newYearScore():number{return Math.max(0,Math.min(this.questionTotal,this.solved.size+this.extraScore));}
  /** In the New Year film a line without a recording goes on as subtitles; other films ask the presenter to read it. */
  private prepareVoices():void{if(this.project.id==='chronicles-new-year-2027')prepareSilentLines(this.project,id=>Boolean(assetUrl(this.project,id)));}
  private needsReader(u:Utterance):boolean{
    return this.project.id!=='chronicles-new-year-2027'&&(!u.audioAssetId||!u.duration||!assetUrl(this.project,u.audioAssetId)||Boolean(u.textHash&&u.audioTextHash&&u.textHash!==u.audioTextHash));
  }
  private showStartOverlay():void{
    const label=this.project.id==='chronicles-new-year-2027'?'Начать':'Начать просмотр';
    this.showOverlay(label,()=>this.start());
    if(this.project.id!=='chronicles-new-year-2027')return;
    if(window===window.parent)this.showSleighVideo();
    // The host page looks for this class to press the very first button by itself.
    this.overlay.classList.add('intro-sleigh');
  }
  /** Looping Lord-on-a-sleigh splash behind the overlay button. */
  private showSleighVideo():void{
    // From the page's own address: the published copy has a <base> that points elsewhere.
    const art=(name:string)=>new URL('../../interactive_game/shared/theme-newyear/'+name,location.href).href;
    const video=document.createElement('video');
    video.className='intro-sleigh-video';
    video.src=art('intro-sleigh-loop.mp4?v=ny176');
    video.poster=art('intro-sleigh-poster.jpg?v=ny83');
    video.autoplay=true;video.loop=true;video.muted=true;video.playsInline=true;video.preload='auto';
    this.overlay.prepend(video);
    this.overlay.classList.add('sleigh-splash');
    void video.play().catch(()=>{});
  }
  private clearSleighVideo():void{
    this.overlay.classList.remove('intro-sleigh','sleigh-splash');
    const video=this.overlay.querySelector<HTMLVideoElement>('.intro-sleigh-video');
    if(video){video.pause();video.removeAttribute('src');video.load();video.remove();}
  }
  private showOverlay(label:string,action:()=>void):void{
    this.closeMemories();
    this.overlay.classList.remove('host-frame');
    this.clearSleighVideo();
    this.overlay.querySelector('.host-picture')?.remove();
    this.overlayButton.removeAttribute('title');
    this.overlayButton.textContent=label;this.overlayButton.onclick=action;
    this.overlayButton.disabled=false;
    this.memoriesPins.hidden=true;this.memoriesPins.replaceChildren();
    this.overlay.hidden=false;
  }
  private insertPart(parts:number[],at:number):{part:number;time:number}{
    let part=0,time=Math.max(0,at);
    while(part<parts.length-1&&time>=parts[part]-.01)time=Math.max(0,time-parts[part++]);
    return {part,time:Math.min(time,parts[part]-.05)};
  }
  private loadInserts():void{void preloadInserts(this.project.scenes.flatMap(s=>s.htmlClip?.src??[]));}
  private openInsert(route:number,at=0):void{
    const scene=this.project.scenes.find(s=>s.id===this.sceneId),clip=scene?.htmlClip;
    if(!scene||!clip)return;
    const {part,time}=this.insertPart(clip.parts,at),first=clip.startSlide??1,live=Boolean(clip.live);
    const finish=this.openMemories([{label:scene.title,src:clip.src,startSlide:first+part}],0,{live,time:live?0:time,done:()=>{this.playHostContinue();this.enterRoute(route+1,true);}});
    this.insert={sceneId:scene.id,parts:clip.parts,first,live,part,time,at:performance.now(),finish};
  }
  /** The place inside the open insert, as on the timeline. */
  private insertTime():number{const insert=this.insert;return insert?insert.parts.slice(0,insert.part).reduce((sum,part)=>sum+part,0)+insert.time:0;}
  private seekInsert(at:number):void{
    const insert=this.insert;if(!insert)return;
    if(at<0){this.seekRecorded(this.route,Math.max(0,sceneDuration(this.project,insert.sceneId)+at));return;}
    if(at>=insert.parts.reduce((sum,part)=>sum+part,0)){insert.finish();return;}
    const {part,time}=this.insertPart(insert.parts,at);
    this.memoriesBridge?.()?.go?.(insert.first+part,insert.live?undefined:time);
    Object.assign(insert,{part,time,at:performance.now()});this.render();
  }
  /** A recording tells its own time. The clock never stops while a speaker talks: a slide that needs longer gets a longer place on the timeline. */
  private followInsert(slide:number,time?:number):void{
    const insert=this.insert;if(!insert)return;
    const now=performance.now(),part=Math.max(0,Math.min(insert.parts.length-1,slide-insert.first));
    if(insert.part!==part){insert.part=part;insert.time=0;}
    else if(time===undefined&&this.playing)insert.time+=(now-insert.at)/1000;
    if(insert.live&&insert.time>insert.parts[part]-.1){
      if(!this.plannedParts.has(insert.sceneId))this.plannedParts.set(insert.sceneId,[...insert.parts]);
      insert.parts[part]=insert.time+SLIDE_EXTENSION;this.refreshTimeline();
    }
    insert.time=Math.min(insert.parts[part]-.05,time??insert.time);
    insert.at=now;
  }
  private openMemories(memories:MemoryClip[],initialIndex=0,insert?:{live:boolean;time:number;done:()=>void}):()=>void{
    this.closeMemories();
    // Under the slides of a live speaker the music of the scene goes on, as in every other pause for speech.
    const live=Boolean(insert?.live);
    if(live)this.audio.holdAmbience(this.project,this.sceneId);
    this.audio.stop(false,live);
    const modal=node('div','chronicles-memories-modal');
    modal.setAttribute('role','dialog');modal.setAttribute('aria-modal','true');modal.setAttribute('aria-label','Архив прожарок');
    const bar=node('div','chronicles-memories-bar');
    const tabs=node('div','chronicles-memories-tabs');
    const controls=node('div','chronicles-memories-controls');
    const frame=node<HTMLIFrameElement>('iframe','chronicles-memories-frame');
    frame.allow='autoplay; fullscreen';
    const bridge=():MemBridge|undefined=>(frame.contentWindow as (Window&{__memoryBridge?:MemBridge})|null)?.__memoryBridge;
    const prevBtn=button('⏮',()=>bridge()?.prev(),'chronicles-memories-ctl');prevBtn.title='Предыдущий слайд';
    const playBtn=button('⏯',()=>bridge()?.toggle?.(),'chronicles-memories-ctl');playBtn.title='Пауза / Старт (Пробел)';
    const nextBtn=button('⏭',()=>bridge()?.next(),'chronicles-memories-ctl');nextBtn.title='Следующий слайд';
    const slideBadge=node('span','chronicles-memories-slide','1/1');
    const seekInput=node<HTMLInputElement>('input','chronicles-memories-seek');
    seekInput.type='range';seekInput.min='0';seekInput.max='100';seekInput.step='0.1';seekInput.value='0';seekInput.disabled=true;
    let dragging=false,completed=false,ready=false;
    const finish=()=>{if(completed)return;completed=true;this.closeMemories();if(insert&&!this.playing)this.play();insert?.done();};
    seekInput.addEventListener('pointerdown',()=>{dragging=true;});
    seekInput.addEventListener('pointerup',()=>{dragging=false;});
    seekInput.addEventListener('change',()=>{dragging=false;bridge()?.seek?.(Number(seekInput.value));});
    seekInput.addEventListener('input',()=>{bridge()?.seek?.(Number(seekInput.value));});
    const timeBadge=node('span','chronicles-memories-time','0:00 / 0:00');
    controls.append(prevBtn,playBtn,nextBtn,slideBadge,seekInput,timeBadge);
    const tabButtons:HTMLButtonElement[]=[];
    const select=(index:number)=>{
      const item=memories[index];if(!item)return;
      tabButtons.forEach((b,i)=>b.classList.toggle('active',i===index));
      seekInput.value='0';seekInput.disabled=true;timeBadge.textContent='0:00 / 0:00';
      if(insert){
        // The timeline may have been moved while the page was on its way: it opens at the place that is current now.
        frame.style.visibility='hidden';
        frame.onload=()=>{window.setTimeout(()=>{
          const place=this.insert,page=bridge();if(this.memoriesModal!==modal||!place||!page)return;
          if(place.live)page.go?.(place.first+place.part);
          else if(place.time)page.go?.(place.first+place.part,place.time);
          else{page.go?.(place.first+place.part);page.autoStart?.();}
          place.at=performance.now();ready=true;frame.style.visibility='';
        },120);};
        void insertPage(item.src).then(url=>{if(this.memoriesModal===modal)frame.src=url+(live?'':'#'+(this.insert?this.insert.first+this.insert.part:item.startSlide??1));});
        return;
      }
      const url=new URL('../../'+item.src,location.href);
      if(item.startSlide)url.hash='#'+item.startSlide;
      frame.onload=()=>{window.setTimeout(()=>bridge()?.autoStart?.(),120);};
      frame.src=url.href;
    };
    memories.forEach((item,i)=>{
      const b=button(item.label,()=>select(i),'chronicles-memories-tab');
      tabButtons.push(b);tabs.append(b);
    });
    const close=button('✕ Вернуться к Толе',()=>finish(),'chronicles-memories-close');
    bar.append(tabs,controls,close);
    // An insert is a part of the film: its own buttons and timeline are enough, and a click falls through to the frame of the film.
    if(insert){frame.tabIndex=-1;modal.classList.add('insert');modal.setAttribute('aria-label',memories[0].label);modal.append(frame);}else modal.append(bar,frame);
    this.stage.append(modal);
    this.memoriesModal=modal;this.memoriesBridge=bridge;
    this.onMemoriesKey=(e:KeyboardEvent)=>{if(e.key==='Escape'&&!insert)finish();};
    window.addEventListener('keydown',this.onMemoriesKey);
    const sync=()=>{
      const st=bridge()?.state();
      if(!st||insert&&!ready)return;
      if(insert){
        this.followInsert(st.slide,st.time);
        if(st.finished)finish();else if(st.done&&this.playing)bridge()?.next();
        return;
      }
      slideBadge.textContent=`${st.slide}/${st.total}`;
      playBtn.textContent=st.playing?'⏸':'▶';
      seekInput.disabled=!st.canSeek;
      if(st.canSeek){
        seekInput.max=String(st.duration);
        if(!dragging)seekInput.value=String(st.currentTime);
        timeBadge.textContent=`${clock(st.currentTime??0)} / ${clock(st.duration??0)}`;
      }else{
        timeBadge.textContent='—';
      }
    };
    this.memoriesTimer=window.setInterval(sync,200);
    select(initialIndex);
    return finish;
  }
  private closeMemories():void{
    if(this.memoriesTimer!==undefined){window.clearInterval(this.memoriesTimer);this.memoriesTimer=undefined;}
    if(!this.memoriesModal)return;
    window.removeEventListener('keydown',this.onMemoriesKey);
    const iframe=this.memoriesModal.querySelector('iframe');
    if(iframe)iframe.src='about:blank';
    this.memoriesModal.remove();
    this.memoriesModal=undefined;this.memoriesBridge=undefined;this.insert=undefined;
  }
  private message(text:string):void{this.status.textContent=text;}
  private cancel(preserveJingles=false,preserveAmbience=false):void{this.closeMemories();this.setVerdictHidden(false);if(this.stop&&this.stopState.has(this.stop.id)&&this.stopState.get(this.stop.id)!=='Пройдено')this.stopState.set(this.stop.id,'Пропущено');this.epoch++;this.hold=undefined;this.audio.stop(preserveJingles,preserveAmbience);this.queue=[];this.queueDone=undefined;this.segmentId=undefined;this.segmentEnd=undefined;this.manualDone=undefined;this.missing.hidden=true;this.manual=false;this.gameView.hidden=true;this.clearSleighVideo();this.overlay.hidden=true;this.captions.textContent='';this.layers.forEach(n=>n.remove());this.layers.clear();}
  private setVerdictHidden(hidden:boolean):void{
    for(const dialog of document.querySelectorAll<HTMLElement>('dialog.lord-verdict[open]'))
      dialog.style.display=hidden?'none':'';
  }
  private start():void{this.resumeButton.hidden=true;this.previewEnding=undefined;this.comments.clear();if(this.phase!=='idle'){document.dispatchEvent(new Event('oscar-restart'));this.solved.clear();this.played.clear();this.extraScore=0;this.lastAnswered=undefined;}
    for(const [id,parts] of this.plannedParts)this.project.scenes.find(s=>s.id===id)?.htmlClip?.parts.splice(0,parts.length,...parts);
    this.plannedParts.clear();this.loadInserts();this.refreshTimeline();this.stopState.clear();this.preview=false;this.playing=true;this.last=performance.now();this.route=0;this.enterRoute(0);}
  private enterRoute(index:number,preserveJingles=false):void{
    this.wakeHud();this.transitionSound=undefined;
    const target=this.project.sequence[index];
    this.cancel(preserveJingles,target?.kind==='stop');this.preview=false;this.extra=false;this.route=index;this.event=undefined;this.stop=undefined;this.round=undefined;
    if(!target){this.phase='end';this.playing=false;this.showOverlay('Начать заново',()=>this.start());this.render();return;}
    if(target.kind==='stop'){const stop=this.project.stops.find(s=>s.id===target.stopId);if(stop)this.startStop(stop,false,preserveJingles);return;}
    this.phase='scene';this.sceneId=target.sceneId;this.time=0;this.manualIndex=0;
    const scene=this.project.scenes.find(s=>s.id===this.sceneId)!;
    this.manual=false;
    if(scene.utteranceIds.length){this.playQueue(scene.utteranceIds,()=>this.finishRecordedScene(index),true);return;}
    this.render();
  }
  // Programme diamonds enter the live step. Normal playback keeps its recorded introduction.
  openProgrammeEvent(id:string, target:'speaker'|'drawing'|'question'):void{
    if(id==='NY-TOLYA'||this.project.scenes.find(s=>s.id===id)?.htmlClip){
      const route=this.project.sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===id);
      if(route<0)return;
      this.cancel();this.preview=false;this.extra=false;this.stop=undefined;this.round=undefined;
      this.route=route;this.sceneId=id;this.phase='scene';this.time=sceneDuration(this.project,id);
      this.playing=true;this.advanceScene(route);
      return;
    }
    const stop=this.project.stops.find(s=>s.id===id);
    if(!stop)return;
    this.startStop(stop,target==='question',false,true);
    if(target==='drawing')document.dispatchEvent(new Event('oscar-drawing'));
  }
  private startStop(stop:Stop,directGame:boolean,preserveJingles=false,skipIntro=false):void{
    if(this.previewEnding){this.previewEnding=undefined;this.refreshTimeline();}
    this.wakeHud();
    if(this.project.id!=='chronicles-new-year-2027')this.audio.holdAmbience(this.project,stop.roomSceneId);this.cancel(preserveJingles,this.project.id!=='chronicles-new-year-2027'||!directGame);this.stop=stop;this.preview=false;this.route=this.project.sequence.findIndex(n=>n.kind==='stop'&&n.stopId===stop.id);this.playing=true;
    if(this.project.id==='chronicles-new-year-2027'&&!directGame)this.audio.holdAmbience(this.project,stop.handoffSceneId);
    this.stopState.set(stop.id,directGame?'В игре':'Передача');
    if(directGame){this.beginGame(false,skipIntro);return;}
    this.phase='handoff';this.sceneId=stop.handoffSceneId;this.time=0;
    if(skipIntro){this.time=sceneDuration(this.project,this.sceneId);this.waitForHost();return;}
    this.showOverlay(this.project.id==='chronicles-new-year-2027'?'▶ Продолжить':'Продолжить',()=>{if(this.phase==='host')this.beginGame()});this.overlayButton.disabled=true;
    // The handoff voice plays over its clean frame; the host UI appears only afterwards.
    this.overlay.hidden=true;
    const ids=this.project.scenes.find(s=>s.id===this.sceneId)?.utteranceIds??[];
    this.playQueue(ids,()=>this.finishHandoff(),true);
  }
  private finishHandoff():void{
    if(sceneDuration(this.project,this.sceneId)>this.time+.001){this.phase='handoff';this.segmentId=undefined;this.segmentEnd=undefined;this.render();return;}
    this.waitForHost();
  }
  private waitForHost():void{
    if(!this.stop)return;
    if(this.stop.autoStart){this.beginGame(true);return;}
    this.stopState.set(this.stop.id,'Ожидание');this.waitForContinuation('host',()=>this.beginGame(true));
    const stop=this.stop;
    if(stop.hostCue)this.overlayButton.title=stop.hostCue;
    if(stop.memories?.length){
      const memories=stop.memories;
      this.memoriesPins.replaceChildren();
      memories.forEach((item,i)=>{
        const card=node<HTMLButtonElement>('button',`chronicles-memory-card ${i===0?'memory-left':'memory-right'}`);
        const eyebrow=node('span','memory-eyebrow',`Воспоминание ${i+1}`);
        const title=node('strong','memory-title',item.label);
        const hint=node('span','memory-hint','▶ Смотреть');
        card.append(eyebrow,title,hint);
        card.onclick=()=>this.openMemories(memories,i);
        this.memoriesPins.append(card);
      });
      this.memoriesPins.hidden=false;
    }
    if(stop.holdHandoffFrame)this.holdSpeakerFrame(stop.handoffSceneId,stop.hostCue?.split(' · Продолжить')[0]??'');
  }
  /** While the presenter speaks live, keep the frame the scene ended on: it shows the person who took the floor. */
  private holdSpeakerFrame(sceneId:string,alt:string):void{
    const start=(c:Clip)=>clipRange(this.project,c)?.start??0;
    const frame=this.project.clips.filter(c=>c.sceneId===sceneId&&c.kind==='frame'&&c.enabled!==false).sort((a,b)=>start(b)-start(a))[0];
    const url=frame?.assetId&&assetUrl(this.project,frame.assetId);
    if(!url)return;
    const picture=new Image();
    picture.className='host-picture';
    picture.alt=alt;
    picture.src=url;
    this.clearSleighVideo();
    this.overlay.prepend(picture);
    this.overlay.classList.add('host-frame');
  }
  private waitForContinuation(phase:'host'|'game_done',next:()=>void):void{
    this.feedbackAnimations.forEach(a=>a.cancel());this.feedbackAnimations=[];this.centerRipple.textContent='';this.sideRipple.textContent='';this.audio.stop(true,true);this.phase=phase;this.segmentId=undefined;this.segmentEnd=undefined;this.gameView.hidden=true;this.captions.textContent='';this.layers.forEach(layer=>layer.remove());this.layers.clear();this.message('');
    this.showOverlay(this.project.id==='chronicles-new-year-2027'?'▶ Продолжить':'Продолжить',()=>{
      if(this.phase===phase){
        if(phase==='host')this.playHostContinue();
        this.playing=true;this.last=performance.now();next();
      }
    });
    if(this.project.id==='chronicles-new-year-2027')this.showSleighVideo();
    this.render();
  }
  /** Applause after a live speech, on the way back to the film. */
  private playHostContinue():void{
    const cues=this.project.clips.filter(c=>c.sceneId===this.sceneId&&c.kind==='sfx'&&c.enabled!==false&&c.event==='HOST_CONTINUE');
    for(const cue of cues)this.audio.playOneShot(this.project,cue,`host:${this.epoch}:${cue.id}`);
  }
  private beginGame(preserveJingles=false,skipIntro=false):void{
    if(!this.stop)return;this.playing=true;this.last=performance.now();this.clearSleighVideo();this.overlay.hidden=true;this.audio.stop(preserveJingles,true);this.phase='game_intro';this.sceneId=this.stop.gameSceneId;this.round=new GameRound(this.stop.game);this.answerNotice.textContent='';this.gameResult=undefined;this.stopState.set(this.stop.id,'В игре');this.answer.value='';
    this.commented=this.voted=0;if(this.comments.delete(this.stop.id))this.refreshTimeline();
    this.gameView.dataset.runId=globalThis.crypto?.randomUUID?.()??`${Date.now()}-${Math.random()}`;
    this.gameView.dataset.gameId=this.stop.id;this.gameView.toggleAttribute('data-groups',Boolean(this.stop.game.groups));this.voteBar.hidden=true;
    this.tieLeaders=[];this.tieAnnounced=false;
    if(!this.stop.game.groups&&!this.stop.game.lordFormat)this.audio.clearAmbience();
    if(skipIntro){
      this.branchIds=[...this.stop.game.introIds];
      this.time=stopTimelineDuration(this.project,this.stop).game;
      this.waitForAnswer();return;
    }
    this.prepareGameView();
    const silent=document.documentElement.hasAttribute('data-no-drawings')?this.stop.game.drawnIntroIds??[]:[];
    const intro=this.stop.game.introIds.filter(id=>!silent.includes(id));
    // Without the joke its time is skipped too.
    if(silent.length)this.time=utteranceRanges(this.project,this.sceneId).find(r=>r.id===intro[0])?.start??0;
    this.playQueue(intro,()=>this.waitForAnswer(),!silent.length);
  }
  private waitForAnswer():void{
    if(!this.stop||!this.round)return;
    if(!this.stop.game.groups&&!this.stop.game.lordFormat)this.audio.clearAmbience();
    this.phase='game_wait';this.segmentEnd=undefined;this.segmentId=undefined;this.event='WAIT_'+this.stop.game.id;this.captions.textContent='';
    this.prepareGameView();
    this.render();if(this.stop.game.kind!=='choice')this.answer.focus({preventScroll:true});
  }
  private prepareGameView():void{
    if(!this.stop||!this.round)return;
    delete this.gameView.dataset.result;this.gameQuestion.textContent=this.stop.game.question;this.configureGamePresentation();
    this.context.hidden=true;
    this.choices.replaceChildren();
    for(const option of this.stop.game.options??[]){const b=button('',()=>{this.answer.value=option.id;void this.submit()});b.append(node('span','chronicles-option-letter',option.id+(this.stop.game.groups?'':':')),node('span','chronicles-option-text',option.text));b.dataset.option=option.id;b.disabled=this.round.attempted.has(option.id);if(b.disabled)b.classList.add('is-wrong');this.choices.append(b);}
    this.choices.hidden=this.stop.game.kind!=='choice';this.board.hidden=this.stop.game.kind!=='word';this.answerNotice.hidden=this.stop.game.kind==='choice';this.answerForm.hidden=this.stop.game.kind==='choice';
    this.answer.classList.toggle('tile-input',this.stop.game.kind==='word');this.answer.placeholder=this.stop.game.kind==='free'?'Ваш ответ':'Буква или слово';
    this.answerButton.disabled=false;this.answer.disabled=false;this.answer.value='';if(this.round.draft&&this.round.letters){this.round.draft.clear();const next=this.round.letters.cells.findIndex(letter=>!letter);this.round.draft.startAt(next<0?0:next);}this.renderBoard();
    this.updateGameReveal();
  }
  private updateGameReveal():void{
    this.gameView.dataset.phase=this.phase;
    if(!this.stop||!this.round||!['game_intro','game_wait','reaction'].includes(this.phase))return;
    const intro=this.phase==='game_intro',reveal=gamePresentation(this.project,this.stop,this.time),waiting=this.phase==='game_wait';
    this.gameView.hidden=intro&&!reveal.visible;
    // The darkening behind the answers waits for the first of them.
    this.gameView.dataset.answers=intro&&this.stop.game.kind==='choice'&&!reveal.options.some(Boolean)?'pending':'shown';
    this.choices.querySelectorAll('button').forEach((b,i)=>{
      const visible=!intro||reveal.options[i]===true;
      b.classList.toggle('is-unrevealed',!visible);b.setAttribute('aria-hidden',String(!visible));
      b.disabled=!waiting||this.round!.attempted.has(b.dataset.option??'');
      b.classList.toggle('is-tie-leader',this.tieLeaders.includes(b.dataset.option??''));
      b.classList.toggle('is-tie-other',this.tieLeaders.length>0&&!this.tieLeaders.includes(b.dataset.option??''));
    });
    this.tieNotice.hidden=!this.tieLeaders.length;
    this.tieNotice.textContent=this.tieLeaders.length?'Решающее слово ведущего. Нажмите выделенный вариант.':'';
    this.answer.disabled=!waiting;this.answerButton.disabled=!waiting;
  }
  private configureGamePresentation():void{
    if(!this.stop)return;
    const game=this.stop.game,show=game.show??(game.kind==='word'?'pole_chudes':game.kind==='choice'?'millionaire':'chgk');
    this.gameView.dataset.mechanic=show;
    this.gameView.dataset.show=game.lordFormat?'lord':show;
    this.gameView.dataset.format=game.lordFormat??'';
    for(const name of ['question','answer','selected','correct','wrong','tile','ring'] as GameGraphic[]){
      const id=game.graphics?.[name],url=id?assetUrl(this.project,id):undefined;
      if(url)this.gameView.style.setProperty('--show-'+name,`url(${JSON.stringify(url)})`);else this.gameView.style.removeProperty('--show-'+name);
    }
  }
  private renderBoard():void{
    if(!this.round?.letters||!this.round.draft)return;
    const round=this.round, known=round.letters!.cells, selected=document.activeElement===this.answer;
    this.board.replaceChildren();known.forEach((letter,i)=>{const b=button(round.draft!.cells[i]||letter||'',()=>{if(this.phase!=='game_wait')return;round.draft!.startAt(i);this.answer.value='';this.answer.focus();this.renderBoard();b.classList.add('selected')});b.setAttribute('aria-label',`Буква ${i+1}: ${letter||'пусто'}`);b.classList.toggle('revealed',Boolean(letter));b.disabled=this.phase!=='game_wait';this.board.append(b)});
    if(selected&&document.activeElement!==this.answer)this.answer.focus({preventScroll:true});
  }
  private async submit():Promise<void>{
    if(this.phase!=='game_wait'||!this.round||!this.stop)return;
    // An answer typed on pause is still an answer: the film goes on with it.
    if(!this.playing){if(this.stop.game.kind==='choice')return;this.play();}
    if(this.tieLeaders.length&&!this.tieLeaders.includes(this.answer.value))return;
    this.tieLeaders=[];
    const raw=this.round.draft?this.round.draft.submission(this.round.letters!.cells).value:this.answer.value;
    const result=this.round.submit(raw);
    if(this.project?.id==='chronicles-new-year-2027' && window.parent!==window && ['correct','wrong','exhausted','letter_correct','letter_misplaced','word_wrong','letter_wrong'].includes(result.event)){
      const detail={round:this.round,raw,result,muted:()=>this.audio.muted,show:undefined as undefined|(()=>Promise<void>)};
      this.tellHost('ny-verdict',detail);
      this.showAnswerNotice(result,raw);this.reactToAnswer(result,detail.show);
    }else{this.showAnswerNotice(result,raw);this.reactToAnswer(result);}
  }
  private showAnswerNotice(result:AnswerResult,raw:string):void{
    if(!this.stop||!this.round||this.stop.game.kind==='choice')return;
    const spoken=result.final||reactionCandidates(this.stop.game,result).length>0;
    this.answerNotice.textContent=spoken?'':answerNotice(this.round,result,raw);
    this.answerNotice.dataset.event=result.event;
    if(spoken||!this.answerNotice.textContent)return;
    this.answerNotice.animate([{opacity:0,transform:'scale(.92)'},{opacity:1,transform:'none'}],{duration:220,easing:'ease-out'});
    const file=LETTER_SOUNDS[result.event],asset=file&&this.project.assets.find(a=>a.kind==='audio'&&a.path?.endsWith(file));
    if(asset)this.audio.playOneShot(this.project,{id:'answer-sound',sceneId:this.sceneId,trackId:'A6',kind:'sfx',assetId:asset.id,start:{type:'scene',edge:'start',offset:0},gain:.55},`answer:${this.epoch}:${++this.answerSounds}`);
  }
  private answerSounds=0;
  private reactToAnswer(result:AnswerResult,verdict?:()=>Promise<void>):void{
    if(!this.stop)return;const game=this.stop.game;this.gameResult=result;
    if(this.project.id==='chronicles-new-year-2027'&&result.final&&!game.groups){
      // Playing a question again replaces its point.
      if(result.event==='correct')this.solved.add(this.stop.id);else this.solved.delete(this.stop.id);
      this.played.add(this.stop.id);this.lastAnswered=this.stop.id;this.refreshTimeline();
    }
    this.phase='reaction';this.gameView.dataset.result=result.event;this.answer.disabled=true;this.answerButton.disabled=true;
    this.choices.querySelectorAll('button').forEach(b=>{b.disabled=true;if(b.dataset.option===result.optionId){b.classList.add('chosen');if(result.event==='correct')b.classList.add('is-correct');else if(result.event==='wrong'||result.event==='exhausted')b.classList.add('is-wrong');}});this.renderBoard();
    const ids=this.nextVariant(reactionCandidates(game,result));
    if(result.event==='reveal_all'||game.kind==='free'&&result.event==='wrong'||this.project.id==='chronicles-new-year-2027'&&result.event==='exhausted')ids.push(...game.reactions.reveal??[]);
    if(result.final)this.audio.clearBed();
    this.planComments(spokenSeconds(this.project,ids)+(result.final?verdict?HOST_CARDS.verdict+HOST_CARDS.names+HOST_CARDS.score:0:plannedComments(this.project,this.stop,this.hosted)));
    this.playQueue(ids,()=>{
      if(result.event==='reveal_all'&&!game.groups)this.choices.querySelectorAll('button').forEach(b=>b.classList.add('removed'));
      if(result.final){
        const round=this.round;
        if(verdict){this.phase='game_done';void verdict().finally(()=>{if(this.round===round&&this.phase==='game_done')this.finishGame();});}
        else this.finishGame();
      }
      else this.waitForAnswer();
    });
  }
  /** One of the lines written for the same case; the next time it will be the next one. */
  private nextVariant(candidates:string[]):string[]{
    const key=candidates.join('|'),count=this.reactionCount.get(key)??0;this.reactionCount.set(key,count+1);
    return candidates.length?[candidates[count%candidates.length]]:[];
  }
  private prompt(kind:string):void{if(this.phase!=='game_wait'||!this.stop)return;const ids=this.stop.game.reactions[kind]??[];this.phase='reaction';this.planComments(spokenSeconds(this.project,ids)+plannedComments(this.project,this.stop,this.hosted));this.playQueue(ids,()=>this.waitForAnswer());}
  /** The timeline of this question: the comments heard so far and `left` seconds still to come. */
  private planComments(left:number):void{if(!this.stop)return;this.comments.set(this.stop.id,this.commented+left);this.refreshTimeline();}
  /** The clock of the comments never runs past their plan: the last card may wait for the host. */
  private passComments(seconds:number):void{if(this.stop)this.commented=Math.min(this.commented+Math.max(0,seconds),Math.max(this.commented,this.comments.get(this.stop.id)??0));}
  /** The game page adds its cards with names and scores to the comments. */
  private get hosted():boolean{return this.project.id==='chronicles-new-year-2027'&&Boolean(window.frameElement?.closest('#chroniclesEmbed'));}
  private finishGame():void{if(!this.stop)return;this.planComments(0);this.stopState.set(this.stop.id,'Пройдено');this.advanceScene(this.route);}
  private finishRecordedScene(route:number):void{
    if(sceneDuration(this.project,this.sceneId)>this.time+.001){this.phase='scene';this.segmentId=undefined;this.segmentEnd=undefined;this.render();return;}
    this.advanceScene(route);
  }
  private advanceScene(route:number):void{
    const currentScene=this.phase==='scene'?this.project.scenes.find(s=>s.id===this.sceneId):undefined;
    if(currentScene?.htmlClip && !this.memoriesModal){
      this.openInsert(route);
      return;
    }
    if(this.phase==='scene' && this.sceneId==='NY-TOLYA'){
      this.waitForContinuation('host',()=>this.enterRoute(route+1,true));
      this.holdSpeakerFrame('NY-TOLYA','Толя · Новогодний тост');
      return;
    }
    const sequence=this.project.sequence,ending=(index:number)=>{const n=sequence[index];return n?.kind==='scene'&&isEnding(n.sceneId);};
    let next=route+1;
    if(this.project.id==='chronicles-new-year-2027'){
      this.route=next; // the question left behind counts only if it was answered
      // Play the one score reading selected by the current result.
      while(next<sequence.length){
        const node=sequence[next];
        if(!isRouteSkipped(this.project,node,this.newYearScore,this.questionTotal))break;
        next++;
      }
      if(ending(route)){while(ending(next))next++;}
      // The endings stand after the last question; only the earned one is shown.
      else if(ending(next)){
        const earned=this.previewEnding??projectEnding(this.project,this.newYearScore,this.questionTotal);
        const index=sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===earned);
        if(index>=0)next=index;
      }
    }
    this.enterRoute(next,true);
  }
  private playQueue(ids:string[],done:()=>void,prelude=false):void{this.branchIds=[...ids];this.queue=[...ids];this.queueDone=done;this.nextSegment(prelude);}
  private nextSegment(prelude=false):void{
    const id=this.queue.shift();if(!id){this.endQueue();return;}
    // Intro playback may never enter a reaction branch without an answer.
    if(this.phase==='game_intro'&&this.stop&&!this.stop.game.introIds.includes(id)){
      this.queue=[];this.queueDone=undefined;this.waitForAnswer();return;
    }
    const scene=this.project.scenes.find(s=>s.utteranceIds.includes(id));
    if(!scene){this.nextSegment();return;}
    const previousScene=this.sceneId,previousTime=this.time;
    this.sceneId=scene.id;this.segmentId=id;this.event=id;
    if(this.phase==='reaction')this.audio.resetSfx();
    const r=utteranceRanges(this.project,this.sceneId).find(r=>r.id===id)!;
    const sequential=['scene','handoff','game_intro'].includes(this.phase)&&previousScene===scene.id&&previousTime<=r.start;
    const videoBreak=this.project.clips.find(c=>c.sceneId===this.sceneId&&c.kind==='frame'&&c.id.startsWith('oscar.videobreak.')&&c.start.type==='utterance'&&c.start.utteranceId===id);
    const breakRange=videoBreak?clipRange(this.project,videoBreak):undefined;
    this.time=prelude?0:sequential?previousTime:(breakRange?Math.min(r.start,breakRange.start):r.start);
    this.segmentEnd=breakRange?Math.max(r.end,breakRange.end):r.end;
    const u=this.project.utterances.find(u=>u.id===id)!;
    if(this.needsReader(u)){this.showMissing(id,()=>this.endSegment());this.render();return;}
    this.missing.hidden=true;this.render();
  }
  private endSegment():void{if(this.phase==='reaction'&&this.stop?.game.revealAll&&this.stop.game.reactions.first_choice?.includes(this.segmentId??''))this.choices.querySelectorAll('button').forEach(b=>b.classList.add('removed'));this.missing.hidden=true;this.manualDone=undefined;this.segmentEnd=undefined;this.segmentId=undefined;this.nextSegment();}
  private endQueue():void{this.segmentEnd=undefined;this.segmentId=undefined;const fn=this.queueDone;this.queueDone=undefined;fn?.();}
  private showMissing(id:string|undefined,done:()=>void):void{const u=this.project.utterances.find(u=>u.id===id);this.missingText.textContent='Запись этой реплики пока недоступна. Проверка текста:\n\n'+(u?.text??'');this.manualDone=done;this.missing.hidden=false;}
  private manualScene():void{const scene=this.project.scenes.find(s=>s.id===this.sceneId)!;const id=scene.utteranceIds[this.manualIndex];if(!id){this.advanceScene(this.route);return;}this.segmentId=id;this.time=utteranceRanges(this.project,this.sceneId).find(r=>r.id===id)?.start??0;this.showMissing(id,()=>{this.manualIndex++;this.manualScene()});}
  private advanceManual():void{if(this.playing||this.panel.isVisible){const fn=this.manualDone;this.manualDone=undefined;fn?.();this.render(true)}}
  private toggle():void{
    const insert=this.memoriesBridge?.();
    if(insert?.toggle&&!this.insert){insert.toggle();return;}
    if(this.playing)this.pause();else this.play();
  }
  private seekScene(sceneId:string,time:number,event?:string):void{this.cancel();this.sceneId=sceneId;this.time=Math.max(0,Math.min(sceneDuration(this.project,sceneId),time));this.event=event;this.phase='scene';this.preview=true;this.playing=false;this.stop=undefined;this.render(true);}
  private leaveDirector():void{
    this.message('');
    if(!this.preview){this.render();return;}
    const scene=this.project.scenes.find(s=>s.id===this.sceneId),time=this.time;
    const stop=this.project.stops.find(s=>s.gameSceneId===this.sceneId||s.handoffSceneId===this.sceneId);
    if(stop){this.startStop(stop,scene?.kind==='game');this.pause();return;}
    const route=this.project.sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===this.sceneId);
    if(route>=0){this.seekRecorded(route,time);return;}
    if(this.project.extras?.some(n=>n.kind==='scene'&&n.sceneId===this.sceneId)){this.preview=false;this.extra=true;this.route=this.project.sequence.length;this.render();return;}
    this.enterRoute(0);this.pause();
  }
  private seekGlobal(ratio:number):void{
    if(this.extra){this.time=ratio*sceneDuration(this.project,this.sceneId);this.render(true);return;}
    const at=Math.max(0,Math.min(1,ratio))*this.totalDuration();
    const index=this.project.sequence.findIndex((_node,i)=>this.routeDurations[i]>0&&at<(this.routeRecordedStarts[i]??0)+this.routeDurations[i]);
    const route=index<0?this.routeDurations.reduce((last,d,i)=>d>0?i:last,0):index,target=this.project.sequence[route];if(!target)return;
    for(let j=0;j<route;j++){const p=this.project.sequence[j];if(p.kind==='stop'&&!this.stopState.has(p.stopId))this.stopState.set(p.stopId,'Пропущено');}
    const local=at-(this.routeRecordedStarts[route]??0);
    if(target.kind==='scene'){
      const clip=this.project.scenes.find(s=>s.id===target.sceneId)?.htmlClip,spoken=sceneDuration(this.project,target.sceneId);
      if(clip&&local>=spoken){
        if(this.insert?.sceneId===target.sceneId){this.seekInsert(local-spoken);return;}
        this.seekRecorded(route,spoken);this.openInsert(route,local-spoken);this.render();return;
      }
      this.seekRecorded(route,local);return;
    }
    const stop=this.project.stops.find(s=>s.id===target.stopId);if(!stop)return;
    const playing=this.playing,handoff=stopTimelineDuration(this.project,stop).handoff,directGame=local>=handoff;
    this.startStop(stop,directGame);this.seekAudio(directGame?local-handoff:local);if(!playing)this.pause();
  }
  private seekRecorded(route:number,time:number):void{
    const target=this.project.sequence[route];if(!target||target.kind!=='scene')return;
    const playing=this.playing;this.cancel();this.preview=false;this.extra=false;this.stop=undefined;this.round=undefined;this.route=route;this.sceneId=target.sceneId;this.phase='scene';this.time=time;this.playing=playing;
    const scene=this.project.scenes.find(s=>s.id===this.sceneId)!;const ranges=utteranceRanges(this.project,this.sceneId);
    if(scene.utteranceIds.length&&time<ranges[ranges.length-1].end){let index=ranges.findIndex(r=>r.end>time);if(index<0)index=ranges.findIndex(r=>r.start>=time);if(index<0)index=ranges.length-1;const r=ranges[index];this.segmentId=r.id;this.segmentEnd=r.end;this.event=r.id;this.queue=scene.utteranceIds.slice(index+1);this.queueDone=()=>this.finishRecordedScene(route);const u=this.project.utterances.find(u=>u.id===r.id)!;if(this.needsReader(u))this.showMissing(u.id,()=>this.endSegment());}
    this.render(true);
  }
  /** «Вперёд»: the next subtitle, through the whole film. No state of the film leaves the button without an action. */
  nextPhrase():void{
    if(this.memoriesModal){
      const insert=this.insert,playing=this.playing;
      if(!insert||insert.live){if(insert)this.playing=true;this.memoriesBridge?.()?.next();return;}
      // A recorded clip has no subtitles to step through: the button leads to its next part.
      if(insert.part<insert.parts.length-1)this.seekInsert(insert.parts.slice(0,insert.part+1).reduce((sum,part)=>sum+part,0));
      else{insert.finish();this.toFirstPhrase();if(!playing)this.pause();}
      return;
    }
    if(this.phase==='end')return;
    if(this.phase==='idle'){this.overlayButton.click();return;}
    if(this.phase==='host'){this.overlayButton.click();this.toFirstPhrase();return;}
    // The cards of the game page follow the answer; each press turns one.
    if(this.phase==='game_done'){this.tellHost('ny-next-card',{});return;}
    const playing=this.playing;
    if(this.phase==='game_wait'&&!this.preview)this.skipQuestion();
    else{if(!this.hold)this.phrase(1);this.passHolds();}
    if(!playing)this.pause();
  }
  /** «Назад»: the previous subtitle. A question on the way is asked anew, without its old votes and point. */
  previousPhrase():void{
    if(this.memoriesModal){
      const bridge=this.memoriesBridge?.(),insert=this.insert;
      if(insert&&(insert.live?bridge?.state().atStart:insert.part===0)){this.seekRecorded(this.route,0);this.toLastPhrase();return;}
      if(insert&&!insert.live){this.seekInsert(insert.parts.slice(0,insert.part-1).reduce((sum,part)=>sum+part,0));return;}
      if(insert)this.playing=true;
      bridge?.prev();return;
    }
    if(this.phase==='idle')return;
    const playing=this.playing;
    this.phrase(-1);
    if(!playing)this.pause();
  }
  /** The pauses between the lines about the groups have no subtitle to read. */
  private passHolds():void{while(this.hold){const {done}=this.hold;this.hold=undefined;done();}}
  /** The vote is closed without an answer: no point and no verdict. The right answer stays secret, so the question can still be asked anew. */
  private skipQuestion():void{
    if(!this.stop||!this.round)return;
    this.round.finished=true;this.tieLeaders=[];
    this.audio.setVoteCountdown(false);this.audio.clearBed();
    this.forgetAnswer(this.stop);this.planComments(0);
    this.advanceScene(this.route);this.toFirstPhrase();
  }
  /** The question loses its point here, and its votes, groups and team points on the game page. */
  private forgetAnswer(stop:Stop):void{
    this.solved.delete(stop.id);this.played.delete(stop.id);this.refreshTimeline();
    this.tellHost('ny-forget-question',{gameId:stop.id,question:stop.game.question});
  }
  /** The subtitles of the current scene or answer branch, in playing order. */
  private phraseStarts():{id:string;time:number}[]{
    const ranges=utteranceRanges(this.project,this.sceneId),branch=this.stop&&!this.preview;
    const order=branch?this.branchIds.flatMap(id=>ranges.filter(r=>r.id===id)):[...ranges].sort((a,b)=>a.start-b.start);
    const layout=this.getCaptionLayout();
    const starts=order.flatMap(r=>{
      const u=this.project.utterances.find(u=>u.id===r.id)!;
      const sourceIn=this.project.clips.find(c=>c.kind==='voice'&&c.utteranceId===r.id&&c.enabled!==false)?.sourceIn??0;
      return [...new Set(captionPhrases(u,layout).map(p=>Math.max(r.start,r.start+p.start-sourceIn)))].filter(t=>t<r.end).map(time=>({id:r.id,time}));
    });
    return starts.length||branch?starts:subtitlePhraseStarts(this.project,this.sceneId);
  }
  private phrase(direction:number):void{
    const back=direction<0,stop=this.preview?undefined:this.stop;
    if(back){
      if(this.phase==='end'){this.previousRoute();return;}
      if(this.phase==='host'){this.toLastPhrase();return;}
      if(stop&&this.phase==='game_wait'){this.forgetAnswer(stop);this.startStop(stop,true);this.toLastPhrase();return;}
      if(stop&&(this.phase==='game_done'||this.hold)){this.askAgain(stop);return;}
    }
    const starts=this.phraseStarts();
    let at=-1;
    starts.forEach((p,i)=>{if(p.time<=this.time+.05&&(this.phase!=='reaction'||p.id===this.segmentId))at=i;});
    const target=starts[at+direction];
    if(target){this.seekAudio(target.time);return;}
    if(this.preview){this.changeAct(direction);return;}
    if(back){
      if(!stop){this.previousRoute();return;}
      if(this.phase==='reaction'){this.askAgain(stop);return;}
      if(this.phase==='game_intro'&&this.project.scenes.find(s=>s.id===stop.handoffSceneId)?.utteranceIds.length){this.startStop(stop,false);this.toLastPhrase();return;}
      this.previousRoute();return;
    }
    if(this.phase==='scene')this.advanceScene(this.route);
    else if(this.segmentEnd!==undefined){this.time=this.segmentEnd;this.endSegment();}
    this.toFirstPhrase();
  }
  /** The vote of this question opens at once, with a new ballot. */
  private askAgain(stop:Stop):void{this.forgetAnswer(stop);this.startStop(stop,true,false,true);}
  private previousRoute():void{
    let route=this.route-1;
    while(route>=0&&this.routeDurations[route]===0)route--;
    const node=this.project.sequence[route];
    if(!node){this.seekAudio(0);return;}
    if(node.kind==='scene'){this.seekRecorded(route,0);this.toLastPhrase();return;}
    const stop=this.project.stops.find(s=>s.id===node.stopId);
    if(stop)this.askAgain(stop);
  }
  /** Past the jingle and the silence before the first words, and past an introduction without words. */
  private toFirstPhrase():void{
    if(this.phase==='handoff'&&this.segmentId===undefined)this.waitForHost();
    if(!['scene','handoff','game_intro','reaction'].includes(this.phase)||this.hold)return;
    const first=this.phase==='reaction'?undefined:this.phraseStarts()[0];
    if(first&&first.time>=this.time)this.seekAudio(first.time);else this.render(true);
  }
  private toLastPhrase():void{
    if(this.phase==='host'){
      // The live pause stands after a scene of the lord; a pause without one gives way to the scene before it.
      if(!this.project.scenes.find(s=>s.id===this.sceneId)?.utteranceIds.length){this.previousRoute();return;}
      if(this.stop)this.startStop(this.stop,false);else this.seekRecorded(this.route,0);
    }
    const last=this.phraseStarts().slice(-1)[0];
    if(last)this.seekAudio(last.time);
  }
  /** Seeking rebuilds only the active path; unchosen game reactions are never auditioned. */
  seekAudio(targetSeconds:number):void{
    if(this.hold||!Number.isFinite(targetSeconds)||['host','game_wait','game_done','end'].includes(this.phase))return;
    if(this.phase==='idle')this.enterRoute(0);
    const duration=sceneDuration(this.project,this.sceneId),at=Math.max(0,Math.min(duration,targetSeconds));
    if(this.phase==='scene'&&!this.preview&&!this.extra){this.seekRecorded(this.route,at);return;}
    if(this.stop&&!this.preview){
      const ranges=utteranceRanges(this.project,this.sceneId).filter(r=>this.branchIds.includes(r.id));if(!ranges.length)return;
      const time=Math.max(this.phase==='game_intro'||this.phase==='handoff'?0:ranges[0].start,Math.min(ranges[ranges.length-1].end,at));
      const r=ranges.find(r=>r.end>time);
      if(!r){this.time=time;this.endQueue();this.render(true);return;}
      this.audio.stop();if(this.project.id!=='chronicles-new-year-2027'&&(this.phase==='handoff'||this.phase==='game_intro'))this.audio.holdAmbience(this.project,this.stop.roomSceneId);if(this.phase==='reaction')this.commented=Math.max(0,this.commented+time-this.time);this.time=time;this.segmentId=r.id;this.segmentEnd=r.end;this.event=r.id;this.queue=this.branchIds.slice(this.branchIds.indexOf(r.id)+1);this.missing.hidden=true;
    }else{this.time=at;this.audio.stop();}
    this.last=performance.now();this.audio.resetSfx();this.render(true);
  }
  private changeAct(direction:number):void{const playing=this.playing;let next=this.route+direction;
    while(this.project.id==='chronicles-new-year-2027' && this.routeDurations[next]===0)next+=direction;
    this.enterRoute(Math.max(0,Math.min(this.project.sequence.length,next)));if(this.phase!=='end')this.playing=playing;this.last=performance.now();this.render(true);}

  private showCenterRipple():void{this.centerRipple.textContent=this.playing?'▶':'⏸';this.animateFeedback(this.centerRipple,.7,1.35,400);}
  private showSideRipple(text:string,forward=true):void{this.sideRipple.textContent=text;this.sideRipple.style.left=forward?'78%':'22%';this.animateFeedback(this.sideRipple,.8,1.25,450);}
  private animateFeedback(element:HTMLElement,from:number,to:number,ms:number):void{if(this.phase==='host'||this.phase==='game_done')return;for(const a of element.getAnimations())a.cancel();this.feedbackAnimations=this.feedbackAnimations.filter(a=>a.playState==='running');this.feedbackAnimations.push(element.animate([{opacity:.95,transform:`translate(-50%,-50%) scale(${from})`},{opacity:0,transform:`translate(-50%,-50%) scale(${to})`}],{duration:ms,easing:'cubic-bezier(.25,.46,.45,.94)'}));}
  setIntroTrackVariant(variant:'desolate_cry'|'titan_forge'):void{
    const scene=this.project.scenes.find(s=>s.opening);if(!scene?.opening)return;
    this.panel.changeProject('Музыка исходной заставки',p=>{const target=p.scenes.find(s=>s.id===scene.id)!;const profile=AudioTrackAnalyzer.getProfile(variant);target.opening={...target.opening!,...profile};target.duration=profile.introEndTime;const id=this.ensureAudioAsset(p,variant),clip=p.clips.find(c=>c.id==='opening.music');if(clip){clip.assetId=id;clip.duration=profile.introEndTime;}const carry=p.clips.find(c=>c.id==='legacyMusic.prologue.carry');if(carry){carry.assetId=id;carry.sourceIn=profile.introEndTime;carry.gain=.28*(variant==='desolate_cry'?1.05:1);}});
    this.audio.stop();this.render(true);
  }
  toggleIntroTrack():void{const current=this.project.scenes.find(s=>s.opening)?.opening?.trackKey;this.setIntroTrackVariant(current==='desolate_cry'?'titan_forge':'desolate_cry');}
  private rememberBaseline():void{this.baselineMusic=JSON.parse(JSON.stringify(this.project.clips.filter(c=>c.kind==='audio')));this.baselineOpenings=new Map(this.project.scenes.filter(s=>s.opening).map(s=>[s.id,JSON.parse(JSON.stringify(s.opening))]));}
  private ensureAudioAsset(p:Project,key:string):string{const asset=p.assets.find(a=>a.kind==='audio'&&a.key===key);if(asset)return asset.id;const id='audio:'+key;p.assets.push({id,kind:'audio',key,label:key});return id;}
  addDirectorMusicCue(category:'dread'|'peace'|'stop'):void{
    if(!this.sceneId)return;
    const trackId=category==='peace'?'A4':'A3',at=Math.round(this.time*10)/10;if(this.project.tracks.find(t=>t.id===trackId)?.locked){this.message('Дорожка заблокирована');return;}
    const options=category==='peace'?filmSounds.PEACE_OPTIONS:filmSounds.DREAD_OPTIONS;
    const option=options.find(o=>o.key===(category==='peace'?this.selectedPeace:this.selectedDread))??options[0];
    const id=`cue-${crypto.randomUUID().slice(0,8)}`;
    this.panel.changeProject(category==='stop'?'Стоп музыки в точке курсора':'Музыкальный cue в точке курсора',p=>{
      const duration=sceneDuration(p,this.sceneId);
      const clip:Clip={id,sceneId:this.sceneId,trackId,kind:'audio',start:{type:'scene',offset:at},event:this.project.scenes.find(s=>s.id===this.sceneId)?.kind==='game'?this.event:undefined};
      if(category==='stop'){clip.label='Стоп / Fade Out';clip.audioCommand={action:'silence',channel:'ALL_MUSIC'};clip.end={type:'scene',offset:Math.max(at+.01,duration)};clip.fadeIn=2.5;}
      else{clip.assetId=this.ensureAudioAsset(p,option.key);clip.label=option.name;clip.duration=option.dur;clip.gain=1;clip.fadeOut=.5;clip.duckBaseTo=.14;}
      p.clips=p.clips.filter(c=>!(c.id.startsWith('cue-')&&c.sceneId===this.sceneId&&c.kind==='audio'&&Math.abs((resolveTime(p,c.sceneId,c.start)??Infinity)-at)<.4&&!p.tracks.find(t=>t.id===c.trackId)?.locked));p.clips.push(clip);
    });this.panel.selectClip(id);
  }
  deleteDirectorMusicCue(id:string):void{this.panel.changeProject('Удалить музыкальный cue',p=>{p.clips=p.clips.filter(c=>c.id!==id||p.tracks.find(t=>t.id===c.trackId)?.locked);});}
  nudgeDirectorMusicCue(id:string,deltaSec:number):void{
    const clip=this.project.clips.find(c=>c.id===id);if(!clip)return;const r=clipRange(this.project,clip);if(!r)return;const delta=Math.max(-r.start,Math.min(sceneDuration(this.project,clip.sceneId)-r.start,deltaSec));
    this.panel.updateClip(id,{start:{...clip.start,offset:clip.start.offset+delta},end:clip.end?{...clip.end,offset:clip.end.offset+delta}:undefined},'Сдвиг музыкального cue');
  }
  exportDirectorCuesJson():void{const json=JSON.stringify(this.project.clips.filter(c=>c.kind==='audio'),null,2);void navigator.clipboard?.writeText(json).then(()=>this.message('Музыкальные клипы скопированы в JSON')).catch(()=>this.message('Экспортируйте полный проект через «Экспорт .md»'));}
  resetDirectorCuesToDefaults():void{this.panel.changeProject('Восстановить музыку открытого проекта',p=>{const locked=new Set(p.tracks.filter(t=>t.locked).map(t=>t.id));p.clips=[...p.clips.filter(c=>c.kind!=='audio'||locked.has(c.trackId)),...JSON.parse(JSON.stringify(this.baselineMusic.filter(c=>!locked.has(c.trackId))))];for(const scene of p.scenes){const prior=this.baselineOpenings.get(scene.id);if(prior&&scene.opening){const keys=['trackKey','logoDisperseTime','logoFadeOutTime','titleDropTime','titleFadeOutTime','cycleStartTime','cycleFadeOutTime','introEndTime'] as const;Object.assign(scene.opening,Object.fromEntries(keys.map(k=>[k,prior[k]])));scene.duration=scene.opening.introEndTime;}}});}
  getRandomFinTransitionSound():string{const keys=filmSounds.FIN_TRANSITION_KEYS;return keys[Math.floor(Math.random()*keys.length)];}
  getLockedTransitionSound(sceneId=this.sceneId):string{const scene=this.project.scenes.find(s=>s.id===sceneId);if(scene?.transition?.randomSound)return this.getRandomFinTransitionSound();const c=this.project.clips.find(c=>c.id===`transition.${sceneId}`);return this.project.assets.find(a=>a.id===c?.assetId)?.key??'trailer_tension_riser_to_brutal_cut';}
  setLockedTransitionSound(key:string,sceneId?:string):void{
    if(!filmSounds.TRANSITION_SOUNDS_METADATA.some(o=>o.key===key))return;
    this.panel.changeProject('Звук оптического перехода',p=>{for(const scene of p.scenes.filter(s=>(!sceneId||s.id===sceneId)&&s.transition)){scene.transition!.randomSound=key==='random';const actual=key==='random'?filmSounds.FIN_TRANSITION_KEYS[0]:key;for(const variant of key==='random'?filmSounds.FIN_TRANSITION_KEYS:[actual])this.ensureAudioAsset(p,variant);let clip=p.clips.find(c=>c.id===`transition.${scene.id}`);if(!clip){clip={id:`transition.${scene.id}`,sceneId:scene.id,trackId:'A6',kind:'sfx',start:{type:'scene',offset:0},duration:8};p.clips.push(clip);}clip.assetId=this.ensureAudioAsset(p,actual);clip.gain=filmSounds.TRANSITION_SOUNDS_METADATA.find(o=>o.key===actual)?.gain??.7;clip.label='Звук оптического перехода';}});
  }
  testStarWarsTransition(soundKey?:string):void{const key=soundKey==='random'?this.getRandomFinTransitionSound():soundKey??this.getLockedTransitionSound();const url=getAudioUrl(key);if(!url)return;this.transitionPreview?.pause();const audio=new Audio(url);audio.muted=this.audio.muted;audio.volume=Math.max(0,Math.min(1,this.audio.effectsVolume*(filmSounds.TRANSITION_SOUNDS_METADATA.find(o=>o.key===key)?.gain??.7)));this.transitionPreview=audio;void audio.play().catch(()=>{});}
  private totalDuration():number{if(this.extra)return sceneDuration(this.project,this.sceneId);return this.recordedDuration;}
  private globalTime():number{if(this.extra)return this.time;return this.insertTime()+(this.routeRecordedStarts[this.route]??(this.route>=this.project.sequence.length?this.recordedDuration:0))+(this.stop&&!this.preview?stopTimelineTime(this.project,this.stop,this.phase,this.time,this.commented):(this.phase==='scene'||this.phase==='host')&&!this.preview?this.time:0);}
  private playExtra():void{const entry=this.project.extras?.find(n=>n.kind==='scene');if(!entry||entry.kind!=='scene')return;this.cancel();this.extra=true;this.preview=false;this.stop=undefined;this.round=undefined;this.route=this.project.sequence.length;this.phase='scene';this.sceneId=entry.sceneId;this.time=0;this.playing=true;this.render();}
  private playingOrder():Stop[]{const played=questionStops(this.project);return [...played,...this.project.stops.filter(s=>!played.includes(s))];}
  private buildMarkers():void{
    this.markers.clear();this.stopBar.replaceChildren();
    for(const stop of this.playingOrder()){const group=node('div','chronicles-stop'),n=stop.id.replace('STOP-','');const host=button((stop.memories?.length?'★ ':'□ ')+'Слово Толе '+n,()=>this.startStop(stop,false)),game=button('◇ Интерактив '+n,()=>this.startStop(stop,true),'game-marker');host.title=stop.memories?.length?'Передача слова, живой блок и воспоминания (пропускаются, если не открывать)':'Передача слова и живой блок';game.title=stop.topic??'Запустить игровое вступление';game.dataset.gameId=stop.id;game.toggleAttribute('data-groups',Boolean(stop.game.groups));group.append(host,game);this.stopBar.append(group);this.markers.set(stop.id,{host,game});}
    this.refreshTimeline();
  }
  private refreshTimeline():void{
    const state=JSON.stringify({solved:[...this.solved],played:[...this.played],extra:this.extraScore,last:this.lastAnswered});
    if(this.project.id==='chronicles-new-year-2027'&&(document.documentElement.dataset.scoreState!==state||document.documentElement.dataset.teamTotal!==String(this.questionTotal))){
      document.documentElement.dataset.scoreState=state;
      document.documentElement.dataset.teamScore=String(this.newYearScore);
      document.documentElement.dataset.teamTotal=String(this.questionTotal);
      document.dispatchEvent(new Event('chronicles-score'));
    }
    const timeline=viewerTimeline(this.project,this.newYearScore,this.previewEnding,stop=>this.comments.get(stop.id)??plannedComments(this.project,stop,this.hosted),this.questionTotal);this.transportChapters=timeline.chapters;this.routeRecordedStarts=timeline.routeStarts;this.routeDurations=timeline.routeDurations;this.recordedDuration=timeline.total;
    this.transportStopPositions=this.project.sequence.flatMap((route,i)=>route.kind==='stop'?[{id:route.stopId,label:route.stopId.replace('STOP-',''),time:timeline.routeStarts[i]}]:[]);
    this.transportStickers=navigationRanges(this.project).flatMap(cue=>{const route=this.project.sequence.findIndex(n=>n.kind==='scene'&&n.sceneId===cue.sceneId);return route<0||!this.routeDurations[route]?[]:[{id:cue.id,sceneId:cue.sceneId,sceneTime:cue.time,title:cue.title,sticker:cue.sticker,start:(this.routeRecordedStarts[route]??0)+cue.time,duration:Math.max(0,cue.end-cue.time)}];});
  }
  private syncLoadingCover(show:boolean):void{
    const visible=show&&this.oscar&&this.phase!=='idle'&&this.overlay.hidden;
    this.loadingCover.hidden=!visible;
    this.loadingCover.classList.toggle('is-blank',visible);
    let video=this.loadingCover.querySelector<HTMLVideoElement>('.intro-sleigh-video');
    if(visible){
      if(!video){
        const art=(name:string)=>new URL('../../interactive_game/shared/theme-newyear/'+name,location.href).href;
        video=document.createElement('video');
        video.className='intro-sleigh-video';
        video.src=art('intro-sleigh-loop.mp4?v=ny176');
        video.poster=art('intro-sleigh-poster.jpg?v=ny83');
        video.autoplay=true;video.loop=true;video.muted=true;video.playsInline=true;video.preload='auto';
        this.loadingCover.prepend(video);
      }
      if(video.paused)void video.play().catch(()=>{});
    }else if(video&&!video.paused){
      video.pause();
    }
  }
  private mediaHeld=false;
  private readonly imageRetries=new WeakMap<HTMLImageElement,number>();
  private layersPending():boolean{
    let waiting=false;
    for(const layer of this.layers.values()){
      const image=layer instanceof HTMLImageElement?layer:layer.querySelector('img');
      if(!image||!image.getAttribute('src')||image.hidden)continue;
      if(!image.complete){waiting=true;continue;}
      if(image.naturalWidth)continue;
      waiting=true;
      const now=performance.now();
      if(now>=(this.imageRetries.get(image)??0)){
        this.imageRetries.set(image,now+2000);
        image.src=image.src;
      }
    }
    return waiting;
  }
  private render(seek=false):void{
    if(!this.oscar||this.preview){this.renderFrame(seek);return;}
    this.audio.beginFrame();
    this.picture.beginFrame();
    this.renderFrame(seek);
    this.mediaHeld=this.audio.finishFrame(this.picture.waitingForMedia||this.layersPending());
    this.picture.finishFrame(this.mediaHeld);
    this.syncLoadingCover(this.mediaHeld&&this.playing&&this.resumeButton.hidden);
  }
  private renderFrame(seek=false):void{
    // Restoring a question can start several segments synchronously. Pause before audio sync.
    if(this.phase==='end')this.resumeButton.hidden=true;
    if(!this.resumeButton.hidden)this.playing=false;
    if(this.missing.hidden && this.status.textContent==='Не загрузилась запись. Доступен текст реплики.')this.message('');
    if(this.project.id==='chronicles-new-year-2027'&&!this.preview&&!this.extra&&document.documentElement.dataset.teamTotal!==String(this.questionTotal)){this.refreshTimeline();this.followScore();}
    const waitingForContinue=this.phase==='host'||this.phase==='game_done';
    const audiblePlayback=this.playing&&!this.videoWaiting&&this.missing.hidden&&(!this.memoriesModal||this.slidesOpen);
    // Live speech: the introduction hands its loop to the pause, so the music plays until the presenter stops it.
    if(this.project.id==='chronicles-new-year-2027'&&!this.preview&&(this.phase==='handoff'||this.phase==='host'||this.slidesOpen||this.phase==='scene'&&this.sceneId==='NY-TOLYA'))this.audio.holdAmbience(this.project,this.sceneId);
    this.audio.liveSpeech=this.slidesOpen;
    if(this.insert){
      const insert=(this.memoriesModal?.querySelector('iframe')?.contentWindow as InsertWindow|null|undefined)?.__insert,on=this.audio.muted?0:1;
      insert?.freeze(!this.playing);
      insert?.mix(on*this.audio.voiceVolume,on*this.audio.musicVolume,on*this.audio.effectsVolume,this.cc);
    }
    this.audio.syncOneShots(audiblePlayback);
    // Keep the speech-level mix until the presenter continues. Master faders remain live.
    this.audio.syncAmbience(audiblePlayback,waitingForContinue?true:undefined);
    const captionBeforeMix=this.captions.textContent,wasJingleBlocking=this.audio.speechBlocked;
    SFX.setMuted(this.audio.muted);SFX.setVolume(this.audio.effectsVolume);if(this.transitionPreview){this.transitionPreview.muted=this.audio.muted;}
    const scene=this.project.scenes.find(s=>s.id===this.sceneId);
    this.title.textContent=(this.phase==='reaction'&&this.stop&&!this.preview?this.stop.label:scene?.title??'Хроники Продакшен-Ковчега')+(this.dirty?' · есть несохранённые правки':'');
    this.playButton.textContent=this.playing?'Ⅱ':'▶';this.playButton.setAttribute('aria-pressed',String(this.playing));this.ccButton.setAttribute('aria-pressed',String(this.cc));
    this.previewPlay.textContent=this.playing?'Ⅱ Пауза':'▶ Воспроизвести';
    if(this.preview)this.syncLoadingCover(false);
    const waiting=this.mediaHeld?'Загрузка…':this.phase==='host'?'Ожидание':this.votingSeconds!==undefined?'Голосование '+clock(this.votingSeconds):undefined;
    if(this.transport){const markers=this.transportStopPositions.map(p=>({...p,state:this.stopState.get(p.id)??'Впереди'}));const hud=this.hud.state(this.phase,this.playing,this.panel.isVisible,this.hudHovered,performance.now());this.transport.element.hidden=hud.hidden;this.shell.style.paddingBottom='0px';this.transport.setRevealed(hud.revealed);this.transport.update({playing:this.playing,time:this.globalTime(),total:this.totalDuration(),cc:this.cc,muted:this.audio.muted,voiceVolume:this.audio.voiceVolume,musicVolume:this.audio.musicVolume,sfxVolume:this.audio.effectsVolume,currentSceneId:this.sceneId,currentStopId:this.stop?.id,chapters:this.transportChapters,stickers:this.transportStickers,markers,statusLabel:waiting});}
    this.layoutStage();
    this.updateGameReveal();
    this.oscarFinale?.render(this.phase==='scene'?this.sceneId:'',this.time,this.playing&&!seek);
    this.captions.style.setProperty('--caption-hud',this.transport&&!this.transport.element.hidden?this.transport.bottomOffset+'px':'0px');
    const inOpening=Boolean(scene?.opening&&(scene.opening.activeUntil===undefined||this.time<scene.opening.activeUntil));
    this.frame.hidden=this.phase==='idle'||inOpening;this.picture.element.hidden=this.frame.hidden;if(inOpening)this.picture.cancel();this.captions.hidden=inOpening;
    // A film with sound right before the opening must not go on under it.
    if(inOpening&&scene&&!this.picture.video.hidden)this.picture.setSource(undefined,scene,this.time,seek,this.preview);
    if(!inOpening)this.opening?.stop();
    if(scene?.kind!=='song'||this.phase==='idle'){this.karaoke?.hide();this.concertLyrics?.hide();}
    this.timeLabel.textContent=`${waiting??clock(this.globalTime())} / ${this.totalDuration()?clock(this.totalDuration()):'—'}`;this.progress.value=String(this.totalDuration()?10000*this.globalTime()/this.totalDuration():0);
    for(const [id,m]of this.markers){const state=this.stopState.get(id);for(const b of [m.host,m.game]){const game=b===m.game,hostPhase=['handoff','host'].includes(this.phase),current=this.stop?.id===id&&(game?!hostPhase:hostPhase),done=state==='Пройдено'||!game&&state==='В игре';b.classList.toggle('current',current);const base=game?'◇ Интерактив ':'□ Слово Толе ';b.textContent=base+id.replace('STOP-','')+(done?' ✓':state==='Пропущено'?' ↷':'');const description=current?(game?'В игре':state??'Передача'):done?'Пройдено':state==='Пропущено'?'Пропущено':'Впереди';b.setAttribute('aria-label',base+id.replace('STOP-','')+'. '+description);}}
    if(this.phase==='host'||this.phase==='game_done'){this.setVerdictHidden(false);this.overlayButton.disabled=false;this.captions.textContent='';this.movePicture(seek);return;}
    if(!scene)return;
    let clips=activeClips(this.project,this.sceneId,this.time,this.event);
    // Each poll and Lord round uses one continuous New Year loop through intro, voting and commentary.
    // Its source template also carries Millionaire's A2/A5 clips. Never mix those in.
    const lordMusic=scene.kind==='game'&&this.stop&&(this.stop.game.groups||this.stop.game.lordFormat)&&this.stop.gameSceneId===scene.id&&!this.preview;
    if(lordMusic){
      this.audio.holdAmbience(this.project,this.stop!.handoffSceneId,'audio:ny.jingle-');
      clips=clips.filter(c=>!(c.kind==='audio'&&(c.trackId==='A2'||c.trackId==='A5'))
        &&!(c.kind==='sfx'&&c.assetId?.includes('/millionaire/')));
    }
    if(scene.kind==='game'&&this.stop&&!this.preview){
      clips=limitGameSpeech(clips,this.phase==='game_wait'?undefined:this.segmentId);
    }
    // COMMON is shared speech; the losing sting belongs to the game just played.
    if(this.stop&&this.segmentId==='COMMON.ЛИМИТ')clips.push(...activeClips(this.project,this.sceneId,this.time,'EXHAUSTED_'+this.stop.game.id).filter(c=>c.kind==='sfx'));
    if(scene.opening&&inOpening){if(this.opening){this.opening.element.hidden=Boolean(this.project.tracks.find(t=>t.id==='V1')?.hidden);this.opening.setConfig(scene.opening);this.opening.render(this.time,this.playing,seek);}this.layers.forEach(layer=>layer.remove());this.layers.clear();this.captions.textContent='';this.audio.sync(this.project,clips,this.time,this.playing,String(this.epoch),seek);if(this.panel.isVisible)this.panel.sync(this.sceneId,this.time);return;}
    if(!this.missing.hidden&&this.segmentId){
      const current=scene.utteranceIds.indexOf(this.segmentId);
      const visuals=this.project.clips.filter(c=>c.sceneId===scene.id&&c.enabled!==false&&c.kind==='frame'&&c.start.utteranceId&&scene.utteranceIds.indexOf(c.start.utteranceId)<=current);
      const latest=visuals[visuals.length-1];clips=latest?[latest]:[];
    }
    if(this.stop&&!this.gameView.hidden&&this.phase!=='game_intro'&&this.phase!=='reaction'){
      const contextClip=this.project.clips.find(c=>c.id==='context.'+this.stop!.game.id);
      if(contextClip&&contextClip.enabled!==false&&!this.project.tracks.find(t=>t.id===contextClip.trackId)?.hidden&&!clips.some(c=>c.id===contextClip.id))clips=[...clips,contextClip];
    }
    const frames=clips.filter(c=>c.kind==='frame');let frame=frames[frames.length-1];
    const starfieldOpening=Boolean(this.opening&&frame?.assetId==='image:trailer-existing-starfield');
    if(this.opening&&!inOpening){this.opening.element.hidden=!starfieldOpening;if(starfieldOpening)this.opening.render(this.time,this.playing,seek);}
    this.picture.element.hidden=starfieldOpening;
    if(!frame&&this.stop&&['game_intro','game_wait','reaction','game_done'].includes(this.phase)&&!this.project.tracks.find(t=>t.id==='V1')?.hidden){
      const introEnd=Math.max(0,...utteranceRanges(this.project,this.stop.gameSceneId).filter(r=>this.stop!.game.introIds.includes(r.id)).map(r=>r.end));
      const allowed=this.project.clips.filter(c=>c.sceneId===this.stop!.gameSceneId&&c.kind==='frame'&&c.enabled!==false&&(!c.event||this.stop!.game.introIds.includes(c.event))&&(resolveTime(this.project,c.sceneId,c.start)??Infinity)<=(this.phase==='game_intro'?Math.min(this.time,introEnd):introEnd));
      frame=allowed[allowed.length-1];
    }
    const frameStart=frame?resolveTime(this.project,frame.sceneId,frame.start):null;
    if(frame){const asset=this.project.assets.find(a=>a.id===frame.assetId);const isVideo=asset?.kind==='video';const url=frame.assetId?(isVideo?assetUrl(this.project,frame.assetId):frameAssetUrl(this.project,frame.assetId)):undefined;this.picture.setSource(isVideo?undefined:url,scene,this.time,seek,this.preview,isVideo?undefined:depthProfile(asset),frame.transition,isVideo?url:undefined,this.playing,Math.max(0,this.time-(frameStart??this.time)),Boolean(this.audio.muted||isVideo&&asset?.path?.endsWith('-silent.mp4')));this.prefetchPictures(frame,scene,isVideo?undefined:url);if(this.draggingPreviewId!==frame.id)this.transform(this.frame,frame);this.frame.dataset.clipId=frame.id;}
    else{this.picture.setSource(undefined,scene,this.time,seek,this.preview);delete this.frame.dataset.clipId;}
    const motionRange=frame?clipRange(this.project,frame):undefined;
    this.movePicture(seek,frame&&motionRange?{time:Math.max(0,this.time-motionRange.start),duration:motionRange.end-motionRange.start,seed:frame.id,portraitAnchorX:scene.kind==='song'?.4:undefined,pace:scene.kind==='song'||this.project.id.includes('trailer')?'song':'narration'}:undefined);
    const cleanPicture=frameStart!==null&&frame?.sceneId===this.sceneId&&this.time-frameStart<(frame?.cleanExposure??0);
    const characterVisible=clips.some(c=>c.kind==='nameplate');
    const keep=new Set<string>();
    for(const c of clips.filter(c=>!cleanPicture&&!(c.screenStyle==='location'&&characterVisible)&&['image','nameplate','screen'].includes(c.kind))){
      keep.add(c.id);let layer=this.layers.get(c.id);
      if(layer&&c.kind==='screen'&&layer.classList.contains('chronicles-location-badge')!==(c.screenStyle==='location')){layer.remove();layer=undefined;}
      if(!layer){layer=c.kind==='image'?node('img','chronicles-layer'):c.kind==='nameplate'?createCharacterBadge(c,c.avatarAssetId?assetUrl(this.project,c.avatarAssetId):undefined):c.screenStyle==='location'?createLocationBadge(c):node('div','chronicles-screen-text');this.layers.set(c.id,layer);this.stage.insertBefore(layer,this.captions);}
      layer.dataset.clipId=c.id;
      layer.classList.toggle('chronicles-title-card',c.kind==='screen'&&c.screenStyle==='title');layer.classList.toggle('chronicles-trailer-card',c.kind==='screen'&&c.screenStyle==='trailer');layer.classList.toggle('chronicles-trailer-line',c.kind==='screen'&&c.screenStyle==='trailer-line');
      if(layer instanceof HTMLImageElement){const url=c.assetId?assetUrl(this.project,c.assetId):undefined;if(url&&layer.getAttribute('src')!==url)layer.src=url;layer.alt='Исходный материал хроник';}
      else if(c.kind==='nameplate'){const range=clipRange(this.project,c),start=range?.start??0;const reveal=Math.max(start,frameStart!==null&&frameStart<=start?frameStart+(frame?.cleanExposure??0):start);updateCharacterBadge(layer,c,Math.max(0,this.time-reveal),this.playing&&!seek,()=>SFX.playTypewriterTick(),c.avatarAssetId?assetUrl(this.project,c.avatarAssetId):undefined,(range?.end??reveal)-reveal);}
      else if(c.screenStyle==='location'){const start=resolveTime(this.project,c.sceneId,c.start)??0;const reveal=Math.max(start,frameStart!==null?frameStart+(frame?.cleanExposure??0):start);updateLocationBadge(layer,c,Math.max(0,this.time-reveal),this.playing&&!seek,()=>SFX.playTypewriterTick());}
      else layer.textContent=c.title?c.title+'\n'+(c.text??''):c.text??'';
      layer.style.zIndex=String(this.project.tracks.find(t=>t.id===c.trackId)?.order??1);if(this.draggingPreviewId!==c.id)this.transform(layer,c);layer.classList.toggle('chronicles-game-context',c.id.startsWith('context.'));
      if(c.id.startsWith('context.')&&!this.gameView.hidden){if(layer.parentElement!==this.gameMedia)this.gameMedia.prepend(layer);layer.style.opacity=String(c.transform?.opacity??1);}
      else if(layer.parentElement!==this.stage)this.stage.insertBefore(layer,this.captions);
    }
    for(const [id,layer]of this.layers)if(!keep.has(id)){layer.remove();this.layers.delete(id)}
    const sub=clips.find(c=>c.kind==='subtitle');const u=this.project.utterances.find(u=>u.id===sub?.utteranceId);
    const voice=u?utteranceRanges(this.project,this.sceneId).find(r=>r.id===u.id):undefined;
    const sourceIn=u?this.project.clips.find(c=>c.sceneId===this.sceneId&&c.kind==='voice'&&c.utteranceId===u.id&&c.enabled!==false)?.sourceIn??0:0;
    const hideCC=this.project.tracks.find(t=>t.id==='T1')?.hidden;
    const isKaraoke=scene.kind==='song';
    const isVerse=this.project.subtitleStyle==='verse';
    this.stage.classList.toggle('chronicles-verse-mode',isVerse);
    if(this.concertLyrics)this.concertLyrics.render(this.project,this.sceneId,this.time,isKaraoke&&this.cc&&!hideCC&&this.missing.hidden);
    else this.karaoke?.render(this.project,this.sceneId,this.time,this.playing,isKaraoke&&this.cc&&!hideCC&&this.missing.hidden,this.transport&&!this.transport.element.hidden?this.transport.bottomOffset:0,seek);
    if(sub?.transform){this.captions.style.right='auto';this.captions.style.bottom='auto';this.transform(this.captions,sub);}else for(const prop of ['right','bottom','left','top','width','height','transform','opacity','clip-path'])this.captions.style.removeProperty(prop);
    this.captions.style.color=sub?.color??'';
    const layout=this.getCaptionLayout();
    const caption=!isKaraoke&&!this.hold&&this.cc&&!hideCC&&this.missing.hidden?(wasJingleBlocking?captionBeforeMix:u&&voice?spokenCaption(u,this.time-voice.start+sourceIn,isVerse?undefined:layout):this.clipCaption(sub,layout)):'';if(this.captions.textContent!==caption)this.captions.textContent=caption;
    if(!isVerse)this.fitCaptionBox();this.layoutPictures(clips);
    const inVideoBreak=Boolean(frame?.id.startsWith('oscar.videobreak.'));
    const inReactionVisual=inVideoBreak||Boolean(frame?.id.startsWith('oscar.reaction.frame.'));
    this.gameView.style.opacity=inVideoBreak?'0':'';this.gameView.style.pointerEvents=inVideoBreak?'none':'';
    this.setVerdictHidden(inReactionVisual);
    this.captions.style.zIndex='15';this.gameView.style.zIndex='12';this.overlay.style.zIndex='20';this.missing.style.zIndex='25';
    const audible=clips.filter(c=>!(inVideoBreak&&c.kind==='audio'&&(c.trackId==='A2'||c.trackId==='A5'))).filter(c=>!(this.project.id==='chronicles-new-year-2027'&&scene.kind==='game'&&c.kind==='audio'&&c.trackId==='A2'&&(this.phase==='game_wait'||this.phase==='reaction'&&!this.round?.finished))).filter(c=>!(c.kind==='voice'&&(this.hold||this.project.utterances.some(u=>u.id===c.utteranceId&&u.textHash&&u.audioTextHash&&u.textHash!==u.audioTextHash)))).map(c=>{if(c.id===`transition.${scene.id}`&&scene.transition?.randomSound){this.transitionSound??=this.getRandomFinTransitionSound();return {...c,assetId:this.project.assets.find(a=>a.key===this.transitionSound)?.id??c.assetId};}return c;});
    if(inVideoBreak)this.audio.setGameBed(undefined,0,false,undefined,this.project);
    else if(!lordMusic&&this.stop&&this.round&&!this.round.finished&&['game_wait','reaction'].includes(this.phase)){
      const bed=this.project.clips.find(c=>c.sceneId===this.stop!.gameSceneId&&c.trackId==='A5'&&c.assetId&&c.enabled!==false&&c.event==='WAIT_'+this.stop!.game.id);
      this.audio.setGameBed(bed?.assetId??this.stop.game.thinkingAssetId,bed?.gain??.2,bed?bed.loop===false:this.stop.game.kind==='free',bed,this.project);
    }
    this.audio.sync(this.project,audible,this.time,this.playing&&this.missing.hidden&&!inVideoBreak,String(this.epoch),seek);
    if(!this.videoWaiting)this.preloadSounds(scene.id,audible.find(c=>c.kind==='voice')?.id);
    if(!wasJingleBlocking&&this.audio.speechBlocked&&this.captions.textContent!==captionBeforeMix){this.captions.textContent=captionBeforeMix;this.captionMeasureKey='';this.fitCaptionBox();}
    if(this.panel.isVisible)this.panel.sync(this.sceneId,this.time);
  }
  /** Asked on every frame, answered once per line: the plan changes only when another line starts. */
  private preloadSounds(sceneId:string,voiceId:string|undefined):void{
    const key=sceneId+'|'+voiceId;if(key===this.soundPreloadKey)return;this.soundPreloadKey=key;
    const urlOf=(c:Clip)=>assetUrl(this.project,c.assetId!);
    this.audio.preload(upcomingSounds(this.project,sceneId,this.time,urlOf,c=>clipRange(this.project,c)?.start,this.oscar?2:8).map(c=>urlOf(c)!));
  }
  private get oscar():boolean{return this.project.id==='chronicles-new-year-2027';}
  private get videoWaiting():boolean{return this.oscar&&!this.preview&&this.picture.waitingForMedia;}
  private queueVideo(sceneId:string,after:number,skip?:string):void{
    const urlOf=(c:Clip)=>this.project.assets.find(a=>a.id===c.assetId)?.kind==='video'?assetUrl(this.project,c.assetId!):undefined;
    const [next]=upcomingFrames(this.project,sceneId,after,urlOf,c=>clipRange(this.project,c)?.start,1,skip);
    if(next)this.picture.preloadVideo(urlOf(next)!,after===-Infinity);
  }
  private prefetchPictures(frame:Clip,scene:Project['scenes'][number],currentUrl:string|undefined):void{
    if(this.videoWaiting)return;
    const key=frame.id+'|'+currentUrl;if(key===this.depthPrefetchKey)return;this.depthPrefetchKey=key;
    if(this.oscar)this.queueVideo(scene.id,clipRange(this.project,frame)?.start??this.time,frame.assetId?assetUrl(this.project,frame.assetId):undefined);
    this.picture.prefetch(this.upcomingPictures(scene.id,clipRange(this.project,frame)?.start??this.time,currentUrl));
  }
  private upcomingPictures(sceneId:string,after:number,skip?:string):UpcomingPicture[]{
    const asset=(c:Clip)=>this.project.assets.find(a=>a.id===c.assetId);
    const urlOf=(c:Clip)=>asset(c)?.kind==='video'?undefined:frameAssetUrl(this.project,c.assetId!);
    return upcomingFrames(this.project,sceneId,after,urlOf,c=>clipRange(this.project,c)?.start,this.oscar?2:5,skip).map(c=>({url:urlOf(c)!,profile:depthProfile(asset(c))}));
  }
  /** The film opens on a decoded picture. A broken or endless download still lets the viewer start. */
  private async prepareOpening():Promise<void>{
    const scene=this.project.scenes.find(s=>s.id===sceneOrder(this.project)[0]);if(!scene)return;
    const pictures=this.upcomingPictures(scene.id,-Infinity);if(!pictures.length)return;
    this.picture.prefetch(pictures);
    // An animated opening covers the download by itself.
    if(scene.opening)return;
    await Promise.race([this.picture.prepare(pictures[0]).catch(()=>{}),new Promise(done=>setTimeout(done,FIRST_PICTURE_MS))]);
  }
  private transform(element:HTMLElement,c:Clip):void{
    const t=c.transform??{};element.classList.toggle('chronicles-auto-character',c.layout==='character');element.classList.toggle('chronicles-auto-location',c.layout==='location');element.style.left=(t.x??.5)*100+'%';element.style.top=(t.y??.5)*100+'%';element.style.width=(t.width??(c.kind==='frame'?1:.55))*100+'%';element.style.height=t.height!==undefined?t.height*100+'%':c.kind==='frame'?'100%':'auto';element.style.transform=`translate(-50%,-50%) scale(${t.scale??1}) rotate(${t.rotation??0}deg)`;let opacity=t.opacity??1;const r=clipRange(this.project,c);if(r){if(c.fadeIn)opacity*=Math.min(1,Math.max(0,(this.time-r.start)/c.fadeIn));if(c.fadeOut)opacity*=Math.min(1,Math.max(0,(r.end-this.time)/c.fadeOut));}element.style.opacity=String(opacity);element.style.color=c.color??'';element.style.clipPath=t.crop?`inset(${t.crop.y*100}% ${(1-t.crop.x-t.crop.width)*100}% ${(1-t.crop.y-t.crop.height)*100}% ${t.crop.x*100}%)`:'';
  }
  private getCaptionLayout():CaptionLayout{
    const fastKey=`${this.captionLayout}|${this.captions.style.width}`;
    if(this.captionSizing&&fastKey===this.captionLayoutCacheKey)return this.captionSizing;
    const style=getComputedStyle(this.captions),padding=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight);
    const stageW=this.stageWidth||this.stage.clientWidth;
    const maxWidth=Math.max(1,Math.min(parseFloat(style.maxWidth)||stageW,this.captions.style.width?parseFloat(style.width):Infinity)-padding-4);
    const font=`${style.fontWeight} ${style.fontSize} ${style.fontFamily}`,spacing=parseFloat(style.letterSpacing)||0,key=`${maxWidth}|${font}|${spacing}`;
    this.captionLayoutCacheKey=fastKey;
    if(this.captionSizing&&key===this.captionSizingKey)return this.captionSizing;
    const context=document.createElement('canvas').getContext('2d')!;context.font=font;
    this.captionSizingKey=key;
    return this.captionSizing={maxWidth,measureText:text=>context.measureText(text).width+Array.from(text).length*spacing};
  }
  private clipCaption(clip:Clip|undefined,layout:CaptionLayout):string{
    if(!clip?.text)return '';
    const range=clipRange(this.project,clip);if(!range)return '';
    const duration=range.end-range.start,cached=this.captionFallback;
    if(cached?.clip!==clip||cached.utterance.text!==clip.text||cached.utterance.duration!==duration)this.captionFallback={clip,utterance:{id:clip.id,text:clip.text,duration}};
    return spokenCaption(this.captionFallback!.utterance,this.time-range.start,layout);
  }
  private fitCaptionBox():void{
    const text=this.captions.textContent??'',key=text+'|'+this.captionLayout+'|'+this.captionSizingKey;
    if(key===this.captionMeasureKey)return;this.captionMeasureKey=key;
    this.captions.style.removeProperty('--caption-fit');if(!text)return;
    const range=document.createRange();range.selectNodeContents(this.captions);
    const widest=Math.max(0,...Array.from(range.getClientRects(),rect=>rect.width));
    const style=getComputedStyle(this.captions),padding=parseFloat(style.paddingLeft)+parseFloat(style.paddingRight);
    if(widest)this.captions.style.setProperty('--caption-fit',Math.ceil(widest+padding+2)+'px');
  }
  private layoutPictures(clips:Clip[]):void{
    const bounds=this.stage.getBoundingClientRect(),margin=Math.max(10,Math.min(bounds.width,bounds.height)*.035);
    const caption=!this.stage.classList.contains('chronicles-verse-mode')&&this.captions.textContent?this.captions.getBoundingClientRect():undefined;
    const hud=this.transport&&!this.transport.element.hidden?this.transport.height:0;
    const reserved=caption?Math.max(caption.height,parseFloat(this.stage.style.getPropertyValue('--scene-font'))*2.7)+2*margin:margin;
    const bottom=Math.min(caption?caption.top-bounds.top-margin:Infinity,bounds.height-hud-reserved);
    this.gameView.style.setProperty('--game-bottom',Math.max(margin,bounds.height-bottom)+'px');
    const badges=[...this.layers.values()].filter(layer=>layer.classList.contains('chronicles-name'));
    let badgeTop=bounds.height>bounds.width?24:28;for(const badge of badges.filter(layer=>layer.classList.contains('chronicles-auto-character')||layer.classList.contains('chronicles-auto-location'))){badge.style.setProperty('--badge-top',badgeTop+'px');badgeTop+=badge.getBoundingClientRect().height+8;}
    const top=Math.max(margin,...badges.map(layer=>layer.getBoundingClientRect().bottom-bounds.top+margin));
    for(const clip of clips.filter(c=>c.kind==='image'&&c.layout==='screenshot')){
      const image=this.layers.get(clip.id);if(!(image instanceof HTMLImageElement)||this.draggingPreviewId===clip.id)continue;
      if(image.parentElement===this.gameMedia){for(const key of ['left','top','width','height','transform'])image.style.removeProperty(key);continue;}
      let area={x:margin,y:top,width:Math.max(1,bounds.width-2*margin),height:Math.max(1,bottom-top)};
      if(clip.imageGroup){
        const group=this.project.clips.filter(c=>c.sceneId===clip.sceneId&&c.imageGroup===clip.imageGroup&&c.enabled!==false),index=group.findIndex(c=>c.id===clip.id);
        const columns=bounds.height>bounds.width?1:Math.min(2,group.length),rows=Math.ceil(group.length/columns),gap=margin*.6;
        const width=(area.width-gap*(columns-1))/columns,height=(area.height-gap*(rows-1))/rows;
        area={x:area.x+(index%columns)*(width+gap),y:area.y+Math.floor(index/columns)*(height+gap),width,height};
      }
      // Match the type size of a 1120px Chronicles card at 70% width.
      const scale=this.project.id==='chronicles-new-year-2027'
        ? Math.min(1,Math.max(.7,image.naturalWidth/1600))
        : .7;
      area={x:area.x+area.width*(1-scale)/2,y:area.y+area.height*(1-scale)/2,width:area.width*scale,height:area.height*scale};
      const box=fitPicture(image.naturalWidth||16,image.naturalHeight||9,area);
      image.style.left=box.x+'px';image.style.top=box.y+'px';image.style.width=box.width+'px';image.style.height=box.height+'px';image.style.transform='none';
    }
    // Empty media space still separates the host's face from the answer controls.
    this.gameMedia.hidden=false;
  }
  private dragPreview(e:PointerEvent):void{
    if(!this.panel.isVisible||e.button!==0)return;
    const target=(e.target as HTMLElement).closest<HTMLElement>('[data-clip-id]');const id=target?.dataset.clipId;if(!target||!id)return;
    const clip=this.project.clips.find(c=>c.id===id);if(!clip||this.project.tracks.find(t=>t.id===clip.trackId)?.locked)return;
    e.preventDefault();this.draggingPreviewId=id;this.panel.selectClip(id);const bounds=this.stage.getBoundingClientRect(),x=e.clientX,y=e.clientY,base={...clip.transform};if(clip.layout==='character'||clip.layout==='location'||clip.layout==='screenshot'){const box=target.getBoundingClientRect();Object.assign(base,{x:(box.left-bounds.left+box.width/2)/bounds.width,y:(box.top-bounds.top+box.height/2)/bounds.height,width:box.width/bounds.width,height:box.height/bounds.height});target.classList.remove('chronicles-auto-character','chronicles-auto-location');target.style.width=box.width+'px';target.style.height=box.height+'px';target.style.transform='translate(-50%,-50%)';}let nx=base.x??.5,ny=base.y??.5;
    const move=(event:PointerEvent)=>{nx=Math.max(0,Math.min(1,(base.x??.5)+(event.clientX-x)/bounds.width));ny=Math.max(0,Math.min(1,(base.y??.5)+(event.clientY-y)/bounds.height));target.style.left=nx*100+'%';target.style.top=ny*100+'%';};
    const up=()=>{this.draggingPreviewId='';window.removeEventListener('pointermove',move);window.removeEventListener('pointerup',up);this.panel.updateClip(id,{layout:'manual',transform:{...base,x:nx,y:ny}},'Положение объекта на экране');};
    window.addEventListener('pointermove',move);window.addEventListener('pointerup',up,{once:true});
  }
  /** Moves the film frame. The Oscar's pictures have no depth maps and glide slowly, even while the film waits for people. */
  private movePicture(seek:boolean,motion?:DepthMotion):void{
    const oscar=this.project.id==='chronicles-new-year-2027';
    if(!oscar&&!motion&&(this.phase==='host'||this.phase==='game_done'))return;
    if(oscar)this.picture.stillPlaying=this.playing;
    this.picture.renderDepth(this.panel.isVisible,seek,motion);
    // The presenter's frame covers the film with its own copy of the picture: move both together.
    const copy=this.overlay.querySelector<HTMLElement>('.host-picture');
    if(copy)copy.style.transform=this.picture.stillCss;
  }
  private tick=(now:number):void=>{
    if(this.disposed)return;const dt=Math.max(0,(now-this.last)/1000);this.last=now;
    if(this.phase==='idle')this.picture.observeIdle(dt*1000);
    if(this.playing&&this.oscar&&!this.preview&&(this.mediaHeld||this.audio.buffering||this.picture.waitingForMedia)){
      this.render();this.animation=requestAnimationFrame(this.tick);return;
    }
    if(this.playing&&this.phase==='game_wait')this.voted+=dt;
    if(this.playing&&(this.phase==='game_done'||this.phase==='reaction'&&this.hold))this.passComments(dt);
    if(this.hold){
      if(this.playing&&(this.hold.left-=dt)<=0){const {done}=this.hold;this.hold=undefined;done();}
    }else if(this.playing&&!this.memoriesModal&&this.missing.hidden&&!this.audio.buffering&&!['host','game_wait','game_done','idle','end'].includes(this.phase)){
      const scene=this.project.scenes.find(s=>s.id===this.sceneId);
      const speechTime=this.segmentId?this.audio.voiceTime(this.segmentId):null;
      const musicTime=scene?.clockTrackId&&speechTime===null?activeClips(this.project,this.sceneId,this.time,this.event)
        .filter(c=>c.kind==='audio'&&c.assetId&&c.trackId===scene.clockTrackId)
        .sort((a,b)=>(clipRange(this.project,b)?.start??0)-(clipRange(this.project,a)?.start??0))
        .map(c=>this.audio.clipTime(c.id)).find(t=>t!==null)??null:null;
      const sampleTime=speechTime??musicTime??(!this.segmentId&&scene?.opening?this.audio.clipTime('opening.music'):null);
      // A silent line waits for the opening jingle just as a recorded one does.
      const held=this.audio.speechBlocked&&this.project.utterances.some(u=>u.id===this.segmentId&&!u.audioAssetId);
      const before=this.time;
      this.time=musicTime!==null?Math.max(this.time,musicTime):sampleTime??this.time+(held?0:dt);
      if(this.phase==='reaction')this.passComments(this.time-before);
      if(this.segmentEnd!==undefined&&this.time>=this.segmentEnd)this.endSegment();
      else if(this.segmentEnd===undefined&&(this.phase==='scene'||this.phase==='handoff')&&this.time>=sceneDuration(this.project,this.sceneId)){
        if(this.phase==='handoff')this.waitForHost();
        else if(this.preview){this.playing=false;this.time=sceneDuration(this.project,this.sceneId);}else this.advanceScene(this.route);
      }
    }
    this.render();this.animation=requestAnimationFrame(this.tick);
  };
  private keydown=(e:KeyboardEvent):void=>{
    this.wakeHud();
    const target=e.target as HTMLElement;if(e.defaultPrevented||target.closest('input,textarea,select,[contenteditable=true],dialog'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){if(this.panel.isVisible)return;e.preventDefault();void this.save().catch(err=>this.message(String(err)));return;}
    const command=viewerShortcut(e,this.panel.isVisible,this.phase==='game_wait'&&this.stop?.game.kind==='choice'&&!this.panel.isVisible);if(!command)return;e.preventDefault();
    if(this.memoriesModal&&!['toggle','mute','fullscreen'].includes(command.kind)){
      const insert=this.insert;
      // The remote of a speaker sends arrows and page keys: both turn the slides.
      if(insert?.live&&(command.kind==='seek'||command.kind==='chapter')||!insert&&command.kind==='seek'){if((command.kind==='seek'?command.seconds:command.direction)>0)this.nextPhrase();else this.previousPhrase();}
      else if(insert&&command.kind==='seek'){this.seekInsert(this.insertTime()+command.seconds);this.showSideRipple(`${command.seconds>0?'⏩ +':'⏪ '}${Math.abs(command.seconds)}с`,command.seconds>0);}
      else if(insert&&command.kind==='percent')this.seekInsert(insert.parts.reduce((sum,part)=>sum+part,0)*command.ratio);
      else if(insert&&command.kind==='chapter')this.changeAct(command.direction);
      else if(insert&&command.kind==='captions')this.toggleSubtitles();
      return;
    }
    switch(command.kind){
      case 'toggle':if(!e.repeat)this.togglePlayPause();break;
      case 'seek':this.seekAudio(this.time+command.seconds);this.showSideRipple(`${command.seconds>0?'⏩ +':'⏪ '}${Math.abs(command.seconds)}с`,command.seconds>0);break;
      case 'percent':{const ranges=utteranceRanges(this.project,this.sceneId).filter(r=>this.branchIds.includes(r.id)),branch=this.stop&&!this.preview&&ranges.length;const from=branch&&this.phase==='reaction'?ranges[0].start:0,end=branch?ranges[ranges.length-1].end:sceneDuration(this.project,this.sceneId);this.seekAudio(from+(end-from)*command.ratio);break;}
      case 'chapter':this.changeAct(command.direction);break;
      case 'mute':this.toggleMute();break;
      case 'fullscreen':this.toggleFullscreen();break;
      case 'captions':this.toggleSubtitles();break;
      case 'director':if(!e.repeat)this.toggleDirector();break;
      case 'introTrack':this.toggleIntroTrack();break;
      case 'introTitle':if(this.project.scenes.find(s=>s.id===this.sceneId)?.opening)this.seekAudio(24);break;
      case 'cue':if(!e.repeat)this.addDirectorMusicCue(command.category);break;
      case 'nudge':{const clip=this.project.clips.find(c=>c.id===this.panel.selectedClipId&&c.kind==='audio')??this.project.clips.filter(c=>c.sceneId===this.sceneId&&c.kind==='audio').slice(-1)[0];if(clip)this.nudgeDirectorMusicCue(clip.id,command.seconds);break;}
      case 'answer':this.answer.value=command.option;void this.submit();break;
    }
  };
  /** A covered window stops the film, but not a live speaker: he talks on, so his clock and music go on too. */
  private visibility=():void=>{if(document.hidden){if(this.slidesOpen)return;this.hiddenPaused=this.playing;this.pause();}else if(this.hiddenPaused){this.hiddenPaused=false;this.play();}};
  private beforeUnload=(e:BeforeUnloadEvent):void=>{if(this.dirty){e.preventDefault();e.returnValue='';}};
  private wakeHud=():void=>{this.hud.wake(performance.now());};
  destroy():void{this.disposed=true;cancelAnimationFrame(this.animation);this.stageObserver?.disconnect();this.feedbackAnimations.forEach(a=>a.cancel());this.transitionPreview?.pause();this.picture.destroy();this.audio.stop();this.panel.destroy();this.opening?.destroy();this.karaoke?.destroy();this.transport?.destroy();this.shell.remove();document.removeEventListener('keydown',this.keydown);document.removeEventListener('chronicles-tie-state',this.onTieState);document.removeEventListener('chronicles-player-state',this.onPlayerState);document.removeEventListener('chronicles-adjust-score',this.onAdjustScore);document.removeEventListener('chronicles-restore-score',this.onRestoreScore);document.removeEventListener('chronicles-read-progress',this.onReadProgress);document.removeEventListener('chronicles-restore-progress',this.onRestoreProgress);document.removeEventListener('chronicles-jump-scene',this.onJumpScene);document.removeEventListener('chronicles-solve-game',this.onSolveGame);document.removeEventListener('chronicles-groups',this.onGroups);document.removeEventListener('chronicles-vote-state',this.onVoteState);document.removeEventListener('visibilitychange',this.visibility);window.removeEventListener('beforeunload',this.beforeUnload);window.removeEventListener('resize',this.resizeTransport);window.removeEventListener('pointermove',this.wakeHud);window.removeEventListener('pointerdown',this.wakeHud);}
}
