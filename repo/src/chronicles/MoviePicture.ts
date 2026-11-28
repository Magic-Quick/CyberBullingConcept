import type { Scene } from './model';
import type { DepthProfile } from './parallaxAssets';
import { DepthParallax } from './DepthParallax';
import type { DepthMotion } from './depthGeometry';

/** Original five 2.4 s optical wipes, driven by film time so pause/seek remain exact. */
export class MoviePicture {
  readonly element=document.createElement('div');
  readonly video=document.createElement('video');
  private previous?:HTMLImageElement;
  private source='';
  private videoSource='';
  private pendingVideoOffset:number|null=null;
  private sceneId='';
  private pendingScene='';
  private start=0;
  private transition?:Scene['transition'];
  private depth:DepthParallax;
  constructor(readonly image:HTMLImageElement){
    this.element.className='chronicles-picture';
    this.video.className='chronicles-frame';this.video.hidden=true;this.video.muted=true;this.video.playsInline=true;this.video.loop=true;this.video.preload='auto';
    this.video.addEventListener('loadedmetadata',()=>{
      if(this.pendingVideoOffset!==null&&!this.video.hidden){
        try{this.video.currentTime=this.pendingVideoOffset;}catch{}
        this.pendingVideoOffset=null;
      }
    });
    this.depth=new DepthParallax(image);this.element.append(image,this.video,this.depth.canvas);
  }
  setSource(url:string|undefined,scene:Scene,time:number,seek:boolean,preview:boolean,profile?:DepthProfile,frameTransition?:Scene['transition'],videoUrl?:string,playing=false,frameOffset=0):void{
    if(seek||preview)this.cancel();
    if(videoUrl){
      this.cancel();
      this.image.hidden=true;this.image.removeAttribute('src');this.source='';this.depth.setSource(undefined,undefined);
      if(this.videoSource!==videoUrl){this.videoSource=videoUrl;this.video.src=videoUrl;}
      this.video.hidden=false;this.sceneId=scene.id;
      const target=Math.max(0,frameOffset);
      if(this.video.readyState>=1){
        if(!this.video.seeking&&(seek||Math.abs(this.video.currentTime-target)>.45)){try{this.video.currentTime=target;}catch{}}
        this.pendingVideoOffset=null;
      }else{
        this.pendingVideoOffset=target;
      }
      if(playing&&!preview){
        this.video.muted=false;
        if(this.video.paused)void this.video.play().catch(()=>{this.video.muted=true;void this.video.play().catch(()=>{});});
      }else if(!this.video.paused){
        this.video.pause();
      }
      return;
    }
    if(!this.video.hidden){this.video.pause();this.video.hidden=true;this.video.removeAttribute('src');this.videoSource='';}
    if(!url){this.image.hidden=true;this.image.removeAttribute('src');this.source='';this.sceneId=scene.id;this.depth.setSource(undefined,undefined);this.cancel();return;}
    this.image.hidden=false;
    if(url===this.source){this.depth.setSource(url,profile);this.update(time);return;}
    const activeTransition=this.sceneId!==scene.id?scene.transition:frameTransition;
    const canWipe=Boolean(this.source&&activeTransition&&activeTransition.type!=='cut'&&!seek&&!preview);
    const outgoing=this.depth.snapshot()??this.image.cloneNode() as HTMLImageElement;
    this.cancel();this.source=url;this.sceneId=scene.id;
    if(canWipe&&activeTransition){
      outgoing.style.width=this.image.offsetWidth+'px';outgoing.style.height=this.image.offsetHeight+'px';outgoing.style.left=this.image.offsetLeft+'px';outgoing.style.top=this.image.offsetTop+'px';
      outgoing.removeAttribute('data-clip-id');outgoing.className='chronicles-frame chronicles-previous-picture';outgoing.hidden=false;
      this.previous=outgoing;this.element.before(outgoing);this.pendingScene=scene.id;this.element.style.clipPath='inset(0 100% 0 0)';
      this.image.onload=()=>{if(this.pendingScene!==scene.id)return;this.pendingScene='';this.transition=activeTransition;this.start=time;this.update(time);};
    }
    this.image.src=url;this.depth.setSource(url,profile);this.update(time);
  }
  renderDepth(disabled=false,seek=false,motion?:DepthMotion):void{this.depth.render(disabled,seek,motion);}
  prefetchDepth(sources:Parameters<DepthParallax['prefetch']>[0]):void{this.depth.prefetch(sources);}
  destroy():void{this.cancel();this.depth.destroy();}
  private update(time:number):void{if(!this.transition)return;const p=Math.max(0,Math.min(1,(time-this.start)/(this.transition.duration||2.4)));if(p>=1){this.cancel();return;}this.element.style.clipPath=opticalWipe(this.transition.type,p,this.element.clientWidth,this.element.clientHeight);}
  cancel():void{this.pendingScene='';this.transition=undefined;this.previous?.remove();this.previous=undefined;this.element.style.clipPath='';this.image.onload=null;}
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
