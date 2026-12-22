import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSources} from './filmSources.testutil.mjs';
const tick=()=>new Promise(done=>setTimeout(done,0));
/** Just enough of a page to run the real classes: elements with styles, a GPU and a network the test controls. */
class Element{
  constructor(tag='div'){this.tagName=tag.toUpperCase();this.dataset={};this.children=[];this.hidden=false;this.listeners={};this.style={cssText:'',objectFit:'',objectPosition:''};this.className='';}
  setAttribute(){} removeAttribute(){this.src='';} addEventListener(){} removeEventListener(){} remove(){}
  replaceChildren(...c){this.children=c;} getContext(type,options){this.asked=options;return this.gl??(Element.card==='none'&&options.failIfMajorPerformanceCaveat?null:this.gl=gpu());}
  cloneNode(){const copy=new Element(this.tagName);copy.children=[...this.children];copy.style={...this.style};copy.copied=true;return copy;}
}
let draws=0;
const gpu=()=>new Proxy({},{get:(_,key)=>key==='drawArrays'?()=>{draws++;}:key==='getExtension'?()=>null:key==='getParameter'?()=>Element.card:key.startsWith?.('get')?()=>1:key.startsWith?.('create')?()=>({}):/^[A-Z]/.test(key)?1:()=>{}});
let clock=1000;
globalThis.document={createElement:tag=>new Element(tag),hidden:false};
globalThis.matchMedia=()=>({matches:false,addEventListener(){},removeEventListener(){}});
globalThis.devicePixelRatio=1;
Object.defineProperty(globalThis,'performance',{value:{now:()=>clock},configurable:true});
// No page cache here: textures take the fallback path, the picture element itself.
globalThis.fetch=async()=>{throw new Error('offline');};
const {DepthParallax,PicturePreloader,DepthPolicy}=await loadSources('depthGeometry','depthPolicy','picturePreload','FlatPicture','DepthParallax');

const profile=name=>({depthUrl:name+'-depth.png',strength:.018,width:1536,height:1024});
function film(policy=new DepthPolicy(),card='Apple M2'){
  Element.card=card;clock+=10000;
  const open=new Map(),host=new Element(),image=new Element('img');
  host.parentElement=null;image.parentElement=host;image.offsetWidth=1280;image.offsetHeight=720;
  const pictures=new PicturePreloader(()=>{const e=new Element('img');e.naturalWidth=1536;e.naturalHeight=1024;
    e.decode=()=>new Promise((resolve,reject)=>open.set(e.src,{resolve,reject}));return e;});
  const depth=new DepthParallax(image,pictures,policy);
  let time=0;
  const frame=(ms=16)=>{clock+=ms;time+=ms/1000;depth.render(false,false,{time,duration:8,seed:'shot'});};
  const load=async(...urls)=>{for(const url of urls){assert.ok(open.has(url),'not requested: '+url);open.get(url).resolve();}await tick();frame();};
  const screen=()=>!depth.canvas.hidden?'relief '+depth.canvas.dataset.depthSource:!depth.flat.element.hidden?'flat '+depth.flat.source:'nothing';
  return {depth,open,frame,load,screen,image,pictures,cut:(url,p)=>{depth.setSource(url,p);frame();}};
}
test('a cold cut keeps the current GPU picture until both new files are ready',async()=>{
  const f=film();f.cut('old',profile('old'));await f.load('old','old-depth.png');assert.equal(f.screen(),'relief old');
  f.cut('new',profile('new'));assert.equal(f.screen(),'relief old');
  await f.load('new');assert.equal(f.screen(),'relief old','the flat replacement must not be exposed first');
  await f.load('new-depth.png');assert.equal(f.screen(),'relief new');
});
test('late files cannot flash an intermediate picture during rapid cuts',async()=>{
  const f=film();f.cut('old',profile('old'));await f.load('old','old-depth.png');
  f.cut('second',profile('second'));f.cut('third',profile('third'));
  await f.load('second','second-depth.png');assert.equal(f.screen(),'relief old');
  await f.load('third','third-depth.png');assert.equal(f.screen(),'relief third');
});
test('frames without a depth map hold the previous picture too, in both directions',async()=>{
  const f=film();f.cut('old',profile('old'));await f.load('old','old-depth.png');
  f.cut('plain');assert.equal(f.screen(),'relief old');await f.load('plain');assert.equal(f.screen(),'flat plain');
  f.cut('new',profile('new'));assert.equal(f.screen(),'flat plain');
  await f.load('new','new-depth.png');assert.equal(f.screen(),'relief new');
});
test('a prepared picture replaces the old one in the same frame, but never before its cut',async()=>{
  const f=film(new DepthPolicy(false));f.cut('old',profile('old'));await f.load('old');
  f.depth.prefetch([{url:'next',profile:profile('next')}]);await tick();await f.load('next');
  for(let i=0;i<50;i++){f.frame();assert.equal(f.screen(),'flat old');}
  f.cut('next',profile('next'));assert.equal(f.screen(),'flat next');
});
test('with the relief off depth maps are not downloaded',async()=>{
  const f=film(new DepthPolicy(false));f.cut('old',profile('old'));await f.load('old');
  f.depth.prefetch([{url:'next',profile:profile('next')}]);await tick();
  assert.deepEqual([...f.open.keys()],['old','next']);assert.equal(f.depth.canvas.asked,undefined,'no GPU context either');
});
test('without a video card the relief never starts',async()=>{
  const f=film(new DepthPolicy(),'none');f.cut('old',profile('old'));await f.load('old');
  assert.equal(f.screen(),'flat old');assert.equal(f.depth.canvas.dataset.depthMode,'flat software');
});
test('slow relief gives way to the same picture without an empty frame and does not return',async()=>{
  const f=film();f.cut('old',profile('old'));await f.load('old','old-depth.png');
  let ms=0;while(f.screen()==='relief old'&&ms<5000){f.frame(80);ms+=80;assert.notEqual(f.screen(),'nothing');}
  assert.equal(f.screen(),'flat old');assert.ok(ms<=2000,ms+' ms');assert.equal(f.depth.canvas.dataset.texturePairs,'0');
  for(let i=0;i<500;i++){f.frame(8);assert.equal(f.screen(),'flat old');}
  f.cut('new',profile('new'));await f.load('new');assert.equal(f.screen(),'flat new');
});
test('the ordinary picture keeps the framing of the relief',async()=>{
  const at=async policy=>{const f=film(policy);f.cut('p',{...profile('p'),position:[.5,.1],zoom:1.4});await f.load(...(policy.enabled?['p','p-depth.png']:['p']));f.frame();return f;};
  const relief=await at(new DepthPolicy()),flat=await at(new DepthPolicy(false));
  assert.equal(flat.depth.zoom,relief.depth.zoom);assert.equal(flat.depth.panX,relief.depth.panX);
  const [,x,y,scale]=/translate\((.+)px,(.+)px\) scale\((.+)\)/.exec(flat.depth.flat.element.children[0].style.transform).map(Number);
  const w=parseFloat(flat.depth.flat.element.children[0].style.width)*scale,h=parseFloat(flat.depth.flat.element.children[0].style.height)*scale;
  assert.ok(x<=0&&y<=0&&x+w>=1280&&y+h>=720,'the picture must cover the whole frame');
  assert.ok(Math.abs(w/h-1536/1024)<.001,'and keep its proportions');
});
test('a lost picture leaves the previous one, and leaving for a video clears both layers',async()=>{
  const warn=console.warn;console.warn=()=>{};
  const f=film(new DepthPolicy(false));f.cut('old',profile('old'));await f.load('old');
  f.pictures.retryMs=0;f.cut('broken');
  for(let i=0;i<4;i++){f.open.get('broken').reject(new Error('net'));f.pictures.entries.get('broken').image.naturalWidth=0;await tick();await tick();}
  f.frame();assert.equal(f.screen(),'flat old');
  f.cut(undefined);assert.equal(f.screen(),'nothing');console.warn=warn;
});
test('a chapter wipe takes a copy of the ordinary picture with its placement',async()=>{
  const f=film(new DepthPolicy(false));f.image.style.cssText='left:50%;transform:scale(1.1);opacity:.8';
  f.cut('old',profile('old'));await f.load('old');
  const copy=f.depth.snapshot();assert.ok(copy.copied);assert.match(copy.style.cssText,/left:50%;transform:scale\(1\.1\);opacity:\.8/);
});
test('textures use pixels unpacked in the background and free them after the upload',async()=>{
  const f=film(),before={fetch:globalThis.fetch,make:globalThis.createImageBitmap};let closed=0;const asked=[];
  globalThis.fetch=async(url,options)=>{asked.push([url,options.cache]);return {blob:async()=>url};};
  globalThis.createImageBitmap=async()=>({close(){closed++;}});
  try{f.cut('new',profile('new'));await f.load('new','new-depth.png');await tick();f.frame();}
  finally{globalThis.fetch=before.fetch;globalThis.createImageBitmap=before.make;}
  assert.equal(f.screen(),'relief new');assert.equal(closed,2);
  assert.deepEqual(asked.sort(),[['new','force-cache'],['new-depth.png','force-cache']],'nothing is downloaded twice');
});
