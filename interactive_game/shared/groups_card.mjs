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
  border-radius:2.1vw; opacity:.82; transition:opacity .35s,box-shadow .35s;
  background:linear-gradient(120deg,#43faff,#476aff 42%,#f554ff 80%,#60dbff);
  background-size:125% 125%; animation:pb-rim 8s ease-in-out infinite alternate;
}
.pb-groups section::before {
  content:""; position:absolute; inset:max(1px,.16vw); border-radius:1.95vw;
  background:linear-gradient(125deg,#042039 0%,#080d20 26%,#09091a 68%,#21102e);
  z-index:-1;
}
.pb-groups section[data-current] {
  opacity:1; animation-duration:3.5s;
  box-shadow:-.22vw 0 .85vw #0deaff88,.22vw 0 .85vw #ee41ff88;
}
.pb-groups section[data-current]::before {inset:max(2px,.34vw)}
.pb-groups section[data-current]::after {
  content:""; position:absolute; width:18%; height:.36vw; top:0; left:4%;
  background:linear-gradient(90deg,transparent,#fff,transparent); border-radius:100%;
  filter:drop-shadow(0 0 .45vw #fff); animation:pb-glint 3s ease-in-out infinite alternate;
}
@keyframes pb-rim {to {background-position:100% 100%}}
@keyframes pb-glint {to {left:78%}}
.pb-groups header {display:flex; gap:.5em; justify-content:space-between; align-items:start;
  font-size:1.16em; font-weight:700; overflow-wrap:anywhere; min-width:0}
.pb-groups header b {flex:none; margin-right:.45em; font-size:.91em; font-weight:600; color:#e7e6ff}
.pb-groups strong {display:block; min-height:2em; font-size:.94em; padding:.32em 0;
  color:#c9aeff; font-weight:600; overflow-wrap:anywhere}
.pb-groups [data-current] strong {color:#50faff}
.pb-groups .pb-window {position:relative; overflow:hidden; min-height:0; border-top:1px solid #829ddb66; padding-top:.35em}
.pb-groups .pb-scroll {height:100%; overflow:hidden; padding-right:.36em}
.pb-groups .pb-list {margin:0; padding:0; list-style:none}
.pb-groups li {padding:.27em 0; overflow-wrap:anywhere}
.pb-groups .pb-track {position:absolute; top:.6em; bottom:.18em; right:0; width:max(2px,.28vw); border-radius:5px; background:#a78bea42}
.pb-groups .pb-thumb {display:block; background:#ce97ff; border-radius:inherit; box-shadow:0 0 .45em #bc63ff77}
.pb-groups [data-current] .pb-thumb {background:#64ecff; box-shadow:0 0 .45em #00d9ff99}
.pb-groups .pb-flow {mask-image:linear-gradient(transparent,#000 .4em,#000 calc(100% - .4em),transparent)}
.pb-group-caption {flex:none; max-width:94%; padding:.22em .75em; margin-bottom:1.7vh;
  font:600 min(1.95vw,3.45vh)/1.22 Inter,"Segoe UI",Arial,sans-serif; white-space:pre-line;
  background:#040912de; color:white; border:1px solid #38aeff55; border-radius:.57em}
.pb-group-caption:empty {display:none}
@media (prefers-reduced-motion:reduce) {
  .pb-groups section,.pb-groups section[data-current]::after {animation:none; transition:none}
}
`;

export function drawGroups({card,stage,add}, {groups}) {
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
  const started=win.performance.now();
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
  const watch=new win.ResizeObserver(fit);
  for(const {viewport,list} of columns.values()) {
    watch.observe(viewport);
    watch.observe(list);
  }
  return {
    speakAbout(id) {
      for (const [key,{box}] of columns) box.toggleAttribute('data-current',key===id);
    },
    name(id,text) {
      const column=columns.get(id);
      if(column) column.nickname.textContent=text;
    },
    say(text) { if(caption.textContent!==text) caption.textContent=text; },
    remaining() { return Math.max(0,firstPass-(win.performance.now()-started)); },
    close() {
      watch.disconnect();
      for (const col of columns.values()) {
        col.motion?.cancel();
        col.indicator?.cancel();
      }
    },
  };
}
