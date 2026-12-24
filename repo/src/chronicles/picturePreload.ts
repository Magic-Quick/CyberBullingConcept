import type { Clip, Project } from './model';

/** Scenes in the order the viewer meets them: a stop is its handoff, game and room. */
export function sceneOrder(project:Project):string[]{
  const order:string[]=[];
  for(const route of project.sequence){
    if(route.kind==='scene'){order.push(route.sceneId);continue;}
    const stop=project.stops.find(s=>s.id===route.stopId);
    if(stop)order.push(stop.handoffSceneId,stop.gameSceneId,...stop.roomSceneId?[stop.roomSceneId]:[]);
  }
  return [...new Set(order)];
}
/** The next clips on the timeline, nearest first, one per file. Nothing here decides when a clip is played. */
function upcoming(kinds:Clip['kind'][],project:Project,sceneId:string,after:number,urlOf:(clip:Clip)=>string|undefined,startOf:(clip:Clip)=>number|undefined,limit:number,skip?:string):Clip[]{
  let order=sceneOrder(project),index=order.indexOf(sceneId);
  if(index<0){order=project.scenes.map(s=>s.id);index=order.indexOf(sceneId);}
  if(index<0)return [];
  const seen=new Set(skip?[skip]:[]),result:Clip[]=[];
  for(const id of order.slice(index)){
    const clips=project.clips.filter(c=>kinds.includes(c.kind)&&c.enabled!==false&&c.assetId&&c.sceneId===id)
      .map(clip=>({clip,start:startOf(clip)??0})).filter(f=>id!==sceneId||f.start>after).sort((a,b)=>a.start-b.start);
    for(const {clip} of clips){
      const url=urlOf(clip);if(!url||seen.has(url))continue;
      seen.add(url);result.push(clip);if(result.length>=limit)return result;
    }
  }
  return result;
}
export const upcomingFrames=(project:Project,sceneId:string,after:number,urlOf:(clip:Clip)=>string|undefined,startOf:(clip:Clip)=>number|undefined,limit=5,skip?:string):Clip[]=>
  upcoming(['frame'],project,sceneId,after,urlOf,startOf,limit,skip);
/** Lines and effects only: the film waits for a line, but not for its long music loops. */
export const upcomingSounds=(project:Project,sceneId:string,after:number,urlOf:(clip:Clip)=>string|undefined,startOf:(clip:Clip)=>number|undefined,limit=8):Clip[]=>
  upcoming(['voice','sfx'],project,sceneId,after,urlOf,startOf,limit);

interface Entry{image:HTMLImageElement;promise:Promise<HTMLImageElement>;done:boolean;dropped:boolean;}
const RETRIES=3;
/**
 * Downloads and decodes pictures ahead of the cut, whether the relief is drawn or not.
 * It never touches the screen: the owner shows a picture when the film says so.
 */
export class PicturePreloader{
  private entries=new Map<string,Entry>();
  private current:string[]=[];
  private ahead:string[]=[];
  private waiting:(()=>void)[]=[];
  private closed=false;
  constructor(private create:()=>HTMLImageElement=()=>new Image(),private parallel=1,private keep=12,private retryMs=1000){}
  /** The decoded picture, if it can be shown this very frame. */
  ready(url:string):HTMLImageElement|undefined{const entry=this.entries.get(url);return entry?.done?entry.image:undefined;}
  load(url:string):Promise<HTMLImageElement>{return (this.entries.get(url)??this.start(url,true)).promise;}
  /**
   * Pixels for a GPU texture, unpacked away from the main thread. Uploading the <img> itself
   * unpacks it on the spot and stops the film for about 50 ms, longer on a weak processor.
   * The file comes from the browser cache: `load` has just put it there.
   */
  async pixels(url:string):Promise<HTMLImageElement|ImageBitmap>{
    const image=await this.load(url);
    try{return await createImageBitmap(await (await fetch(url,{cache:'force-cache'})).blob(),{premultiplyAlpha:'none'});}
    catch{return image;}
  }
  /** Files of the picture on screen, then of the next ones. Downloads that left the plan are stopped to free a slow line. */
  plan(current:string[],ahead:string[]):void{
    this.current=current;this.ahead=ahead.filter(url=>!current.includes(url));
    for(const [url,entry] of this.entries)if(!entry.done&&!this.planned(url))this.drop(url,entry);
    for(const url of current)void this.load(url).catch(()=>{});
    this.pump();
  }
  private planned(url:string):boolean{return this.current.includes(url)||this.ahead.includes(url);}
  private get active():number{let n=0;for(const entry of this.entries.values())if(!entry.done)n++;return n;}
  /** Resolves when pictures leave the line free for heavier files. */
  idle():Promise<void>{return this.closed||!this.active?Promise.resolve():new Promise(done=>this.waiting.push(done));}
  private pump():void{
    if(this.closed)return;
    // One file at a time, nearest first: sharing a slow line would delay the very next cut.
    if(!this.current.some(url=>this.entries.get(url)?.done===false))
      for(const url of this.ahead){if(this.active>=this.parallel)break;if(!this.entries.has(url))this.start(url,false);}
    if(!this.active)for(const done of this.waiting.splice(0))done();
  }
  private start(url:string,urgent:boolean):Entry{
    const image=this.create();image.decoding='async';image.fetchPriority=urgent?'high':'auto';
    const entry:Entry={image,done:false,dropped:false,promise:undefined as unknown as Promise<HTMLImageElement>};
    const attempt=async(left:number):Promise<HTMLImageElement>=>{
      image.src=url;
      try{await image.decode();}
      catch(error){
        if(entry.dropped)throw new Error('Picture is no longer needed: '+url);
        // Some browsers refuse decode() for a picture they can draw.
        if(!(image.complete&&image.naturalWidth>0)){
          if(left<=0)throw error;
          await new Promise(done=>setTimeout(done,this.retryMs));
          if(entry.dropped)throw new Error('Picture is no longer needed: '+url);
          image.removeAttribute('src');
          return attempt(left-1);
        }
      }
      return image;
    };
    this.entries.set(url,entry);
    entry.promise=attempt(RETRIES).then(result=>{entry.done=true;this.prune();this.pump();return result;},error=>{
      if(this.entries.get(url)===entry)this.entries.delete(url);
      // A broken file must not be requested again and again by the same plan.
      this.ahead=this.ahead.filter(item=>item!==url);this.pump();throw error;
    });
    entry.promise.catch(()=>{});
    return entry;
  }
  private drop(url:string,entry:Entry):void{entry.dropped=true;this.entries.delete(url);entry.image.removeAttribute('src');}
  private prune():void{
    for(const [url,entry] of this.entries){
      if(this.entries.size<=this.keep)return;
      if(entry.done&&!this.planned(url))this.entries.delete(url);
    }
  }
  destroy():void{this.closed=true;for(const [url,entry] of [...this.entries])if(!entry.done)this.drop(url,entry);this.entries.clear();for(const done of this.waiting.splice(0))done();}
}
