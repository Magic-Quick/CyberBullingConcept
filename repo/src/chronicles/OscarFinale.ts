import { getImageUrl } from '../assetsManager';
import { SFX } from '../SoundEffects';

interface ResultRow { topic:string; choice:string; share:string; votes:string }
interface Report { count:number; rows:ResultRow[]; comment:string }

// The layer follows film time, including pause, scrub and replay. No timers run in the background.
export class OscarFinale {
  private layer = document.createElement('section');
  private last = '';
  private signalled = false;

  constructor(stage:HTMLElement) {
    this.layer.className = 'oscar-finale';
    this.layer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:13;container-type:size;color:#fff;text-align:center;font-family:Onest,Arial,sans-serif;overflow:hidden';
    this.layer.hidden=true;
    stage.append(this.layer);
  }

  private add(text:string,css:string,parent=this.layer){
    const el=document.createElement('div');
    el.style.cssText=css;
    el.textContent=text;
    parent.append(el);
    return el;
  }

  private page(heading:string) {
    const body=this.add('', 'position:absolute;inset:5% 7% 22%;display:flex;flex-direction:column;justify-content:center;align-items:center;gap:2.1cqh');
    this.add(heading,'font-size:3cqh;letter-spacing:.15em;color:#ffce81;font-weight:700;text-transform:uppercase',body);
    return body;
  }

  render(scene:string,time:number,playing:boolean) {
    if(scene!=='NY-POST'||time<2)this.signalled=false;
    if(scene==='NY-POST'&&playing&&time>=2&&time<2.6&&!this.signalled){
      this.signalled=true;
      SFX.playNotification();
    }
    const report=scene==='NY-PORTRAIT' ? document.documentElement.dataset.oscarPortrait : '';
    const phase=scene==='NY-PORTRAIT' ? (time<2?'':time<16?'report':'summary')
      :scene==='NY-CREDITS' ? (time<7?'crew':time<14?'cast':'logo')
      :scene==='NY-POST' ? (time>=2&&time<12?'notice':'black') : '';
    const key=phase+(report||'');
    if(this.last===key)return;
    this.last=key;
    this.layer.replaceChildren();
    this.layer.hidden=!phase;
    if(!phase)return;
    this.layer.style.background=phase==='notice'||phase==='black'?'black':'linear-gradient(125deg,#070e19f5,#13122bea 58%,#070d17fa)';
    if(phase==='black')return;
    if(phase==='notice'){
      const body=this.page('Slack  ·  Календарь');
      this.add('Новое приглашение','font-size:5.5cqh;font-weight:600',body);
      return;
    }
    if(phase==='report'||phase==='summary'){
      const data:Report=report?JSON.parse(report):{count:0,rows:[],comment:'Нет данных голосования. Откроем рабочую переписку.'};
      const body=this.page('Playbox  ·  Опросов с ответами — '+data.count);
      if(phase==='summary'||!data.rows.length){
        this.add(data.comment,'font-size:4.7cqh;line-height:1.28;max-width:85%;text-wrap:balance',body);
        return;
      }
      const table=this.add('','width:100%;display:grid;grid-template-columns:30fr 48fr 22fr;align-items:center;text-align:left;gap:1.3cqh 1.5cqw;font-size:3cqh;line-height:1.08',body);
      for(const row of data.rows){
        this.add(row.topic,'color:#c4cce1',table);
        this.add(row.choice,'font-weight:600;overflow-wrap:anywhere',table);
        this.add(row.share+' · '+row.votes,'color:#ffce81;text-align:right;font-size:2.6cqh',table);
      }
      while(table.scrollHeight>this.layer.clientHeight*.58 && parseFloat(table.style.fontSize)>1.8)
        table.style.fontSize=(parseFloat(table.style.fontSize)-.15)+'cqh';
      return;
    }
    const body=this.page('Новогодний Оскар  ·  Playbox');
    body.style.bottom='5%';
    if(phase==='logo'){
      const logo=getImageUrl('playbox_real_logo');
      if(logo){
        const image=new Image();
        image.src=logo;image.alt='Playbox';
        image.style.cssText='max-width:48%;max-height:28cqh;object-fit:contain';
        body.append(image);
      }
      this.add('С Новым 2027 годом!','font-size:6cqh;font-weight:700',body);
      return;
    }
    const lines=phase==='crew' ? [['В главных ролях','Вся студия Playbox'],['Ведущие','Толя Щербаков и ИИ-Лорд'],['Авторы историй','Участники рабочего чата'],['Визуальные эффекты','Художники зала']]
      : [['В переписке и историях','Виктория Фесенко · Максим Мамусин'],['','Павел Самойленко · Ярослав Филимонов'],['','Lex Blackwood'],['Особая благодарность','Всем, кто подхватил чужую задачу']];
    for(const [role,name] of lines){
      if(role)this.add(role,'color:#c4cce1;font-size:3.1cqh;margin-top:1.5cqh',body);
      this.add(name,'font-weight:600;font-size:4.6cqh',body);
    }
  }
}
