import type { Scene } from './model';
import type { DepthProfile } from './parallaxAssets';
import { DepthParallax, type UpcomingPicture } from './DepthParallax';
import { DepthPolicy, pageDepthOverride } from './depthPolicy';
import { PicturePreloader } from './picturePreload';
import type { DepthMotion } from './depthGeometry';

/** Original five 2.4 s optical wipes, driven by film time so pause/seek remain exact. */
export class MoviePicture {
  readonly element=document.createElement('div');
  readonly video=document.createElement('video');
  private previous?:HTMLElement;
  private source='';
  private videoSource='';
  private cachedVideos=new Map<string,string>();
  private downloads=new AbortController();
  private pending=new Map<string,Promise<string>>();
  private attaching=false;
  private stalledSince=0;
  private giveUp=false;
  onPlaybackBlocked?:()=>void;
  private retryAt=0;
  private deferredPlay=false;
  private wantsVideo=false;
  beginFrame():void{
    this.deferredPlay=true;
    this.wantsVideo=false;
  }
  finishFrame(hold:boolean):void{
    this.deferredPlay=false;
    if(this.video.hidden)return;
    if(hold||!this.wantsVideo)this.video.pause();
    else this.playVideo();
  }
  get waitingForMedia():boolean{
    if(this.element.hidden)return false;
    const now=performance.now();
    if(!this.video.hidden){
      if(this.attaching)return true;
      if(this.video.error||this.videoPlayBlocked){
        if(now>=this.retryAt){
          this.retryAt=now+2000;
          this.videoPlayBlocked=false;
          this.videoGeneration++;
          this.videoPlayPending=false;
          this.video.src=this.videoSource;
        }
        return true;
      }
      return this.video.seeking||this.video.readyState<3;
    }
    if(!this.source)return false;
    if(!this.image.complete)return true;
    if(this.image.naturalWidth)return false;
    if(now>=this.retryAt){
      this.retryAt=now+2000;
      this.image.src=this.source;
    }
    return true;
  }
  // Share an in-flight download with playback. Never start a second range
  // request while the first copy is still arriving.
  preloadVideo(url:string,opening=false):void{
    if(url.startsWith('blob:')||this.videoSource===url||this.cachedVideos.has(url)||this.pending.has(url))return;
    const signal=AbortSignal.any([this.downloads.signal,AbortSignal.timeout(60000)]);
    const task=fetch(url,{signal,priority:opening?'high':'low'}).then(async response=>{
      if(!response.ok)throw Error(String(response.status));
      const data=await response.blob();
      if(signal.aborted||!data.size)return url;
      const local=URL.createObjectURL(data);
      this.cachedVideos.set(url,local);
      return local;
    }).catch(()=>url).finally(()=>this.pending.delete(url));
    this.pending.set(url,task);
  }
  private attach(url:string):void{
    this.stalledSince=0;this.giveUp=false;
    const task=this.pending.get(url);
    this.attaching=!!task;
    if(!task){this.video.src=this.cachedVideos.get(url)??url;return;}
    this.video.removeAttribute('src');this.video.load();
    const generation=this.videoGeneration;
    void task.then(src=>{
      if(this.downloads.signal.aborted||generation!==this.videoGeneration)return;
      this.attaching=false;this.video.src=src;
    });
  }
  get buffering():boolean{
    if(this.video.hidden||this.element.hidden||this.giveUp||this.videoPlayBlocked||this.video.error)return false;
    if(!this.attaching&&!this.video.seeking&&this.video.readyState>=3){
      this.stalledSince=0;return false;
    }
    const now=performance.now();
    this.stalledSince ||= now;
    // A broken stream must not block the rest of the ceremony.
    if(now-this.stalledSince>65000)this.giveUp=true;
    return !this.giveUp;
  }
  /** True when nothing decoded is currently visible on stage (otherwise a black frame would show). */
  get isBlank():boolean{
    const hasVideo=!this.video.hidden&&this.video.style.visibility!=='hidden'&&!this.waitingForVideo&&this.video.readyState>=2;
    const hasImage=!this.image.hidden&&Boolean(this.image.getAttribute('src'))&&this.image.complete&&this.image.naturalWidth>0;
    return !hasVideo&&!hasImage&&!this.still;
  }
  private pendingVideoOffset:number|null=null;
  private videoGeneration=0;
  private videoPlayPending=false;
  private still?:HTMLCanvasElement;
  private clearStill():void{
    this.still?.remove();
    this.still=undefined;
  }
  private waitingForVideo=false;
  private videoPlayBlocked=false;
  private revealVideo():void{
    if(!this.waitingForVideo||this.video.hidden||this.video.seeking||
       this.pendingVideoOffset!==null||this.video.readyState<2)return;
    this.waitingForVideo=false;
    this.clearStill();
    this.video.style.visibility='';
    this.image.hidden=true;
    this.depth.setSource(undefined,undefined);
  }
  private videoFallbackMuted=false;
  private lastVideoSeek=-Infinity;
  private sceneId='';
  private pendingScene='';
  private start=0;
  private transition?:Scene['transition'];
  private beginTransition?:()=>void;
  private pictures=new PicturePreloader();
  private depth:DepthParallax;
  constructor(readonly image:HTMLImageElement){
    this.element.className='chronicles-picture';
    this.video.className='chronicles-frame';this.video.hidden=true;this.video.muted=true;this.video.playsInline=true;this.video.loop=true;this.video.preload='auto';
    for(const event of ['loadeddata','seeked','playing'])
      this.video.addEventListener(event,()=>this.revealVideo());
    this.video.addEventListener('loadedmetadata',()=>{
      if(this.pendingVideoOffset!==null&&!this.video.hidden){
        this.seekVideo(this.pendingVideoOffset);
        this.pendingVideoOffset=null;
      }
    });
    this.depth=new DepthParallax(image,this.pictures,new DepthPolicy(pageDepthOverride()));this.element.append(image,this.video,this.depth.flat.element,this.depth.canvas);
    this.depth.onShown=()=>{this.clearStill();this.beginTransition?.();};
  }
  private videoPosition(offset:number):number {
    const duration=this.video.duration;
    if(!Number.isFinite(duration)||duration<=0)return Math.max(0,offset);
    return this.video.loop ? Math.max(0,offset)%duration : Math.min(Math.max(0,offset),Math.max(0,duration-.04));
  }
  private seekVideo(offset:number):void {
    try{this.video.currentTime=this.videoPosition(offset);this.lastVideoSeek=performance.now();}catch{}
  }
  private playVideo():void {
    if(this.videoPlayPending||this.videoPlayBlocked||!this.video.paused)return;
    const generation=this.videoGeneration;
    this.videoPlayPending=true;
    void this.video.play().catch(async(error)=>{
      if(generation!==this.videoGeneration)return;
      if(this.onPlaybackBlocked){
        if(error?.name==='NotAllowedError')this.onPlaybackBlocked();
        else if(error?.name!=='AbortError')this.videoPlayBlocked=true;
        return;
      }
      if(!this.video.muted){
        this.videoFallbackMuted=true;this.video.muted=true;
        try{await this.video.play();return;}catch{}
      }
      if(generation===this.videoGeneration)this.videoPlayBlocked=true;
    }).finally(()=>{if(generation===this.videoGeneration)this.videoPlayPending=false;});
  }
  setSource(url:string|undefined,scene:Scene,time:number,seek:boolean,preview:boolean,profile?:DepthProfile,frameTransition?:Scene['transition'],videoUrl?:string,playing=false,frameOffset=0,mutedVideo=false):void{
    if(seek||preview)this.cancel();
    if(videoUrl){
      this.cancel();
      // Keep the outgoing still until the loop has decoded its target frame.
      if(this.video.hidden||this.videoSource!==videoUrl){
        this.waitingForVideo=true;
        this.video.style.visibility='hidden';
        this.videoPlayBlocked=false;
        this.pendingVideoOffset=frameOffset;
      }
      if(this.videoSource!==videoUrl){
        this.videoGeneration++;this.videoSource=videoUrl;this.videoPlayPending=false;this.videoPlayBlocked=false;
        this.videoFallbackMuted=false;this.lastVideoSeek=-Infinity;this.pendingVideoOffset=frameOffset;this.attach(videoUrl);
      }
      this.video.hidden=false;this.sceneId=scene.id;
      if(this.attaching){this.pendingVideoOffset=frameOffset;return;}
      const target=this.videoPosition(frameOffset);
      if(this.video.readyState>=1){
        const distance=Math.abs(this.video.currentTime-target), duration=this.video.duration;
        const drift=this.video.loop&&Number.isFinite(duration)&&duration>0?Math.min(distance,Math.abs(duration-distance)):distance;
        // A looping video wraps at its own duration. Avoid seeking beyond the
        // end or repeatedly interrupting an in-flight decode.
        if(!this.video.seeking&&(seek||this.pendingVideoOffset!==null||
          (drift>(playing ? .65 : .04)&&performance.now()-this.lastVideoSeek>1000)))this.seekVideo(target);
        this.pendingVideoOffset=null;
      }else{
        this.pendingVideoOffset=frameOffset;
      }
      this.revealVideo();
      this.image.hidden=!this.waitingForVideo;
      if(playing&&!preview){
        this.video.muted=mutedVideo||this.videoFallbackMuted;
        if(this.deferredPlay)this.wantsVideo=true;else this.playVideo();
      }else if(!this.video.paused){
        this.video.pause();
      }else if(!playing){
        this.videoPlayBlocked=false;
      }
      return;
    }
    if(!this.video.hidden){this.videoGeneration++;this.videoPlayPending=false;this.pendingVideoOffset=null;this.video.pause();this.video.hidden=true;this.waitingForVideo=false;
      // Preserve the decoder across short cutaways in the same scene.
      if(this.attaching||this.sceneId!==scene.id||!url){this.video.removeAttribute('src');this.videoSource='';}
      if(url&&this.video.readyState>=2&&this.video.style.visibility!=='hidden'){
        const still=document.createElement('canvas');
        still.width=this.video.videoWidth;still.height=this.video.videoHeight;
        still.className='chronicles-frame';
        still.getContext('2d')?.drawImage(this.video,0,0);
        this.clearStill();
        this.still=still;
        this.element.prepend(still);
      }
      this.source='';
    }
    if(!url){this.clearStill();this.image.hidden=true;this.image.removeAttribute('src');this.source='';this.sceneId=scene.id;this.depth.setSource(undefined,undefined);this.cancel();return;}
    this.image.hidden=false;
    if(url===this.source){this.depth.setSource(url,profile);this.update(time);return;}
    const activeTransition=this.sceneId!==scene.id?scene.transition:frameTransition;
    const canWipe=Boolean(this.source&&activeTransition&&activeTransition.type!=='cut'&&!seek&&!preview);
    const outgoing=canWipe?(this.depth.snapshot()??this.image.cloneNode() as HTMLElement):undefined;
    this.cancel();this.source=url;this.sceneId=scene.id;
    if(canWipe&&activeTransition&&outgoing){
      outgoing.style.width=this.image.offsetWidth+'px';outgoing.style.height=this.image.offsetHeight+'px';outgoing.style.left=this.image.offsetLeft+'px';outgoing.style.top=this.image.offsetTop+'px';
      outgoing.removeAttribute('data-clip-id');outgoing.className='chronicles-frame chronicles-previous-picture';outgoing.hidden=false;
      this.previous=outgoing;this.element.before(outgoing);this.pendingScene=scene.id;this.element.style.clipPath='inset(0 100% 0 0)';
      this.beginTransition=()=>{this.beginTransition=undefined;if(this.pendingScene!==scene.id)return;this.pendingScene='';this.transition=activeTransition;this.start=time;this.update(time);};
    }
    this.image.src=url;this.depth.setSource(url,profile);this.update(time);
  }
  renderDepth(disabled=false,seek=false,motion?:DepthMotion):void{this.depth.render(disabled,seek,motion);}
  /** Slow camera for pictures without a depth map; undefined keeps them still. */
  set stillPlaying(value:boolean|undefined){this.depth.stillPlaying=value;}
  get stillCss():string{return this.depth.stillCss;}
  prefetch(sources:UpcomingPicture[]):void{this.depth.prefetch(sources);}
  prepare(item:UpcomingPicture):Promise<void>{return this.depth.prepare(item);}
  observeIdle(ms:number):void{this.depth.observeIdle(ms);}
  destroy():void{this.downloads.abort();for(const url of this.cachedVideos.values())URL.revokeObjectURL(url);this.cachedVideos.clear();this.cancel();this.depth.destroy();this.pictures.destroy();}
  private update(time:number):void{if(!this.transition)return;const p=Math.max(0,Math.min(1,(time-this.start)/(this.transition.duration||2.4)));if(p>=1){this.cancel();return;}this.element.style.clipPath=opticalWipe(this.transition.type,p,this.element.clientWidth,this.element.clientHeight);}
  cancel():void{this.pendingScene='';this.transition=undefined;this.previous?.remove();this.previous=undefined;this.element.style.clipPath='';this.beginTransition=undefined;}
}

export function opticalWipe(type:NonNullable<Scene['transition']>['type'],progress:number,w:number,h:number):string{
  const p=Math.max(0,Math.min(1,progress));
  if(type==='line_lr')return `inset(0 ${(1-p)*100}% 0 0)`;
  if(type==='line_rl')return `inset(0 0 0 ${(1-p)*100}%)`;
  if(type==='line_tb')return `inset(0 0 ${(1-p)*100}% 0)`;
  if(type==='circle_iris')return `circle(${Math.hypot(w/2,h/2)*p}px at 50% 50%)`;
  if(type==='circle_iris_corner')return `circle(${Math.hypot(w*.85,h*.8)*1.15*p}px at 85% 20%)`;
  return '';
}
