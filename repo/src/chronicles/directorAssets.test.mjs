import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import ts from 'typescript';

const source=ts.transpileModule(await readFile(new URL('./directorAssets.ts',import.meta.url),'utf8'),{
  compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.ESNext},
}).outputText;
const {clipAssetChoices}=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
const markdown=await readFile(new URL('./default-project.md',import.meta.url),'utf8');
const p=JSON.parse(markdown.replaceAll('\r\n','\n').split('```chronicles-config\n')[1].split('\n```')[0]);
const catalog={ambient:[],dread:[{key:'dread_new',name:'New dread'}],peace:[{key:'peace_new',name:'New peace'}],effects:[{key:'random',name:'Random'},{key:'trailer_new',name:'New effect'}]};
const choices=trackId=>clipAssetChoices(p,{trackId,kind:trackId==='A1'?'voice':trackId==='A6'?'sfx':'audio'},catalog);

test('audio choices exclude all visual assets and keep voices out of sound and music categories',()=>{
  const voices=new Set(p.utterances.map(u=>u.audioAssetId));
  for(const trackId of ['A2','A3','A4','A5','A6']){
    const list=choices(trackId);assert.ok(list.length>0,trackId);
    assert.ok(list.every(a=>a.kind==='audio'&&!voices.has(a.id)&&!a.path?.includes('/voice/')&&a.key!=='servotorization'),trackId);
  }
  assert.ok(choices('A1').some(a=>a.key==='servotorization'));
  assert.ok(choices('A1').every(a=>voices.has(a.id)||a.path?.includes('/voice/')||a.key==='servotorization'));
});

test('the full category catalog is offered without registering sounds or changing the project',()=>{
  const before=JSON.stringify(p);
  for(const [trackId,key] of [['A3','dread_new'],['A4','peace_new'],['A6','trailer_new']]){
    assert.ok(choices(trackId).some(a=>a.key===key));
    assert.ok(!choices(trackId).some(a=>a.key==='random'));
  }
  assert.equal(JSON.stringify(p),before);
  assert.ok(!choices('A3').some(a=>a.key==='peace_new'));
  assert.ok(!choices('A4').some(a=>a.key==='trailer_new'));
});

test('game thinking loops stay separate from jingles, including unused show sounds',()=>{
  const beds=choices('A5'),effects=choices('A6');
  for(const stop of p.stops){
    const id=stop.game.thinkingAssetId;if(!id)continue;
    assert.ok(beds.some(a=>a.id===id),id);assert.ok(!effects.some(a=>a.id===id),id);
  }
  const theme=p.assets.find(a=>a.path?.includes('/38_theme_us-open-theme.mp3'));
  assert.ok(effects.some(a=>a.id===theme.id));assert.ok(!beds.some(a=>a.id===theme.id));
});

test('every currently assigned sound remains available in its clip category',()=>{
  for(const clip of p.clips.filter(c=>['audio','voice','sfx'].includes(c.kind)&&c.assetId)){
    assert.ok(clipAssetChoices(p,clip,catalog).some(a=>a.id===clip.assetId),clip.id);
  }
});
