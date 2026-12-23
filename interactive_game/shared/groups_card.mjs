// The results live inside the film iframe. Keep their styles scoped to the dialog.
const styles = `
.pb-groups {
  box-sizing:border-box; display:grid; height:100%; min-height:0;
  grid-template-rows:auto auto 1fr; grid-template-columns:repeat(3,minmax(0,1fr));
  column-gap:1.55vw; padding:3.3vh 2.5vw;
  font:400 min(2.12vw,3.8vh)/1.2 Inter,"Segoe UI",Arial,sans-serif;
  text-align:left; color:#f6f7ff;
}
.pb-groups * {box-sizing:border-box}
.pb-groups section {
  position:relative; isolation:isolate; display:grid; grid-template-rows:subgrid;
  grid-row:1/4; min-width:0; min-height:0; padding:4.7vh 1.8vw 2.8vh;
  border-radius:2.1vw;
  background:linear-gradient(120deg,#43faff,#476aff 42%,#f554ff 80%,#60dbff);
  background-size:125% 125%; animation:pb-rim 8s ease-in-out infinite alternate;
}
.pb-groups section::before {
  content:""; position:absolute; inset:max(1px,.16vw); border-radius:1.95vw;
  background:linear-gradient(125deg,#042039 0%,#080d20 26%,#09091a 68%,#21102e);
  z-index:-1;
}
@keyframes pb-rim {to {background-position:100% 100%}}
.pb-groups header {display:flex; gap:.5em; justify-content:space-between; align-items:start;
  font-size:1.16em; font-weight:700; overflow-wrap:anywhere; min-width:0}
.pb-groups header b {flex:none; margin-right:.45em; font-size:.91em; font-weight:600; color:#e7e6ff}
.pb-groups strong {display:block; min-height:2em; font-size:.94em; padding:.32em 0;
  color:#c9aeff; font-weight:600; overflow-wrap:anywhere}
.pb-groups .pb-window {position:relative; overflow:hidden; min-height:0; border-top:1px solid #829ddb66; padding-top:.35em}
.pb-groups .pb-scroll {height:100%; overflow:hidden; padding-right:.36em}
.pb-groups .pb-list {margin:0; padding:0; list-style:none}
.pb-groups li {padding:.27em 0; overflow-wrap:anywhere}
.pb-groups .pb-track {position:absolute; top:.6em; bottom:.18em; right:0; width:max(2px,.28vw); border-radius:5px; background:#a78bea42}
.pb-groups .pb-thumb {display:block; background:#ce97ff; border-radius:inherit; box-shadow:0 0 .45em #bc63ff77}
.pb-groups .pb-flow {mask-image:linear-gradient(transparent,#000 .4em,#000 calc(100% - .4em),transparent)}
.pb-group-caption {flex:none; max-width:94%; padding:.22em .75em; margin-bottom:1.7vh;
  font:600 min(1.95vw,3.45vh)/1.22 Inter,"Segoe UI",Arial,sans-serif; white-space:pre-line;
  background:#040912de; color:white; border:1px solid #38aeff55; border-radius:.57em}
.pb-group-caption:empty {display:none}
/* One group at a time: the lord on the left, the names pass on the right like film credits. */
.pb-talk {position:absolute; inset:0; overflow:hidden; text-align:left; color:#f6f7ff;
  font:400 min(2.5vw,4.4vh)/1.2 Inter,"Segoe UI",Arial,sans-serif}
.pb-talk * {box-sizing:border-box}
.pb-talk .pb-lord {position:absolute; inset:0 auto 0 0; width:50%; height:100%; object-fit:cover; object-position:47% 50%;
  mask-image:linear-gradient(90deg,#000 80%,transparent)}
.pb-talk .pb-joke {position:absolute; left:2.5%; bottom:5vh; width:43%; margin:0; padding:.6em .8em;
  font-size:1.05em; font-weight:650; line-height:1.25; text-wrap:pretty; overflow-wrap:anywhere;
  background:#040912e6; border:1px solid #38aeff77; border-radius:.6em}
.pb-talk .pb-joke:empty {display:none}
.pb-talk .pb-credits {position:absolute; inset:6vh 8% 5vh 52%; display:flex; flex-direction:column; min-width:0}
.pb-talk .pb-choice {display:flex; gap:.6em; justify-content:space-between; align-items:baseline;
  font-size:1.2em; font-weight:700; overflow-wrap:anywhere}
.pb-talk .pb-choice b {flex:none; color:#e7e6ff}
.pb-talk .pb-nick {min-height:1.25em; margin:.15em 0 .35em; font-size:1.45em; font-weight:700; line-height:1.2;
  color:#50faff; overflow-wrap:anywhere}
.pb-talk .pb-roll {position:relative; flex:1; min-height:0; overflow:hidden; border-top:1px solid #829ddb66;
  mask-image:linear-gradient(transparent,#000 7%,#000 93%,transparent)}
.pb-talk .pb-roll ul {position:absolute; inset:0 0 auto; margin:0; padding:1.2em 0; list-style:none;
  display:grid; grid-template-columns:minmax(0,1fr); gap:.45em 1em; text-align:center; font-size:1.15em; font-weight:600}
.pb-talk .pb-roll ul.pb-many {grid-template-columns:repeat(2,minmax(0,1fr)); font-size:.95em}
.pb-talk .pb-roll li {overflow-wrap:anywhere}
@media (orientation:portrait) {
  .pb-talk {font-size:min(4.4vw,2.6vh)}
  .pb-talk .pb-lord {inset:0 0 auto; width:100%; height:46%; object-position:47% 20%; mask-image:linear-gradient(#000 80%,transparent)}
  .pb-talk .pb-joke {left:4%; width:92%; bottom:auto; top:32%}
  .pb-talk .pb-credits {inset:50% 4% 3%}
}
@media (prefers-reduced-motion:reduce) {
  .pb-groups section {animation:none}
}
`;

/** Seconds of names before the nickname and the joke: both are read, not heard. */
const LEAD=2.5;
/** Seconds the last names stand still before the next group. */
const TAIL=1.2;

export function drawGroups({card,stage,add}, {groups,lordUrl}) {
  const doc = card.ownerDocument;
  const win = doc.defaultView;
  const reduced = win.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const put = (parent,tag,text='',cls='') => {
    const el = doc.createElement(tag);
    el.className = cls;
    el.textContent = text;
    parent.append(el);
    return el;
  };
  put(card,'style',styles);
  card.setAttribute('aria-label','Результаты опроса');
  stage.style.gap='0';
  const talk=put(stage,'div','','pb-talk');
  talk.hidden=true;
  if(lordUrl) {
    const lord=put(talk,'img','','pb-lord');
    lord.alt='';
    lord.src=lordUrl;
  }
  const joke=put(talk,'p','','pb-joke');
  joke.setAttribute('aria-live','polite');
  const credits=put(talk,'div','','pb-credits');
  const board = add('div','','flex:1 1 0;align-self:stretch');
  board.className='pb-groups';
  board.style.gridTemplateColumns='repeat('+groups.length+',minmax(0,1fr))';
  const columns = new Map(groups.map(g=>{
    const box=put(board,'section');
    box.dataset.group=g.id;
    const header=put(box,'header');
    put(header,'span',g.id+'. '+g.label);
    put(header,'b',String(g.names.length)).setAttribute('aria-label','Участников: '+g.names.length);
    const nickname=put(box,'strong');
    const frame=put(box,'div','','pb-window');
    const viewport=put(frame,'div','','pb-scroll');
    const list=put(viewport,'ul','','pb-list');
    for (const name of g.names) put(list,'li',name);
    const track=put(frame,'div','','pb-track');
    track.setAttribute('aria-hidden','true');
    track.hidden=true;
    const thumb=put(track,'span','','pb-thumb');
    return [g.id,{box,nickname,viewport,list,track,thumb}];
  }));
  const caption=add('div','','');
  caption.className='pb-group-caption';
  caption.setAttribute('aria-live','polite');

  // Travel from the bottom to the top so new names enter from above.
  // Leave both ends still long enough to read. Reflow without restarting on subtitle changes.
  let started=win.performance.now();
  let firstPass=0;
  function fit() {
    for (const col of columns.values()) {
      const {viewport,list,track,thumb}=col;
      const height=viewport.clientHeight, full=list.offsetHeight;
      if (!height || col.size===height+':'+full) continue;
      col.size=height+':'+full;
      col.motion?.cancel();
      col.indicator?.cancel();
      const distance=full-height;
      track.hidden=distance<=1;
      viewport.classList.toggle('pb-flow',!track.hidden);
      if (track.hidden) continue;
      const pause=1350;
      const travel=Math.max(2000, distance/height*4000);
      const duration=travel+2*pause;
      firstPass=Math.max(firstPass,duration);
      const options={duration,iterations:Infinity,delay:-(win.performance.now()-started),
        direction:'alternate',easing:'linear'};
      const frames=amount=>[0,pause/duration,1-pause/duration,1].map((offset,i)=>({
        offset,easing:reduced && i===1?'steps('+Math.ceil(full/height)+',end)':'linear',transform:'translateY('+(i<2?amount:0)+'px)'
      }));
      thumb.style.height=(100*height/full)+'%';
      col.motion=list.animate(frames(-distance),options);
      col.indicator=thumb.animate(frames(track.clientHeight-thumb.offsetHeight),options);
    }
  }
  let current=null, roll=null, paused=false, said='';
  // The names come from below. A short list stops in the middle, a long one on its last names.
  // A resize keeps the time already passed, so the film's schedule holds.
  function fitRoll() {
    if(!roll) return;
    const {window:frame,list}=roll;
    const height=frame.clientHeight, full=list.offsetHeight;
    if(!height || roll.size===height+':'+full) return;
    roll.size=height+':'+full;
    const end=full<=height ? (height-full)/2 : height-full;
    roll.seconds??=full<=height ? 2 : Math.min(18,Math.max(5,(full+height*.2)/(height*.2)));
    const at=roll.motion?.currentTime ?? 0;
    roll.motion?.cancel();
    const start=reduced ? Math.max(0,end) : height*.85;
    roll.motion=list.animate([{transform:'translateY('+start+'px)'},{transform:'translateY('+end+'px)'}],{
      duration:roll.seconds*1000, fill:'both',
      easing:reduced ? 'steps('+Math.max(1,Math.ceil(full/height))+',end)' : full<=height ? 'ease-out' : 'linear'});
    roll.motion.currentTime=at;
    if(paused) roll.motion.pause();
  }
  const watch=new win.ResizeObserver(()=>{fit();fitRoll();});
  for(const {viewport,list} of columns.values()) {
    watch.observe(viewport);
    watch.observe(list);
  }
  return {
    /** The next group comes on: its answer and names. Returns the seconds before the joke. */
    show(id) {
      const g=groups.find(g=>g.id===id);
      if(roll) { roll.motion?.cancel(); watch.unobserve(roll.window); watch.unobserve(roll.list); }
      current=id;
      talk.hidden=false;
      board.style.display=caption.style.display='none';
      joke.textContent=said='';
      credits.replaceChildren();
      const choice=put(credits,'div','','pb-choice');
      put(choice,'span',g.label);
      put(choice,'b',String(g.names.length)).setAttribute('aria-label','Участников: '+g.names.length);
      const nick=put(credits,'div','','pb-nick');
      const frame=put(credits,'div','','pb-roll');
      const list=put(frame,'ul','',g.names.length>14?'pb-many':'');
      for(const name of g.names) put(list,'li',name);
      roll={window:frame,list,nick};
      watch.observe(frame);
      watch.observe(list);
      fitRoll();
      return LEAD;
    },
    name(id,text) {
      const column=columns.get(id);
      if(column) column.nickname.textContent=text;
      if(id===current) roll.nick.textContent=text;
    },
    // The film clears its subtitle between lines; the joke stays until its group leaves.
    // A subtitle breaks long sentences in parts: here the end joins its beginning.
    say(text) {
      if(!text || text===said) return;
      said=text;
      const line=text.replace(/\s+/g,' ').trim(), before=joke.textContent;
      joke.textContent=before && !/[.!?…][»”"]?$/.test(before) ? before+' '+line : line;
    },
    /** Seconds until every name of the group has been on the screen. */
    rest() {
      return roll ? Math.max(0,(roll.seconds??0)-(roll.motion?.currentTime??0)/1000)+TAIL : 0;
    },
    pause(value) {
      if(value===paused) return;
      paused=value;
      const {motion}=roll??{};
      if(motion && motion.playState!=='finished') value ? motion.pause() : motion.play();
    },
    /** All the groups side by side, with the award. */
    summary(text) {
      current=null;
      talk.hidden=true;
      board.style.display=caption.style.display='';
      caption.textContent=text;
      started=win.performance.now();
      fit();
    },
    remaining() { return Math.max(0,firstPass-(win.performance.now()-started)); },
    close() {
      watch.disconnect();
      roll?.motion?.cancel();
      for (const col of columns.values()) {
        col.motion?.cancel();
        col.indicator?.cancel();
      }
    },
  };
}
