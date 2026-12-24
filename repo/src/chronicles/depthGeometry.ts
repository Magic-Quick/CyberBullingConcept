export interface PortraitComposition {focus:number[];anchor:number[];}
/** Cover crop shared by the GPU picture and QA. */
export function depthCover(imageAspect:number,viewAspect:number):[number,number]{
  return viewAspect>imageAspect?[1,imageAspect/viewAspect]:[viewAspect/imageAspect,1];
}
/** Art-directed cover with enough texture beyond every ray, at either camera limit. */
export function depthViewport(imageAspect:number,viewAspect:number,strength:number,zoom:number,panX:number,panY:number,position:number[]=[.5,.5],contain=false,safeY?:number[],portrait?:PortraitComposition,panRangeX=0):{cover:[number,number];span:number[];center:number[]}{
  if(contain){
    const cover:[number,number]=viewAspect>imageAspect?[viewAspect/imageAspect,1]:[1,imageAspect/viewAspect];
    const padding=1.06+strength*Math.max(1,imageAspect)*2;
    return {cover,span:cover.map(c=>c*padding/zoom),center:[.5+panX,.5+panY]};
  }
  const cover=depthCover(imageAspect,viewAspect);
  const margin=1-strength*Math.max(1,viewAspect)*1.25;
  const span=cover.map(c=>c*margin/zoom);
  const center=span.map((size,i)=>{
    const reserve=strength*(i===1?viewAspect:1)*cover[i]*.5+.001;
    const half=size*.5;
    let base=portrait?portrait.focus[i]+(.5-portrait.anchor[i])*size:half+(1-size)*Math.max(0,Math.min(1,position[i]??.5));
    if(i===0&&panRangeX){
      // Reserve both ends of the authored move before placing the portrait.
      // An off-center eye anchor must not consume all of the travel at an edge.
      const travel=Math.min(panRangeX*cover[0],Math.max(0,.5-half-reserve));
      base=Math.max(half+reserve+travel,Math.min(1-half-reserve-travel,base));
    }
    let target=base+(i===0?panX:panY)*cover[i];
    if(i===1&&safeY){
      const padding=.012+reserve,lower=safeY[1]+padding-half,upper=safeY[0]-padding+half;
      // If a very wide cover cannot fit everything, keep the middle of the subject.
      target=lower<=upper?Math.max(lower,Math.min(upper,target)):(safeY[0]+safeY[1])/2;
    }
    return Math.max(half+reserve,Math.min(1-half-reserve,target));
  });
  return {cover,span,center};
}
/** Limit close crops only where a head and a story prop must fit together. */
export function depthFramingZoom(imageAspect:number,viewAspect:number,strength:number,zoom:number,safeY?:number[]):number{
  if(!safeY||viewAspect<1)return zoom;
  const cover=depthCover(imageAspect,viewAspect),margin=1-strength*Math.max(1,viewAspect)*1.25;
  const padding=.014+strength*viewAspect*cover[1]*.5;
  return Math.min(zoom,Math.max(1,cover[1]*margin/(safeY[1]-safeY[0]+2*padding)));
}
export function depthPointer(x:number,y:number,left:number,top:number,width:number,height:number):[number,number]{
  const clamp=(n:number)=>Math.max(-1,Math.min(1,n));
  return [clamp(2*(x-left)/Math.max(1,width)-1),clamp(2*(y-top)/Math.max(1,height)-1)];
}
export function depthEase(current:number,target:number,seconds:number):number{
  const value=current+(target-current)*(1-Math.exp(-7*Math.max(0,Math.min(seconds,.1))));
  return Math.abs(value-target)<.0001?target:value;
}
export function depthControlBlend(current:number,manual:boolean,seconds:number):number{
  const target=manual?1:0,rate=manual?3.2:1.8;
  const result=current+(target-current)*(1-Math.exp(-rate*Math.max(0,Math.min(seconds,.1))));
  return Math.abs(result-target)<.0001?target:result;
}

export interface DepthMotion {time:number;duration:number;seed:string;portraitAnchorX?:number;pace?:'song'|'narration';}
export interface DepthFramingMotion {zoom?:number;motion?:'drift'|'screamer';maxZoom?:number;narrationPace?:number;}
export const DEPTH_ORBIT_SECONDS=32;
/** Short shots cross the range once; long shots orbit continuously on film time. */
export function depthMotion({time,duration,seed,pace}:DepthMotion,framing:DepthFramingMotion={}):{x:number;y:number;zoom:number;panX:number;panY:number;panRangeX?:number}{
  if(framing.motion==='screamer'){
    const p=Math.max(0,Math.min(1,time/Math.max(.001,duration)));
    const ease=p*p;
    return {x:0,y:-.12*ease,zoom:1.03+.25*ease,panX:0,panY:-.01*ease};
  }
  let hash=2166136261;for(const letter of seed)hash=Math.imul(hash^letter.charCodeAt(0),16777619)>>>0;
  // Outpainted portraits use a close composition and a lateral camera move.
  // The crop is a base scale, so assigning it never freezes the small push-in.
  if(framing.motion==='drift'){
    const base=framing.zoom??1;
    // The approved song keeps its exact motion. Narration is calmer; Gorin's
    // approved reference portrait explicitly retains narrationPace: 1.
    const rate=pace==='narration'?Math.max(.1,Math.min(1,framing.narrationPace??.6)):1;
    // Keep the complete scale range below a protected crop's ceiling. Clamping
    // an already oversized base after animation would erase the whole push-in.
    const fitBase=(change:number)=>Math.min(base,(framing.maxZoom??Infinity)/(1+change/2));
    if(duration>=20){
      const angle=hash%8*Math.PI/4+((hash&8)?-1:1)*Math.max(0,time)*2*Math.PI/DEPTH_ORBIT_SECONDS;
      const x=Math.cos(angle),y=Math.sin(angle),scale=fitBase(.08*rate);
      return {x:x*.6*rate,y:y*.13*rate,zoom:Math.max(1,scale*(1+.04*rate*Math.sin(angle+Math.PI/4))),panX:x*.06*rate/scale,panY:y*.004*rate/scale,panRangeX:.06*rate/scale};
    }
    const p=Math.max(0,Math.min(1,time/Math.max(.001,duration)));
    const direction=(hash&8)?-1:1;
    const x=direction*(2*p-1)*rate;
    // A shot starts mid-move at a steady cinematic pace, including short song
    // cuts. Travel is in screen fractions, independent of the portrait's crop.
    const travel=Math.min(.12,Math.max(.018,duration*.018))*rate;
    const change=Math.min(.08,Math.max(.012,duration*.012))*rate,scale=fitBase(change);
    const zoomProgress=(hash&16)?1-p:p;
    return {x:x*.6,y:x*.08,zoom:Math.max(1,scale*(1+change*(zoomProgress-.5))),panX:direction*(p-.5)*travel/scale,panY:((hash&32)?-1:1)*(p-.5)*.006*rate/scale,panRangeX:travel/scale/2};
  }
  if(duration>=20){
    const angle=hash%8*Math.PI/4+((hash&8)?-1:1)*Math.max(0,time)*2*Math.PI/DEPTH_ORBIT_SECONDS;
    const x=Math.cos(angle),y=.68*Math.sin(angle);
    const zoom=framing.zoom??(1.0295+.0175*Math.sin(angle+Math.PI/4));
    return {x,y,zoom,panX:x*.007,panY:y*.007};
  }
  const directions=[[1,.55],[-1,.55],[1,-.55],[-1,-.55],[.55,1],[-.55,1],[.55,-1],[-.55,-1]];
  const [dx,dy]=directions[hash%directions.length];
  const p=Math.max(0,Math.min(1,time/Math.max(.001,duration)));
  // Every shot moves at a steady pace through the full safe depth camera range without slowing down at the end.
  const x=dx*(2*p-1),y=dy*(2*p-1);
  const zoom=framing.zoom??(1.012+.035*((hash&8)?1-p:p));
  return {x,y,zoom,panX:x*.007,panY:y*.007};
}
export interface StillMotion {zoom:number;panX:number;panY:number;}
export const STILL_MOTION_SECONDS=28;
/**
 * Slow camera for pictures without a depth map: a slightly enlarged frame glides sideways,
 * up and down, or breathes in scale. It never stops at an end, so a long vote keeps moving.
 * Pan is in fractions of the visible frame and always stays inside the enlargement.
 */
export function stillMotion(time:number,seed:string):StillMotion{
  let hash=2166136261;for(const letter of seed)hash=Math.imul(hash^letter.charCodeAt(0),16777619)>>>0;
  const angle=Math.max(0,time)*2*Math.PI/STILL_MOTION_SECONDS;
  // Shots start in the middle of the move, at its full speed.
  const main=((hash&16)?-1:1)*Math.sin(angle),side=((hash&32)?-1:1)*Math.sin(angle*.6);
  const [x,y,scale]=[[.022,.004,.006],[.004,.02,.006],[.005,.004,.03],[.014,.008,.016]][(hash>>>8)%4];
  const zoom=1.065+scale*(scale===.03?main:side);
  const limit=(1-1/zoom)/2,keep=(n:number)=>Math.max(-limit,Math.min(limit,n));
  return {zoom,panX:keep(x*(scale===.03?side:main)),panY:keep(y*(scale===.03?side:main))};
}
/** The same move for an ordinary element that already covers its box. */
export function stillTransform({zoom,panX,panY}:StillMotion):string{
  return `translate(${(-panX*zoom*100).toFixed(4)}%,${(-panY*zoom*100).toFixed(4)}%) scale(${zoom.toFixed(5)})`;
}
export interface ShipFlightPose { x:number; y:number; zoom:number; panX:number; panY:number; }
/** Multi-plane flight: stars/space drift past while the Ark holds steady. */
export function shipFlightMotion({time,duration}:Pick<DepthMotion,'time'|'duration'>):{bg:ShipFlightPose;fg:ShipFlightPose}{
  const p=duration>=20?(Math.max(0,time)%DEPTH_ORBIT_SECONDS)/DEPTH_ORBIT_SECONDS:Math.max(0,Math.min(1,time/Math.max(.001,duration)));
  const drift=Math.sin(p*Math.PI*2);
  return {
    bg:{x:.35*drift,y:.18*Math.cos(p*Math.PI),zoom:1.02,panX:.025-.11*p,panY:-.002*(p-.5)},
    fg:{x:0,y:0,zoom:1.12,panX:.045,panY:.055},
  };
}
