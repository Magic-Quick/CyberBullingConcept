import type { DepthProfile } from './parallaxAssets';
import { depthControlBlend, depthViewport, depthFramingZoom, depthEase, depthMotion, depthPointer, shipFlightMotion, type DepthMotion } from './depthGeometry';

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

/** One context for all film frames. Loading never controls the film clock or reveal time. */
export class DepthParallax {
  readonly canvas=document.createElement('canvas');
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
  private reduced=matchMedia('(prefers-reduced-motion: reduce)');
  constructor(private image:HTMLImageElement){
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
  private motionChanged=():void=>{const source=this.source,profile=this.profile;this.source='';this.setSource(source,profile);};
  private contextLost=(event:Event):void=>{event.preventDefault();this.generation++;this.contextEpoch++;this.loading=false;this.failed=true;this.hide();};
  private contextRestored=():void=>{
    this.gl=undefined;this.program=undefined;this.cache.clear();this.pending.clear();this.pair=undefined;this.failed=false;
    const source=this.source,profile=this.profile;this.source='';this.setSource(source,profile);
  };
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
      const gl=this.canvas.getContext('webgl2',{alpha:false,antialias:false,depth:false,stencil:false,premultipliedAlpha:false,preserveDrawingBuffer:false});
      if(!gl)throw new Error('WebGL2 unavailable');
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
      return true;
    }catch(error){this.failed=true;this.canvas.dataset.depthState='unavailable';console.warn('[Depth] Keeping original picture',error);return false;}
  }
  setSource(url:string|undefined,profile:DepthProfile|undefined):void{
    this.bindHost();
    const source=url??'';
    if(source===this.source&&profile?.depthUrl===this.profile?.depthUrl&&profile?.foreground?.colorUrl===this.profile?.foreground?.colorUrl){if(profile?.strength!==this.profile?.strength)this.dirty=true;this.profile=profile;return;}
    const generation=++this.generation;this.source=source;this.profile=profile;this.dirty=true;
    this.x=0;this.y=0;this.fgX=0;this.fgY=0;this.last=performance.now();
    if(!source||!profile||this.reduced.matches||!this.init()){this.loading=false;this.pair=undefined;this.fgPair=undefined;this.hide();return;}
    const bgColor=profile.background?.colorUrl??source,bgDepth=profile.background?.depthUrl??profile.depthUrl;
    const fgColor=profile.foreground?.colorUrl,fgDepth=profile.foreground?.depthUrl;
    const cachedBg=this.cache.get(this.pairKey(bgColor,bgDepth));
    const cachedFg=fgColor&&fgDepth?this.cache.get(this.pairKey(fgColor,fgDepth)):undefined;
    if(cachedBg&&(!fgColor||cachedFg)){
      this.touchCache(this.pairKey(bgColor,bgDepth),cachedBg);
      if(fgColor&&fgDepth&&cachedFg)this.touchCache(this.pairKey(fgColor,fgDepth),cachedFg);
      this.pair=cachedBg;this.fgPair=cachedFg;this.loading=false;return;
    }
    // Keep the last GPU frame until the next pair is ready, then cut once.
    // Never expose a flat new image followed by its differently framed GPU copy.
    this.loading=true;this.image.dataset.depthActive='true';
    this.canvas.dataset.depthState='loading';
    const bgTask=this.loadPair(bgColor,bgDepth);
    const fgTask=fgColor&&fgDepth?this.loadPair(fgColor,fgDepth):Promise.resolve(undefined);
    void Promise.all([bgTask,fgTask]).then(([pair,fgPair])=>{
      if(this.destroyed||generation!==this.generation)return;
      this.pair=pair;this.fgPair=fgPair;this.loading=false;this.dirty=true;this.prune();
    }).catch(error=>{if(generation===this.generation){this.loading=false;this.pair=undefined;this.fgPair=undefined;this.canvas.dataset.depthState='fallback';this.hide();console.warn('[Depth] Keeping original picture',error);}});
  }
  private pairKey(colorUrl:string,depthUrl:string):string{return colorUrl+'|'+depthUrl;}
  private touchCache(key:string,pair:Pair):void{this.cache.delete(key);this.cache.set(key,pair);}
  private loadPair(colorUrl:string,depthUrl:string):Promise<Pair>{
    const key=this.pairKey(colorUrl,depthUrl),cached=this.cache.get(key);if(cached)return Promise.resolve(cached);
    const pending=this.pending.get(key);if(pending)return pending;
    const gl=this.gl!,epoch=this.contextEpoch;
    const color=new Image(),map=new Image();color.decoding='async';map.decoding='async';color.src=colorUrl;map.src=depthUrl;
    const task=Promise.all([color.decode(),map.decode()]).then(()=>{
      if(this.destroyed||epoch!==this.contextEpoch||this.failed||gl!==this.gl)throw new Error('Obsolete GPU request');
      const upload=(image:HTMLImageElement)=>{
        const texture=gl.createTexture()!;gl.bindTexture(gl.TEXTURE_2D,texture);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
        gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);return texture;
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
  prefetch(sources:{url:string;profile:DepthProfile}[]):void{
    if(this.reduced.matches||!this.init())return;
    for(const item of sources.slice(0,2)){
      const p=item.profile;
      void this.loadPair(p.background?.colorUrl??item.url,p.background?.depthUrl??p.depthUrl).catch(()=>{});
      if(p.foreground)void this.loadPair(p.foreground.colorUrl,p.foreground.depthUrl).catch(()=>{});
    }
  }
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
    if(disabled||this.image.hidden||this.image.parentElement?.hidden||document.hidden||this.reduced.matches||this.failed){this.hide();return;}
    if(this.loading){this.image.dataset.depthActive='true';return;}
    if(!this.pair||!this.profile||!this.gl){this.hide();return;}
    if(w<=0||h<=0){this.hide();return;}
    const manual=now-this.lastPointer<1300;
    this.manualMix=depthControlBlend(this.manualMix,manual,dt);
    const mix=this.manualMix;
    const isShipFlight=this.profile.flight==='ship'&&Boolean(this.fgPair&&this.profile.background&&this.profile.foreground);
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
      this.dirty=false;
    }
    this.canvas.hidden=false;this.image.dataset.depthActive='true';this.canvas.dataset.depthState='ready';this.canvas.dataset.depthSource=this.source;
    this.canvas.dataset.camera=`${this.x.toFixed(3)},${this.y.toFixed(3)}`;
    this.canvas.dataset.motion=manual?'cursor':'automatic';this.canvas.dataset.zoom=this.zoom.toFixed(4);
    this.canvas.dataset.controlBlend=this.manualMix.toFixed(4);
    this.canvas.dataset.fit=contain?'contain':'cover';
  }
  snapshot():HTMLCanvasElement|undefined{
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
  private hide():void{this.canvas.hidden=true;delete this.image.dataset.depthActive;}
  destroy():void{
    this.destroyed=true;this.generation++;this.contextEpoch++;this.loading=false;this.hide();
    this.resizeObserver?.disconnect();
    this.host?.removeEventListener('pointermove',this.pointer);this.host?.removeEventListener('pointerleave',this.leave);
    this.canvas.removeEventListener('webglcontextlost',this.contextLost);this.canvas.removeEventListener('webglcontextrestored',this.contextRestored);
    this.reduced.removeEventListener('change',this.motionChanged);
    if(this.gl){for(const pair of this.cache.values()){this.gl.deleteTexture(pair.color);this.gl.deleteTexture(pair.depth);}this.gl.deleteProgram(this.program??null);this.gl.deleteBuffer(this.buffer??null);this.gl.getExtension('WEBGL_lose_context')?.loseContext();}
    this.cache.clear();this.canvas.remove();
  }
}
