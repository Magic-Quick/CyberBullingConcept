import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';
const source=(await readFile(new URL('./DepthParallax.ts',import.meta.url),'utf8')).replace(/^import .*;\r?\n/gm,'');
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2020}}).outputText;
const {DepthParallax}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const profile={depthUrl:'depth-new.png',strength:.018,width:1536,height:1024};
const deferred=()=>{let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve};};
function fixture(loadPair){
  return {source:'old.webp',profile:{...profile,depthUrl:'old-depth.png'},generation:0,dirty:false,destroyed:false,loading:false,
    pair:{color:'old',depth:'old-depth'},image:{dataset:{depthActive:'true'}},canvas:{hidden:false,dataset:{depthState:'ready'}},
    cache:new Map(),reduced:{matches:false},bindHost(){},init(){return true;},cacheKey:DepthParallax.prototype.cacheKey,
    loadPair,prune(){},hide(){this.canvas.hidden=true;delete this.image.dataset.depthActive;},
  };
}
test('a cold ordinary cut keeps the current GPU picture until both new textures are ready',async()=>{
  const next=deferred(),state=fixture(()=>next.promise),old=state.pair;
  DepthParallax.prototype.setSource.call(state,'new.webp',profile);
  assert.equal(state.canvas.hidden,false);
  assert.equal(state.image.dataset.depthActive,'true','the flat replacement must stay hidden');
  assert.equal(state.pair,old);
  assert.equal(state.loading,true);
  const pair={color:'new',depth:'new-depth'};next.resolve(pair);await next.promise;await Promise.resolve();
  assert.equal(state.pair,pair);assert.equal(state.loading,false);assert.equal(state.canvas.hidden,false);
});
test('late textures cannot flash an intermediate picture during rapid cuts',async()=>{
  const second=deferred(),third=deferred(),state=fixture(url=>url==='second.webp'?second.promise:third.promise),old=state.pair;
  DepthParallax.prototype.setSource.call(state,'second.webp',profile);
  DepthParallax.prototype.setSource.call(state,'third.webp',profile);
  second.resolve({color:'second',depth:'second'});await second.promise;await Promise.resolve();
  assert.equal(state.pair,old);assert.equal(state.loading,true);assert.equal(state.canvas.hidden,false);
  const newest={color:'third',depth:'third'};third.resolve(newest);await third.promise;await Promise.resolve();
  assert.equal(state.pair,newest);assert.equal(state.loading,false);
});
test('a chapter wipe snapshot preserves centred and transformed placement',()=>{
  const PreviousImage=globalThis.Image;
  globalThis.Image=class{style={cssText:''};src='';};
  try{
    const style='left:50%;top:50%;transform:translate(-50%,-50%) scale(1.1);opacity:.8';
    const snapshot=DepthParallax.prototype.snapshot.call({pair:{},canvas:{hidden:false,toDataURL:()=> 'data:image/webp;base64,snapshot'},image:{style:{cssText:style}}});
    assert.equal(snapshot.style.cssText,style);assert.match(snapshot.src,/snapshot$/);
  }finally{globalThis.Image=PreviousImage;}
});
