import type { Project } from './model';
import { clipRange } from './timeline';

interface Line { start:number; end:number; text:string; first:boolean; row?:HTMLElement; y:number }

const STEP=.1, SPREAD=1.6;
const smooth=(from:number,to:number,t:number)=>{const x=Math.max(0,Math.min(1,(t-from)/(to-from)));return x*x*(3-2*x);};
const UPCOMING=[255,255,255], SUNG=[255,190,38], PAST=[185,181,198];

/**
 * The lyrics beside the singing Lord, in the font and gold of the Oscar interface. The sheet crawls without steps.
 * Every value is a function of film time, so pause, scrub and replay need no state.
 */
export class ConcertLyrics {
  readonly element=document.createElement('div');
  private sheet=document.createElement('div');
  private lines:Line[]=[];
  private path:number[]=[];
  private signature='';
  private size='';

  constructor(){
    this.element.className='concert-lyrics';this.element.hidden=true;
    this.element.setAttribute('role','region');this.element.setAttribute('aria-label','Текст песни');
    this.sheet.className='concert-lyrics-sheet';
    const view=document.createElement('div');view.className='concert-lyrics-view';view.append(this.sheet);
    this.element.append(view);
  }
  hide():void{this.element.hidden=true;}

  render(project:Project,sceneId:string,time:number,visible:boolean):void{
    if(!visible){this.hide();return;}
    this.element.hidden=false;
    this.read(project,sceneId);
    if(!this.lines.length){this.hide();return;}
    const {clientWidth:w,clientHeight:h}=this.element,size=w+':'+h;
    if(!w||!h)return;
    if(size!==this.size){this.size=size;this.measure(h);}
    const at=Math.max(0,Math.min(this.path.length-1,time/STEP)),i=Math.floor(at),next=this.path[i+1]??this.path[i];
    const y=this.path[i]+(next-this.path[i])*(at-i);
    this.sheet.style.transform=`translate3d(0,${(h*.42-y).toFixed(2)}px,0)`;
    // The picture opens clean; the text comes in just before the first line and leaves after the last.
    const first=this.lines[0].start,last=this.lines[this.lines.length-1].end;
    this.element.style.opacity=String(smooth(Math.max(0,first-1.6),first-.2,time)*(1-smooth(last+.6,last+2.4,time)));
    for(const line of this.lines){
      const sung=smooth(line.start-.45,line.start+.2,time),past=smooth(line.end-.15,line.end+.7,time);
      const c=UPCOMING.map((v,k)=>Math.round(v+(SUNG[k]-v)*sung+(PAST[k]-SUNG[k])*past));
      const style=line.row!.style;
      style.color=`rgb(${c})`;style.opacity=(.74+.26*sung-.58*past).toFixed(3);
      style.textShadow=`0 0 .8em rgba(255,116,0,${(.55*sung*(1-past)).toFixed(3)})`;
    }
  }

  private read(project:Project,sceneId:string):void{
    const clips=project.clips.filter(c=>c.sceneId===sceneId&&c.kind==='subtitle'&&c.enabled!==false&&c.text);
    const signature=sceneId+JSON.stringify(clips.map(c=>[c.label,c.text,c.start,c.duration,c.end]));
    if(signature===this.signature)return;
    this.signature=signature;this.size='';
    let label:string|undefined;
    this.lines=clips.map(c=>({c,r:clipRange(project,c)})).filter(x=>x.r).sort((a,b)=>a.r!.start-b.r!.start).map(({c,r})=>{
      const first=c.label!==label;label=c.label;
      return {start:r!.start,end:r!.end,text:c.text!,first,y:0};
    });
    this.sheet.replaceChildren(...this.lines.map(line=>{
      const row=document.createElement('p');row.textContent=line.text;
      row.classList.toggle('stanza',line.first);
      line.row=row;return row;
    }));
  }

  /** Where the sheet stands at every tenth of a second: through the middle of each line, with all corners rounded off. */
  private measure(height:number):void{
    for(const line of this.lines)line.y=line.row!.offsetTop+line.row!.offsetHeight/2;
    const lines=this.lines,last=lines[lines.length-1];
    const points=[[lines[0].start-6,lines[0].y-height*.3],...lines.map(l=>[(l.start+l.end)/2,l.y]),[last.end+6,last.y+height*.25]];
    const raw=(t:number)=>{
      if(t<=points[0][0])return points[0][1];
      const i=points.findIndex(p=>p[0]>t);
      if(i<0)return points[points.length-1][1];
      const [a,ya]=points[i-1],[b,yb]=points[i];
      return ya+(yb-ya)*(t-a)/(b-a);
    };
    const reach=Math.round(SPREAD*2/STEP),weights=Array.from({length:reach*2+1},(_,i)=>Math.exp(-.5*((i-reach)*STEP/SPREAD*1.6)**2));
    const sum=weights.reduce((a,b)=>a+b),count=Math.ceil((last.end+8)/STEP);
    this.path=Array.from({length:count},(_,i)=>weights.reduce((acc,w,k)=>acc+w*raw((i+k-reach)*STEP),0)/sum);
  }
}
