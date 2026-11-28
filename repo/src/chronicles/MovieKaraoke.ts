import { Application } from 'pixi.js';
import { Subtitles } from '../Subtitles';
import type { SubtitleCue } from '../storyData';
import type { Project } from './model';
import { clipRange } from './timeline';

/** V1's actual karaoke renderer, using the editable song clips and project clock. */
export class MovieKaraoke {
  readonly element=document.createElement('div');
  private subtitles=new Subtitles();
  private signature='';
  private size='';
  private last=performance.now();
  private cues:SubtitleCue[]=[];

  static async create():Promise<MovieKaraoke>{
    await document.fonts.load('20px "Share Tech Mono"');
    const app=new Application();
    await app.init({backgroundAlpha:0,antialias:true,autoDensity:true,autoStart:false,resolution:Math.min(devicePixelRatio||1,2)});
    return new MovieKaraoke(app);
  }
  private constructor(private app:Application){
    this.element.className='chronicles-karaoke';this.element.hidden=true;
    this.element.setAttribute('role','region');
    this.element.append(app.canvas);app.stage.addChild(this.subtitles);
    this.subtitles.eventMode='none';
  }
  hide():void{this.element.hidden=true;this.last=performance.now();}
  render(project:Project,sceneId:string,time:number,playing:boolean,visible:boolean,bottomOffset:number,seek:boolean):void{
    if(!visible){this.hide();return;}
    const now=performance.now(),dt=Math.min(.1,Math.max(0,(now-this.last)/1000));this.last=now;
    this.element.hidden=false;
    const rect=this.element.getBoundingClientRect(),size=rect.width+':'+rect.height;
    if(rect.width<=0||rect.height<=0)return;
    if(size!==this.size){this.size=size;this.app.renderer.resize(rect.width,rect.height);this.subtitles.resize(rect.width,rect.height);}
    const cues=project.clips.filter(c=>c.sceneId===sceneId&&c.kind==='subtitle'&&c.enabled!==false&&!project.tracks.find(t=>t.id===c.trackId)?.hidden)
      .map<SubtitleCue|undefined>(c=>{const r=clipRange(project,c);return r?{start:r.start,end:r.end,text:c.text??'',stanzaBreak:true}:undefined;})
      .filter((c):c is SubtitleCue=>Boolean(c)).sort((a,b)=>a.start-b.start);
    const signature=JSON.stringify(cues),changed=signature!==this.signature;
    if(changed){this.signature=signature;this.cues=cues;this.subtitles.setCues(cues,true,true,'','act_7_song');}
    this.subtitles.setBottomOffset(bottomOffset);
    this.subtitles.syncToTime(time,playing);
    this.subtitles.update(seek||changed?1:playing?dt:0);
    const index=this.subtitles.currentCueIndex;
    this.element.dataset.cueIndex=String(index);
    this.element.setAttribute('aria-label',this.cues[index]?.text??'Караоке');
    this.app.renderer.render(this.app.stage);
  }
  destroy():void{this.app.destroy(true,{children:true});this.element.remove();}
}
