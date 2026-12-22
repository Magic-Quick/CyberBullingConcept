export type DepthOffReason=''|'manual'|'software'|'slow';
/** `?depth=1` keeps the relief whatever the speed, `?depth=0` never starts it. The first address that says so wins. */
export function depthOverride(...addresses:(string|undefined)[]):boolean|undefined{
  for(const address of addresses){
    const value=new URLSearchParams(address??'').get('depth');
    if(value==='1'||value==='on')return true;
    if(value==='0'||value==='off')return false;
  }
  return undefined;
}
/** The film usually plays inside the game's frame, so testers may put the parameter on the outer page. */
export function pageDepthOverride():boolean|undefined{
  let outer:string|undefined,top:string|undefined;
  try{if(window.parent!==window)outer=window.parent.location.search;}catch{/* Another site's page: its address is private. */}
  try{if(window.top&&window.top!==window&&window.top!==window.parent)top=window.top.location.search;}catch{/* Another site's top page: its address is private. */}
  return depthOverride(window.location.search,outer,top);
}
export function softwareRenderer(name:string):boolean{
  return /swiftshader|llvmpipe|softpipe|software|basic render|\bwarp\b/i.test(name);
}

/** Time of drawn relief that is enough to judge the computer. */
const WINDOW_MS=1500;
const MIN_FRAMES=4;
/** The first frames after a pause or cut also pay for uploads and shader compilation. */
const WARMUP_FRAMES=2;
/** Longer gaps are a hidden tab, a sleeping laptop or a dialog, not drawing speed. */
const BREAK_MS=2000;
const SLOW_MS=25;

/**
 * One-way switch: relief may turn off during a visit but never comes back by itself,
 * so a computer on the edge cannot blink between the two pictures.
 * The median ignores single hitches (a decode, a long task) on a healthy video card.
 */
export class DepthPolicy{
  private off:DepthOffReason='';
  private frames:number[]=[];
  private total=0;
  private skip=WARMUP_FRAMES;
  private idle:number[]=[];
  constructor(readonly override?:boolean){if(override===false)this.off='manual';}
  get enabled():boolean{return !this.off;}
  get reason():DepthOffReason{return this.off;}
  get forced():boolean{return this.override===true;}
  turnOff(reason:DepthOffReason):void{if(!this.off&&!this.forced)this.off=reason;}
  renderer(name:string):void{if(softwareRenderer(name))this.turnOff('software');}
  /** Frames before the film starts show the screen's own pace: a 30 Hz television is not a slow computer. */
  observeIdle(ms:number):void{if(ms>0&&ms<BREAK_MS&&this.idle.length<120)this.idle.push(ms);}
  private limit():number{
    if(this.idle.length<20)return SLOW_MS;
    const pace=[...this.idle].sort((a,b)=>a-b)[Math.floor(this.idle.length/4)];
    return Math.max(SLOW_MS,Math.min(pace,34)*1.5);
  }
  /** Interval between two consecutive frames that both drew relief. */
  frame(ms:number):void{
    if(this.off||this.forced)return;
    if(ms<=0)return;
    if(ms>BREAK_MS){this.rest();return;}
    if(this.skip>0){this.skip--;return;}
    this.frames.push(ms);this.total+=ms;
    while(this.frames.length>MIN_FRAMES&&this.total-this.frames[0]>=WINDOW_MS)this.total-=this.frames.shift()!;
    if(this.total<WINDOW_MS||this.frames.length<MIN_FRAMES)return;
    const middle=[...this.frames].sort((a,b)=>a-b)[Math.floor(this.frames.length/2)];
    if(middle>this.limit())this.turnOff('slow');
  }
  /** Nothing was drawn: pause, hidden tab, loading. The next measurement starts over. */
  rest():void{if(this.frames.length||this.skip!==WARMUP_FRAMES){this.frames=[];this.total=0;this.skip=WARMUP_FRAMES;}}
}
