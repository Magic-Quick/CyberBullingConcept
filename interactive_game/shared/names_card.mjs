// «Установлены виновники» and «Заслуги личного состава»: the author large, the supporters in columns.
const styles = `
.pb-names {flex:1 1 0; min-height:0; width:100%; overflow:hidden; display:grid; align-items:safe center;
  font:400 min(2.5vw,4.4vh)/1.25 Inter,"Segoe UI",Arial,sans-serif; color:#f6f7ff}
.pb-names.pb-flow {align-items:start; mask-image:linear-gradient(transparent,#000 5%,#000 92%,transparent)}
.pb-names > div {display:grid; gap:1.1em; padding:.5em 0; min-width:0}
.pb-names p {margin:0; overflow-wrap:anywhere; text-wrap:balance}
.pb-names .pb-who {font-size:1.7em; font-weight:700; line-height:1.2}
.pb-names .pb-several .pb-who {font-size:1.25em}
.pb-names .pb-count {margin-top:.25em; font-size:.85em; color:#b9c4dd}
.pb-names ul {display:flex; flex-wrap:wrap; justify-content:center; gap:.5em 1.3%; margin:.6em 0 0; padding:.7em 0 0;
  list-style:none; border-top:1px solid #829ddb66; font-size:.9em; line-height:1.2; font-weight:600; color:#58ffe8}
.pb-names li {flex:0 0 23.5%; min-width:0; overflow-wrap:anywhere; hyphens:auto}
@media (orientation:portrait) {
  .pb-names {font-size:min(4.4vw,2.6vh)}
  .pb-names li {flex-basis:47%}
}
`;
/** Milliseconds a list that does not fit stands still at each end. */
const HOLD=2000;

/** Draws the entries before `before`. A list that does not fit travels by itself. */
export function drawNames({stage,before}, entries) {
  const doc=stage.ownerDocument, win=doc.defaultView;
  const put=(parent,tag,cls='',text='')=>{
    const el=doc.createElement(tag);
    el.className=cls;
    el.textContent=text;
    parent.append(el);
    return el;
  };
  put(stage,'style').textContent=styles;
  const view=doc.createElement('div');
  view.className='pb-names';
  view.setAttribute('aria-live','polite');
  stage.insertBefore(view,before);
  const list=put(view,'div',entries.length>1?'pb-several':'');
  list.lang='ru';
  for(const {answer,name,others} of entries) {
    const entry=put(list,'section');
    put(entry,'p','pb-who',answer+' · '+name);
    if(!others.length) continue;
    put(entry,'p','pb-count','Поддержали: '+others.length);
    const names=put(entry,'ul');
    for(const other of others) put(names,'li','',other);
  }
  let motion=null, size='', pass=0;
  function fit() {
    const height=view.clientHeight, full=list.offsetHeight;
    if(!height || size===height+':'+full) return;
    size=height+':'+full;
    motion?.cancel();
    motion=null;
    pass=0;
    view.classList.toggle('pb-flow',full>height+1);
    if(full<=height+1) return;
    const travel=Math.max(2000,(full-height)/height*6000);
    pass=travel+2*HOLD;
    const reduced=win.matchMedia('(prefers-reduced-motion: reduce)').matches;
    motion=list.animate([
      {transform:'none'},
      {transform:'none',offset:HOLD/pass,easing:reduced?'steps('+Math.ceil(full/height)+',end)':'linear'},
      {transform:'translateY('+(height-full)+'px)',offset:1-HOLD/pass},
      {transform:'translateY('+(height-full)+'px)'},
    ],{duration:pass,iterations:Infinity,direction:'alternate'});
  }
  const watch=new win.ResizeObserver(fit);
  watch.observe(view);
  watch.observe(list);
  fit();
  return {
    /** Milliseconds until every name has been on the screen. */
    get pass() { return pass; },
    close() { watch.disconnect(); motion?.cancel(); },
  };
}
