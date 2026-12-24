import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSources} from './filmSources.testutil.mjs';
const {PicturePreloader,upcomingFrames,upcomingSounds,sceneOrder}=await loadSources('picturePreload');
const tick=()=>new Promise(done=>setTimeout(done,0));
/** A fake network: every download waits until the test finishes it. */
function network(){
  const log=[],open=new Map();
  class FakeImage{
    naturalWidth=0;complete=false;
    set src(url){this.url=url;log.push(url);}
    decode(){return new Promise((resolve,reject)=>open.set(this.url,{ok:()=>{this.naturalWidth=16;this.complete=true;resolve();},fail:()=>reject(new Error('net'))}));}
    removeAttribute(){log.push('stop '+this.url);open.get(this.url)?.fail();}
  }
  return {log,create:()=>new FakeImage(),finish:async url=>{open.get(url).ok();await tick();},fail:async url=>{open.get(url).fail();await tick();}};
}
test('pictures arrive one by one, nearest first, and only after the one on screen',async()=>{
  const net=network(),p=new PicturePreloader(net.create);
  p.plan(['now'],['a','b','c']);
  assert.deepEqual(net.log,['now']);
  await net.finish('now');assert.deepEqual(net.log,['now','a']);
  await net.finish('a');assert.deepEqual(net.log,['now','a','b']);
  assert.ok(p.ready('a'));assert.equal(p.ready('b'),undefined);
});
test('a jump stops downloads that are no longer needed and takes the line at once',async()=>{
  const net=network(),p=new PicturePreloader(net.create);
  p.plan(['now'],['a','b']);await net.finish('now');
  p.plan(['far'],['far2']);await tick();
  assert.deepEqual(net.log,['now','a','stop a','far']);
  await net.finish('far');assert.equal(net.log.at(-1),'far2');
  assert.ok(p.ready('now'),'finished pictures stay for a jump back');
});
test('the same picture is downloaded once for everybody',async()=>{
  const net=network(),p=new PicturePreloader(net.create);
  const one=p.load('x'),two=p.load('x');p.plan(['x'],[]);await net.finish('x');
  assert.equal(await one,await two);assert.deepEqual(net.log,['x']);
});
test('a broken connection is retried, a missing file does not block the queue',async()=>{
  const net=network(),p=new PicturePreloader(net.create,1,12,0);
  p.plan([],['a','b']);
  await net.fail('a');await tick();await net.finish('a');assert.ok(p.ready('a'));
  for(let i=0;i<4;i++){await net.fail('b');await tick();}
  assert.equal(p.ready('b'),undefined);
  p.plan([],['c']);assert.equal(net.log.at(-1),'c');
});
test('heavy files wait until pictures leave the line',async()=>{
  const net=network(),p=new PicturePreloader(net.create);let free=false;
  p.plan(['now'],['a']);void p.idle().then(()=>{free=true;});
  await net.finish('now');assert.equal(free,false);
  await net.finish('a');assert.equal(free,true);
});
test('old pictures are released, planned ones are kept',async()=>{
  const net=network(),p=new PicturePreloader(net.create,1,3);
  for(const url of ['1','2','3','4','5']){p.plan([url],[]);await net.finish(url);}
  assert.equal(p.ready('1'),undefined);assert.ok(p.ready('5'));
});

const clip=(id,sceneId,start,assetId=id,extra={})=>({id,sceneId,start,assetId,kind:'frame',...extra});
const project={
  scenes:['NEVER','GAME','INTRO','HAND','ROOM'].map(id=>({id})),
  sequence:[{kind:'scene',sceneId:'INTRO'},{kind:'stop',stopId:'S'},{kind:'scene',sceneId:'ROOM'}],
  stops:[{id:'S',handoffSceneId:'HAND',gameSceneId:'GAME',roomSceneId:'ROOM'}],
  clips:[clip('i2','INTRO',5),clip('i1','INTRO',0),clip('off','INTRO',6,'off',{enabled:false}),clip('h','HAND',0,'i1'),clip('video','HAND',1),clip('g','GAME',0),clip('r','ROOM',0),clip('n','NEVER',0),{...clip('voice','INTRO',7),kind:'voice'}],
};
const next=(scene,after,limit,skip)=>upcomingFrames(project,scene,after,c=>c.assetId==='video'?undefined:c.assetId,c=>c.start,limit,skip).map(c=>c.id);
test('upcoming frames follow the viewer through scenes, games and rooms',()=>{
  assert.deepEqual(sceneOrder(project),['INTRO','HAND','GAME','ROOM']);
  assert.deepEqual(next('INTRO',-Infinity,5),['i1','i2','g','r']);
  assert.deepEqual(next('INTRO',0,5,'i1'),['i2','g','r'],'the picture on screen is not ahead');
  assert.deepEqual(next('INTRO',0,2,'i1'),['i2','g']);
  assert.deepEqual(next('ROOM',0,5),[]);
  assert.deepEqual(next('NEVER',-1,2),['n','g'],'a scene outside the route uses the project order');
});
test('upcoming sounds are the next lines and effects, across the scene border',()=>{
  const sound=(id,sceneId,start,kind='voice',extra={})=>({...clip(id,sceneId,start,id,extra),kind});
  const film={...project,clips:[sound('i2','INTRO',5),sound('i1','INTRO',0),sound('music','INTRO',6,'audio'),clip('frame','INTRO',6),
    sound('off','INTRO',7,'voice',{enabled:false}),sound('clap','INTRO',8,'sfx'),sound('h','HAND',0),sound('g','GAME',0)]};
  const ahead=(scene,after,limit)=>upcomingSounds(film,scene,after,c=>c.assetId,c=>c.start,limit).map(c=>c.id);
  assert.deepEqual(ahead('INTRO',0,8),['i2','clap','h','g']);
  assert.deepEqual(ahead('INTRO',8,1),['h'],'the first line of the next scene is ahead too');
});
