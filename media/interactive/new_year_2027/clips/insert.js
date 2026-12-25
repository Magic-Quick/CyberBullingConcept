/* Общие правила вставок фильма: презентация и ролики прожарок стоят на паузе, звучат и управляются как сам фильм.
   Подключается первым скриптом страницы. Содержимое вставки не меняется. */
(function(){
var Media=HTMLMediaElement.prototype,now=performance.now.bind(performance);
var frame=requestAnimationFrame.bind(window),dropFrame=cancelAnimationFrame.bind(window),timer=setTimeout.bind(window),dropTimer=clearTimeout.bind(window);

/* Внутри фильма у вставки нет своих кнопок и подсказок: всё это уже есть у фильма. */
if(new URLSearchParams(location.search).has('film')||document.currentScript.hasAttribute('data-film')){
  var css=document.createElement('style');
  css.textContent='#cnt,#sedit,.nav,.hint{display:none!important}.no-captions .subs{visibility:hidden}';
  document.documentElement.appendChild(css);
}

/* ---- пауза: часы, кадры, таймеры, анимации и звук замирают и продолжаются с того же места ---- */
var frozen=false,shift=0,since=0,ids=1e6,frames=new Map(),timers=new Map(),moving=[],waiting=new Set(),contexts=[];
performance.now=function(){return (frozen?since:now())-shift};
function runFrame(id){var f=frames.get(id);if(!f)return;if(frozen){f.held=true;return}frames.delete(id);f.run(performance.now())}
window.requestAnimationFrame=function(run){var id=++ids,f={run:run,held:false};frames.set(id,f);f.id=frame(function(){runFrame(id)});return id};
window.cancelAnimationFrame=function(id){var f=frames.get(id);if(f){dropFrame(f.id);frames.delete(id)}};
function runTimer(id){var t=timers.get(id);if(!t)return;if(frozen){t.held=true;return}timers.delete(id);t.run()}
window.setTimeout=function(run,ms){var args=[].slice.call(arguments,2),id=++ids,t={run:function(){run.apply(window,args)},held:false};timers.set(id,t);t.id=timer(function(){runTimer(id)},ms);return id};
window.clearTimeout=function(id){var t=timers.get(id);if(t){dropTimer(t.id);timers.delete(id)}};
var animate=Element.prototype.animate;
Element.prototype.animate=function(){var a=animate.apply(this,arguments);if(frozen){a.pause();moving.push(a)}return a};

/* ---- звук: общие ползунки фильма и его уровни ---- */
/* Замер 25.12.2026: голос фильма −22,5 LUFS, голос прожарок −23, песни прожарок −12, песни фильма около −16. */
/* Эффекты презентации без поправки до −11, эффекты фильма от −19 до −12. */
var SONG=.7,UNDER_VOICE=.5,EFFECTS=.6;
var level={voice:1,music:1,effects:1},authored=new WeakMap(),sounds=new Set(),outputs=[];
var volume=Object.getOwnPropertyDescriptor(Media,'volume'),play=Media.play,pause=Media.pause;
function isVoice(a){return Boolean(api.isVoice&&api.isVoice(a))}
function speaking(){var yes=false;sounds.forEach(function(a){if(!a.paused&&isVoice(a))yes=true});return yes}
function mix(a){
  var own=authored.has(a)?authored.get(a):1;
  volume.set.call(a,Math.max(0,Math.min(1,own*(isVoice(a)?level.voice:level.music*SONG*(speaking()?UNDER_VOICE:1)))));
}
Object.defineProperty(Media,'volume',{configurable:true,enumerable:true,
  get:function(){return authored.has(this)?authored.get(this):1},
  set:function(v){authored.set(this,v);sounds.add(this);mix(this)}});
Media.play=function(){sounds.add(this);mix(this);if(frozen){waiting.add(this);return Promise.resolve()}return play.call(this)};
Media.pause=function(){waiting.delete(this);return pause.call(this)};
var Sound=window.AudioContext||window.webkitAudioContext;
if(Sound){
  var connect=AudioNode.prototype.connect,fromElement=Sound.prototype.createMediaElementSource;
  /* Громкость записи уже учтена в самой записи; через «Эффекты» идёт только то, что страница синтезирует. */
  Sound.prototype.createMediaElementSource=function(a){this.recorded=true;return fromElement.call(this,a)};
  AudioNode.prototype.connect=function(to){
    var c=this.context;
    if(to!==c.destination||c.recorded)return connect.apply(this,arguments);
    if(!c.output){c.output=c.createGain();c.output.gain.value=level.effects*EFFECTS;connect.call(c.output,c.destination);outputs.push(c.output)}
    return connect.call(this,c.output);
  };
  window.AudioContext=function(){
    var c=new Sound(),resume=c.resume.bind(c);
    c.resume=function(){return frozen?Promise.resolve():resume()};
    contexts.push(c);if(frozen)c.suspend();return c;
  };
}

var api=window.__insert={
  /* Записи голоса называет сама вставка; остальное считается музыкой. */
  isVoice:null,
  freeze:function(on){
    if(on===frozen)return;
    if(on){
      since=now();frozen=true;
      moving=document.getAnimations().filter(function(a){return a.playState==='running'});
      moving.forEach(function(a){a.pause()});
      sounds.forEach(function(a){if(!a.paused){waiting.add(a);pause.call(a)}});
      contexts.forEach(function(c){c.suspend()});
      return;
    }
    shift+=now()-since;frozen=false;
    moving.forEach(function(a){try{if(a.playState==='paused')a.play()}catch(e){}});moving=[];
    var again=Array.from(waiting);waiting.clear();
    again.forEach(function(a){play.call(a).catch(function(){})});
    contexts.forEach(function(c){c.resume()});
    timers.forEach(function(t,id){if(t.held)runTimer(id)});
    frames.forEach(function(f,id){if(f.held){f.held=false;f.id=frame(function(){runFrame(id)})}});
  },
  mix:function(voice,music,effects,captions){
    document.documentElement.classList.toggle('no-captions',!captions);
    level.voice=voice;level.music=music;
    sounds.forEach(mix);
    if(level.effects!==effects){level.effects=effects;outputs.forEach(function(g){g.gain.value=effects*EFFECTS})}
  }
};
})();
