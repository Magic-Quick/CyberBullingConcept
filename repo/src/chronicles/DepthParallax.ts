import type { DepthProfile } from './parallaxAssets';
import { depthControlBlend, depthViewport, depthFramingZoom, depthEase, depthMotion, depthPointer, shipFlightMotion, stillMotion, stillTransform, type DepthMotion } from './depthGeometry';
import { DepthPolicy } from './depthPolicy';
import { FlatPicture, movedView, plainView } from './FlatPicture';
import { PicturePreloader } from './picturePreload';

const vertex=`#version 300 es
in vec2 aPosition;
out vec2 vUv;
void main(){gl_Position=vec4(aPosition,0.0,1.0);vUv=vec2(aPosition.x*.5+.5,.5-aPosition.y*.5);}`;
const fragment=`#version 300 es
precision highp float;
in vec2 vUv;out vec4 finalColor;
uniform sampler2D uColor;uniform sampler2D uDepth;
uniform vec2 uCamera;uniform vec2 uCover;uniform float uStrength;uniform float uAspect;
uniform vec2 uSpan;uniform vec2 uCenter;
uniform bool uContain;uniform bool uForeground;
float heightAt(vec2 uv){return texture(uDepth,clamp(uv,vec2(.001),vec2(.999))).r;}
vec2 projectDepth(vec2 base,vec2 ray){
  vec2 uv=base+ray*.5,previous=uv;
  float previousDelta=1.0-heightAt(uv);
  if(previousDelta<.0001)return uv;
  for(int i=1;i<=24;i++){
    previous=uv;float layer=float(i)/24.0;uv=base+ray*(.5-layer);
    float delta=1.0-heightAt(uv)-layer;
    if(delta<=0.0)return mix(previous,uv,clamp(previousDelta/max(previousDelta-delta,.00001),0.0,1.0));
    previousDelta=delta;
  }return uv;
}
void main(){
  vec2 base=(vUv-.5)*uSpan+uCenter;
  vec2 ray=uCamera*uStrength*vec2(1.0,uAspect)*uCover;
  vec2 uv=dot(ray,ray)<.00000001?base:projectDepth(base,ray);
  if(uForeground){
    if(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))discard;
    vec4 color=texture(uColor,uv);
    if(color.a<.01)discard;
    finalColor=color;return;
  }
  if(uContain&&(any(lessThan(uv,vec2(0.0)))||any(greaterThan(uv,vec2(1.0))))){finalColor=vec4(.018,.020,.025,1.0);return;}
  finalColor=texture(uColor,clamp(uv,vec2(.001),vec2(.999)));
}`;
type Pair={color:WebGLTexture;depth:WebGLTexture};

/** One film frame to have at hand before its cut. */
export interface UpcomingPicture{url:string;profile?:DepthProfile;}

/**
 * Draws the film frame: with relief on a GPU canvas, or as an ordinary picture with
 * the same framing and camera move when relief is unavailable or too slow.
 * One context for all film frames. Loading never controls the film clock or reveal time:
 * until the next picture is decoded, the previous one stays on screen.
 */
export class DepthParallax {
  readonly canvas=document.createElement('canvas');
  readonly flat=new FlatPicture();
  /** The requested picture has just replaced the previous one on screen. */
  onShown?:()=>void;
  private shown='';
  private drewLast=false;
  private gl?:WebGL2RenderingContext;
  private program?:WebGLProgram;
  private buffer?:WebGLBuffer;
  private locations=new Map<string,WebGLUniformLocation|null>();
  private cache=new Map<string,Pair>();
  private pending=new Map<string,Promise<Pair>>();
  private contextEpoch=0;
  private loading=false;
  private pair?:Pair;
  private fgPair?:Pair;
  private source='';
  private profile?:DepthProfile;
  private generation=0;
  private failed=false;
  private destroyed=false;
  private dirty=true;
  private x=0;private y=0;private tx=0;private ty=0;private ux=0;private uy=0;
  private zoom=1.025;private panX=0;private panY=0;
  private fgX=0;private fgY=0;private fgZoom=1.01;private fgPanX=0;private fgPanY=0;
  private lastPointer=-Infinity;private manualMix=0;private motionSeed='';
  private last=performance.now();
  private host?:HTMLElement;
  private resizeObserver?:ResizeObserver;
  private viewW=0;private viewH=0;
  private lastFit='';private lastPos='';
  private lastDrawParams?:{w:number;h:number;width:number;height:number;contain:boolean;position:[number,number];isShipFlight:boolean;framing?:DepthProfile;composition?:DepthProfile['portrait'];autoPanRangeX:number};
  /** Camera for pictures without a depth map: undefined leaves them still, false holds the camera on pause. */
  stillPlaying?:boolean;
  private stillTime=0;private stillSeed='';
  /** CSS copy of the current still-picture camera, for the same frame shown by another element. */
  stillCss='';
  private reduced=matchMedia('(prefers-reduced-motion: reduce)');
  constructor(private image:HTMLImageElement,private pictures=new PicturePreloader(),private policy=new DepthPolicy()){
    this.canvas.className='chronicles-frame chronicles-depth-frame';this.canvas.hidden=true;
    this.canvas.setAttribute('aria-hidden','true');
    this.canvas.addEventListener('webglcontextlost',this.contextLost);
    this.canvas.addEventListener('webglcontextrestored',this.contextRestored);
    this.reduced.addEventListener('change',this.motionChanged);
    if(typeof ResizeObserver!=='undefined'){
      this.resizeObserver=new ResizeObserver(entries=>{
        for(const entry of entries){
          const cr=entry.contentRect;
          if(cr.width!==this.viewW||cr.height!==this.viewH){this.viewW=cr.width;this.viewH=cr.height;this.dirty=true;}
        }
      });
      this.resizeObserver.observe(this.image);
    }
  }
  private motionChanged=():void=>{this.restart();};
  private contextLost=(event:Event):void=>{event.preventDefault();this.generation++;this.contextEpoch++;this.pair=undefined;this.fgPair=undefined;this.failed=true;this.useFlat();};
  private contextRestored=():void=>{
    this.gl=undefined;this.program=undefined;this.cache.clear();this.pending.clear();this.pair=undefined;this.failed=false;
    this.restart();
  };
  private restart():void{const source=this.source,profile=this.profile;this.source='';this.setSource(source,profile);}
  private pointer=(event:PointerEvent):void=>{
    if(event.pointerType==='touch')return;
    const r=this.image.parentElement?.getBoundingClientRect();if(!r)return;
    const [x,y]=depthPointer(event.clientX,event.clientY,r.left,r.top,r.width,r.height);
    this.tx=-x;this.ty=-y;this.lastPointer=performance.now();
  };
  private leave=():void=>{this.lastPointer=-Infinity;};
  private bindHost():void{
    const host=this.image.parentElement?.parentElement??undefined;if(host===this.host)return;
    this.host?.removeEventListener('pointermove',this.pointer);this.host?.removeEventListener('pointerleave',this.leave);
    this.host=host;host?.addEventListener('pointermove',this.pointer,{passive:true});host?.addEventListener('pointerleave',this.leave);
  }
  private init():boolean{
    if(this.gl)return true;if(this.failed||this.destroyed)return false;
    try{
      const gl=this.canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,preserveDrawingBuffer:false,
        // Without a video card the browser refuses here instead of drawing the relief on the processor.
        failIfMajorPerformanceCaveat:!this.policy.forced});
      if(!gl){this.policy.turnOff('software');throw new Error('WebGL2 unavailable or drawn without a video card');}
      const compile=(type:number,source:string)=>{
        const shader=gl.createShader(type)!;gl.shaderSource(shader,source);gl.compileShader(shader);
        if(!gl.getShaderParameter(shader,gl.COMPILE_STATUS)){const log=gl.getShaderInfoLog(shader);gl.deleteShader(shader);throw new Error(log??'Shader compile failed');}
        return shader;
      };
      const vs=compile(gl.VERTEX_SHADER,vertex),fs=compile(gl.FRAGMENT_SHADER,fragment),program=gl.createProgram()!;
      gl.attachShader(program,vs);gl.attachShader(program,fs);gl.linkProgram(program);gl.deleteShader(vs);gl.deleteShader(fs);
      if(!gl.getProgramParameter(program,gl.LINK_STATUS))throw new Error(gl.getProgramInfoLog(program)??'Shader link failed');
      this.gl=gl;this.program=program;this.buffer=gl.createBuffer()!;gl.bindBuffer(gl.ARRAY_BUFFER,this.buffer);
      gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
      gl.useProgram(program);const pos=gl.getAttribLocation(program,'aPosition');gl.enableVertexAttribArray(pos);gl.vertexAttribPointer(pos,2,gl.FLOAT,false,0,0);
      for(const name of ['uColor','uDepth','uCamera','uCover','uStrength','uAspect','uSpan','uCenter','uContain','uForeground'])this.locations.set(name,gl.getUniformLocation(program,name));
      gl.uniform1i(this.locations.get('uColor')!,0);gl.uniform1i(this.locations.get('uDepth')!,1);
      const debug=gl.getExtension('WEBGL_debug_renderer_info');this.canvas.dataset.gpu=String(debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER));
      this.policy.renderer(this.canvas.dataset.gpu);
      return true;
    }catch(error){this.failed=true;this.canvas.dataset.depthState='unavailable';console.warn('[Depth] Keeping original picture',error);return false;}
  }
  setSource(url:string|undefined,profile:DepthProfile|undefined):void{
    this.bindHost();
    const source=url??'';
    if(source===this.source&&profile?.depthUrl===this.profile?.depthUrl&&profile?.foreground?.colorUrl===this.profile?.foreground?.colorUrl){if(profile?.strength!==this.profile?.strength)this.dirty=true;this.profile=profile;return;}
    if(source!==this.source){this.stillTime=0;this.stillSeed='';}
    const generation=++this.generation;this.source=source;this.profile=profile;this.dirty=true;this.drewLast=false;
    this.x=0;this.y=0;this.fgX=0;this.fgY=0;this.last=performance.now();
    if(!source){this.loading=false;this.pair=undefined;this.fgPair=undefined;this.shown='';delete this.image.dataset.shown;this.flat.clear();this.hide();return;}
    if(!profile||!this.depthReady()){this.pair=undefined;this.fgPair=undefined;this.useFlat();return;}
    const bgColor=profile.background?.colorUrl??source,bgDepth=profile.background?.depthUrl??profile.depthUrl;
    const fgColor=profile.foreground?.colorUrl,fgDepth=profile.foreground?.depthUrl;
    const cachedBg=this.cache.get(this.pairKey(bgColor,bgDepth));
    const cachedFg=fgColor&&fgDepth?this.cache.get(this.pairKey(fgColor,fgDepth)):undefined;
    if(cachedBg&&(!fgColor||cachedFg)){
      this.touchCache(this.pairKey(bgColor,bgDepth),cachedBg);
      if(fgColor&&fgDepth&&cachedFg)this.touchCache(this.pairKey(fgColor,fgDepth),cachedFg);
      this.pair=cachedBg;this.fgPair=cachedFg;this.loading=false;return;
    }
    // Keep the last picture until the next pair is ready, then cut once.
    // Never expose a flat new image followed by its differently lit GPU copy.
    this.loading=true;this.canvas.dataset.depthState='loading';
    const bgTask=this.loadPair(bgColor,bgDepth);
    const fgTask=fgColor&&fgDepth?this.loadPair(fgColor,fgDepth):Promise.resolve(undefined);
    void Promise.all([bgTask,fgTask]).then(([pair,fgPair])=>{
      if(this.destroyed||generation!==this.generation)return;
      this.pair=pair;this.fgPair=fgPair;this.loading=false;this.dirty=true;this.prune();
    }).catch(error=>{
      if(this.destroyed||generation!==this.generation)return;
      this.pair=undefined;this.fgPair=undefined;this.canvas.dataset.depthState='fallback';this.useFlat();
      console.warn('[Depth] Keeping original picture',error);
    });
  }
  private depthReady():boolean{return this.policy.enabled&&!this.reduced.matches&&this.init()&&this.policy.enabled;}
  /** Prepare the ordinary picture. Whatever is on screen, relief included, stays there until it is decoded. */
  private useFlat():void{
    const source=this.source,generation=this.generation;if(!source)return;
    const show=(image:HTMLImageElement)=>{this.flat.show(source,image);this.loading=false;};
    const decoded=this.pictures.ready(source);
    if(decoded){show(decoded);return;}
    this.loading=!this.pair;
    void this.pictures.load(source).then(image=>{if(!this.destroyed&&generation===this.generation)show(image);})
      .catch(error=>{if(!this.destroyed&&generation===this.generation)console.warn('[Picture] Keeping the previous picture',error);});
  }
  private pairKey(colorUrl:string,depthUrl:string):string{return colorUrl+'|'+depthUrl;}
  private touchCache(key:string,pair:Pair):void{this.cache.delete(key);this.cache.set(key,pair);}
  private loadPair(colorUrl:string,depthUrl:string):Promise<Pair>{
    const key=this.pairKey(colorUrl,depthUrl),cached=this.cache.get(key);if(cached)return Promise.resolve(cached);
    const pending=this.pending.get(key);if(pending)return pending;
    const gl=this.gl!,epoch=this.contextEpoch;
    const task=Promise.all([this.pictures.pixels(colorUrl),this.pictures.pixels(depthUrl)]).then(([color,map])=>{
      if(this.destroyed||epoch!==this.contextEpoch||this.failed||gl!==this.gl)throw new Error('Obsolete GPU request');
      const upload=(image:HTMLImageElement|ImageBitmap)=>{
        const texture=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);if('close' in image)image.close();return texture;
      };
      const pair={color:upload(color),depth:upload(map)};this.cache.set(key,pair);this.prune();return pair;
    }).finally(()=>this.pending.delete(key));
    this.pending.set(key,task);return task;
  }
  private prune():void{
    if(!this.gl)return;
    const bgKey=this.profile?this.pairKey(this.profile.background?.colorUrl??this.source,this.profile.background?.depthUrl??this.profile.depthUrl):'';
    const fgKey=this.profile?.foreground?this.pairKey(this.profile.foreground.colorUrl,this.profile.foreground.depthUrl):'';
    const maxPairs=this.fgPair?4:3;
    while(this.cache.size>maxPairs){
      const entry=[...this.cache].find(([key,pair])=>key!==bgKey&&key!==fgKey&&pair!==this.pair&&pair!==this.fgPair);if(!entry)break;
      const [key,pair]=entry;this.cache.delete(key);this.gl.deleteTexture(pair.color);this.gl.deleteTexture(pair.depth);
    }
    this.canvas.dataset.texturePairs=String(this.cache.size);
  }
  private files({url,profile}:UpcomingPicture):string[]{
    if(!profile||!this.depthReady())return [url];
    const files=[profile.background?.colorUrl??url,profile.background?.depthUrl??profile.depthUrl];
    if(profile.foreground)files.push(profile.foreground.colorUrl,profile.foreground.depthUrl);
    return files;
  }
  /** Download the coming frames in order; put the two nearest relief pairs on the GPU. */
  prefetch(sources:UpcomingPicture[]):void{
    const now=this.source?this.files({url:this.source,profile:this.profile}):[];
    this.pictures.plan(now,sources.flatMap(item=>this.files(item)));
    const generation=this.generation;
    void (async()=>{
      // The picture that should already be on screen gets the whole line first.
      await Promise.all(now.map(url=>this.pictures.load(url))).catch(()=>{});
      for(const item of sources.slice(0,2)){
        if(this.destroyed||generation!==this.generation||!item.profile||!this.depthReady())continue;
        await this.prepare(item).catch(()=>{});
      }
    })();
  }
  /** Resolves when the picture could be shown without waiting. */
  async prepare(item:UpcomingPicture):Promise<void>{
    const [color,map,frontColor,frontMap]=this.files(item);
    if(!map){await this.pictures.load(color);return;}
    await Promise.all([this.loadPair(color,map),frontColor&&frontMap?this.loadPair(frontColor,frontMap):undefined]);
  }
  observeIdle(ms:number):void{this.policy.observeIdle(ms);}
  private drawLayer(pair:Pair,camX:number,camY:number,cover:[number,number],strength:number,viewAspect:number,span:number[],center:number[],contain:boolean,foreground:boolean):void{
    const gl=this.gl!;
    gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,pair.color);
    gl.activeTexture(gl.TEXTURE1);gl.bindTexture(gl.TEXTURE_2D,pair.depth);
    gl.uniform2f(this.locations.get('uCamera')!,camX,camY);gl.uniform2f(this.locations.get('uCover')!,cover[0],cover[1]);
    gl.uniform1f(this.locations.get('uStrength')!,strength);gl.uniform1f(this.locations.get('uAspect')!,viewAspect);
    gl.uniform2f(this.locations.get('uSpan')!,span[0],span[1]);gl.uniform2f(this.locations.get('uCenter')!,center[0],center[1]);
    gl.uniform1i(this.locations.get('uContain')!,contain?1:0);
    gl.uniform1i(this.locations.get('uForeground')!,foreground?1:0);
    gl.drawArrays(gl.TRIANGLES,0,6);
  }
  private drawCurrentFrame(p:NonNullable<DepthParallax['lastDrawParams']>):void{
    const gl=this.gl;if(!gl||!this.pair||!this.profile)return;
    const aspect=p.w/Math.max(1,p.h);
    gl.viewport(0,0,p.width,p.height);gl.useProgram(this.program!);
    if(p.isShipFlight&&this.fgPair&&this.profile.background&&this.profile.foreground){
      const bg=this.profile.background,fg=this.profile.foreground;
      const fgView=depthViewport(fg.width/fg.height,aspect,fg.strength,this.fgZoom,this.fgPanX,0,p.position,p.contain);
      if(!p.contain)fgView.center[1]=.5+this.fgPanY;
      const bgView=p.contain?{cover:fgView.cover,span:[fgView.span[0]*(fg.width/fg.height)/(bg.width/bg.height),fgView.span[1]],center:[.5+this.panX,.5+this.panY]}:depthViewport(bg.width/bg.height,aspect,bg.strength,this.zoom,this.panX,this.panY,p.position,false);
      gl.disable(gl.BLEND);
      this.drawLayer(this.pair,this.x,this.y,bgView.cover,bg.strength,aspect,bgView.span,bgView.center,p.contain,false);
      gl.enable(gl.BLEND);gl.blendFunc(gl.SRC_ALPHA,gl.ONE_MINUS_SRC_ALPHA);
      this.drawLayer(this.fgPair,this.fgX,this.fgY,fgView.cover,fg.strength,aspect,fgView.span,fgView.center,p.contain,true);
      gl.disable(gl.BLEND);
    }else{
      const {cover,span,center}=depthViewport(this.profile.width/this.profile.height,aspect,this.profile.strength,this.zoom,this.panX,this.panY,p.position,p.contain,p.framing?.safeY,p.composition,p.autoPanRangeX);
      gl.disable(gl.BLEND);
      this.drawLayer(this.pair,this.x,this.y,cover,this.profile.strength,aspect,span,center,p.contain,false);
    }
  }
  render(disabled=false,seek=false,motion?:DepthMotion):void{
    const now=performance.now(),dt=(now-this.last)/1000;this.last=now;
    const w=this.viewW||this.image.offsetWidth,h=this.viewH||this.image.offsetHeight;
    const viewAspect=w/Math.max(1,h);
    const contain=viewAspect<1;
    const position=contain?[.5,.5]:this.profile?.position??[.5,.5];
    const fit=contain?'contain':'cover';
    const pos=`${position[0]*100}% ${position[1]*100}%`;
    if(this.lastFit!==fit){this.image.style.objectFit=fit;this.lastFit=fit;}
    if(this.lastPos!==pos){this.image.style.objectPosition=pos;this.lastPos=pos;}
    const drewLast=this.drewLast;this.drewLast=false;
    // The director edits the source image itself.
    if(disabled){this.policy.rest();this.hide();this.arrived();return;}
    if(document.hidden){this.policy.rest();return;}
    if(this.image.hidden||this.image.parentElement?.hidden||!this.source||w<=0||h<=0){this.policy.rest();this.hide();return;}
    this.image.dataset.depthActive='true';
    if(this.loading){this.policy.rest();return;}
    const flat=this.flat.source===this.source&&(!this.pair||!this.policy.enabled);
    if(flat&&(!this.profile||this.reduced.matches)){
      const plain=plainView(this.flat.aspect,viewAspect,position,contain);
      if(this.stillPlaying===undefined||this.reduced.matches){this.stillCss='';this.showFlat(plain,w,h,false);return;}
      // The move belongs to the picture on screen, not to the montage clip: neighbouring clips
      // with the same picture continue it, and it goes on while film time waits for answers.
      this.stillSeed||=this.source+(motion?.seed??'');
      if(this.stillPlaying)this.stillTime+=Math.max(0,Math.min(dt,.5));
      const move=stillMotion(this.stillTime,this.stillSeed);
      this.stillCss=stillTransform(move);
      this.showFlat(movedView(plain,move),w,h,false);return;
    }
    if(!this.profile||!flat&&(!this.pair||!this.gl)){this.policy.rest();return;}
    const manual=now-this.lastPointer<1300;
    this.manualMix=depthControlBlend(this.manualMix,manual,dt);
    const mix=this.manualMix;
    const isShipFlight=this.profile.flight==='ship'&&Boolean((flat||this.fgPair)&&this.profile.background&&this.profile.foreground);
    const framing=contain?undefined:this.profile;
    const newShot=Boolean(motion&&motion.seed!==this.motionSeed);
    const ux=seek||newShot?this.tx:depthEase(this.ux,this.tx,dt);
    const uy=seek||newShot?this.ty:depthEase(this.uy,this.ty,dt);
    this.ux=ux;this.uy=uy;
    let autoPanRangeX=0;
    let composition=framing?.portrait;
    if(isShipFlight){
      const flight=shipFlightMotion(motion??{time:0,duration:8});
      const x=flight.bg.x*(1-mix)+ux*.6*mix,y=flight.bg.y*(1-mix)+uy*.6*mix;
      const zoom=flight.bg.zoom,panX=flight.bg.panX,panY=flight.bg.panY;
      const fgX=flight.fg.x*(1-mix)+ux*mix,fgY=flight.fg.y*(1-mix)+uy*mix;
      const fgZoom=flight.fg.zoom,fgPanX=flight.fg.panX,fgPanY=flight.fg.panY;
      if(seek||newShot){this.motionSeed=motion?.seed??'';this.dirty=true;}
      this.dirty ||= x!==this.x||y!==this.y||zoom!==this.zoom||panX!==this.panX||panY!==this.panY||fgX!==this.fgX||fgY!==this.fgY||fgZoom!==this.fgZoom||fgPanX!==this.fgPanX||fgPanY!==this.fgPanY;
      this.x=x;this.y=y;this.zoom=zoom;this.panX=panX;this.panY=panY;
      this.fgX=fgX;this.fgY=fgY;this.fgZoom=fgZoom;this.fgPanX=fgPanX;this.fgPanY=fgPanY;
      if(flat){this.showFlat(plainView(this.flat.aspect,viewAspect,position,contain),w,h,contain);return;}
    }else{
      const restingZoom=framing?.motion==='drift'?(framing.zoom??1)*1.02:framing?.zoom??1.025;
      const motionFraming=framing?.motion==='drift'?{...framing,maxZoom:depthFramingZoom(this.profile.width/this.profile.height,viewAspect,this.profile.strength,Infinity,framing.safeY)}:framing;
      const auto=motion?depthMotion(motion,motionFraming):{x:0,y:0,zoom:restingZoom,panX:0,panY:0,panRangeX:0};
      const wideDamp = !framing?.motion && this.profile.strength <= 0.009 ? 0.4 : 1;
      autoPanRangeX=auto.panRangeX??0;
      const portrait=framing?.portrait;
      composition=portrait&&motion?.portraitAnchorX!==undefined?{...portrait,anchor:[motion.portraitAnchorX,portrait.anchor[1]]}:portrait;
      const x=auto.x*wideDamp*(1-mix)+ux*mix,y=auto.y*wideDamp*(1-mix)+uy*mix;
      const zoom=depthFramingZoom(this.profile.width/this.profile.height,viewAspect,this.profile.strength,auto.zoom,framing?.safeY);
      const panX=auto.panX*wideDamp,panY=auto.panY*wideDamp;
      if(seek||newShot){this.motionSeed=motion?.seed??'';this.dirty=true;}
      this.dirty ||= x!==this.x||y!==this.y||zoom!==this.zoom||panX!==this.panX||panY!==this.panY;
      this.x=x;this.y=y;this.zoom=zoom;this.panX=panX;this.panY=panY;
      if(flat){
        this.showFlat(depthViewport(this.profile.width/this.profile.height,viewAspect,this.profile.strength,zoom,panX,panY,position,contain,framing?.safeY,composition,autoPanRangeX),w,h,contain);
        return;
      }
    }
    const css=this.image.style.cssText;
    if(this.canvas.style.cssText!==css){this.canvas.style.cssText=css;this.dirty=true;}
    const scale=Math.min(devicePixelRatio||1,1.5,1920/Math.max(1,w),1080/Math.max(1,h));
    const width=Math.max(1,Math.round(w*scale)),height=Math.max(1,Math.round(h*scale));
    if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;this.dirty=true;}
    const drawParams={w,h,width,height,contain,position:[position[0],position[1]] as [number,number],isShipFlight,framing,composition,autoPanRangeX};
    this.lastDrawParams=drawParams;
    if(this.dirty||this.canvas.hidden){
      this.drawCurrentFrame(drawParams);
      this.dirty=false;this.drewLast=true;
      if(drewLast&&this.policy.enabled){this.policy.frame(dt*1000);if(!this.policy.enabled)this.useFlat();}
    }else this.policy.rest();
    this.canvas.hidden=false;this.flat.element.hidden=true;this.canvas.dataset.depthState='ready';this.canvas.dataset.depthMode='depth';this.canvas.dataset.depthSource=this.source;
    this.canvas.dataset.camera=`${this.x.toFixed(3)},${this.y.toFixed(3)}`;
    this.canvas.dataset.motion=manual?'cursor':'automatic';this.canvas.dataset.zoom=this.zoom.toFixed(4);
    this.canvas.dataset.controlBlend=this.manualMix.toFixed(4);
    this.canvas.dataset.fit=contain?'contain':'cover';
    this.arrived();
  }
  private showFlat(view:Parameters<FlatPicture['place']>[1],w:number,h:number,letterbox:boolean):void{
    this.flat.place(this.image.style.cssText,view,w,h,letterbox);
    this.flat.element.hidden=false;this.canvas.hidden=true;
    if(!this.policy.enabled&&this.cache.size)this.release();
    this.canvas.dataset.depthMode=this.profile?'flat '+(this.policy.reason||(this.reduced.matches?'reduced-motion':'unavailable')):'flat no-map';
    this.arrived();
  }
  private arrived():void{
    if(this.shown===this.source)return;
    this.shown=this.source;this.image.dataset.shown=this.source;this.onShown?.();
  }
  /** Relief is off for good: give its video memory back. */
  private release():void{
    this.pair=undefined;this.fgPair=undefined;
    for(const pair of this.cache.values()){this.gl?.deleteTexture(pair.color);this.gl?.deleteTexture(pair.depth);}
    this.cache.clear();this.canvas.width=1;this.canvas.height=1;this.canvas.dataset.texturePairs='0';
  }
  snapshot():HTMLElement|undefined{
    if(!this.flat.element.hidden)return this.flat.element.cloneNode(true) as HTMLElement;
    if(this.canvas.hidden||!this.pair||!this.lastDrawParams)return undefined;
    try{
      // Re-draw into WebGL canvas in the same frame so preserveDrawingBuffer:false stays valid.
      this.drawCurrentFrame(this.lastDrawParams);
      const copy=document.createElement('canvas');
      copy.width=this.canvas.width;copy.height=this.canvas.height;
      copy.style.cssText=this.image.style.cssText;
      const ctx=copy.getContext('2d');
      if(!ctx)return undefined;
      ctx.drawImage(this.canvas,0,0);
      return copy;
    }catch{return undefined;}
  }
  private hide():void{this.canvas.hidden=true;this.flat.element.hidden=true;delete this.image.dataset.depthActive;}
  destroy():void{
    this.destroyed=true;this.generation++;this.contextEpoch++;this.loading=false;this.hide();
    this.resizeObserver?.disconnect();
    this.host?.removeEventListener('pointermove',this.pointer);this.host?.removeEventListener('pointerleave',this.leave);
    this.canvas.removeEventListener('webglcontextlost',this.contextLost);this.canvas.removeEventListener('webglcontextrestored',this.contextRestored);
    this.reduced.removeEventListener('change',this.motionChanged);
    if(this.gl){for(const pair of this.cache.values()){this.gl.deleteTexture(pair.color);this.gl.deleteTexture(pair.depth);}this.gl.deleteProgram(this.program??null);this.gl.deleteBuffer(this.buffer??null);this.gl.getExtension('WEBGL_lose_context')?.loseContext();}
    this.cache.clear();this.canvas.remove();this.flat.element.remove();
  }
}
