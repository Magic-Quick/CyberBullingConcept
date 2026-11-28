/** Restore the concert's cuts and lyrics from the fingerprinted, frozen V1 build. */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { loadModules, readV1Reference } from './restore_v1_music.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'../..');
const require=createRequire(path.join(root,'repo/package.json'));
const ts=require('typescript');

export function readV1Concert(){
  const {sha256}=readV1Reference();
  const html=fs.readFileSync(path.join(root,'game-previous.html'),'utf8');
  const source=html.match(/<script type="module"[^>]*>([\s\S]*?)<\/script>/)[1];
  const tree=ts.createSourceFile('v1.js',source,ts.ScriptTarget.Latest,true,ts.ScriptKind.JS);
  const field=(obj,key)=>obj.properties.find(p=>p.name?.getText(tree).replace(/[`'"]/g,'')===key);
  let cuts,song;
  function visit(node){
    if(ts.isArrayLiteralExpression(node)&&node.elements.length>20){
      const first=node.elements[0];
      if(ts.isObjectLiteralExpression(first)&&field(first,'time')&&field(first,'texKey')?.initializer?.text==='ai_lord_concert_arena_wide')
        cuts=vm.runInNewContext('('+node.getText(tree)+')',{}, {timeout:1000});
    }
    if(ts.isObjectLiteralExpression(node)&&field(node,'id')?.initializer?.text==='act_7_song')
      song=vm.runInNewContext('('+node.getText(tree)+')',{}, {timeout:1000});
    ts.forEachChild(node,visit);
  }
  visit(tree);
  if(!cuts?.length||!song?.cues?.length)throw new Error('Frozen V1 concert data missing');
  return JSON.parse(JSON.stringify({sha256,cuts,song}));
}

export async function restoreConcert(markdown){
  const {parseProject,serializeProject}=await loadModules();
  const reference=readV1Concert();
  const {project:p}=parseProject(markdown);
  const scene=p.scenes.find(s=>s.id==='SONG');
  if(!scene)throw new Error('Song scene missing');
  scene.duration=reference.song.duration;
  p.clips=p.clips.filter(c=>c.sceneId!=='SONG'||!['frame','subtitle','nameplate'].includes(c.kind));
  function asset(key){
    let a=p.assets.find(a=>a.kind==='image'&&a.key===key);
    if(!a){a={id:'image:'+key,kind:'image',key,label:key};p.assets.push(a);}
    return a.id;
  }
  reference.cuts.forEach((cut,i)=>{
    const start={type:'scene',offset:cut.time},end={type:'scene',offset:reference.cuts[i+1]?.time??scene.duration};
    p.clips.push({id:`song.frame.${String(i).padStart(3,'0')}`,sceneId:'SONG',trackId:'V1',kind:'frame',assetId:asset(cut.texKey),
      label:cut.label,start,end,cleanExposure:0,transform:{x:.5,y:.5,width:1,height:1,opacity:1}});
    if(cut.characterName)p.clips.push({id:`song.identity.${String(i).padStart(3,'0')}`,sceneId:'SONG',trackId:'V3',kind:'nameplate',
      text:cut.characterName,title:cut.characterRole.split('•').at(-1).trim(),avatarAssetId:asset(cut.texKey),
      color:'#'+(cut.characterThemeColor??0x00f5d4).toString(16).padStart(6,'0'),start:{...start},end:{...end},
      layout:'character',typewriter:true,transform:{x:.04,y:.05,width:.7,opacity:1}});
  });
  reference.song.cues.forEach((cue,i)=>p.clips.push({id:`song.caption.${String(i).padStart(3,'0')}`,sceneId:'SONG',trackId:'T1',kind:'subtitle',
    text:cue.text,start:{type:'scene',offset:cue.start},duration:cue.end-cue.start}));
  return {markdown:serializeProject(p,markdown),report:{sourceSha256:reference.sha256,cuts:reference.cuts.length,stanzas:reference.song.cues.length,duration:scene.duration}};
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const target=path.resolve(process.argv[2]);
  if(!target.startsWith(root+path.sep)||target===path.join(root,'repo/src/chronicles/default-project.md'))throw new Error('Use a staged workspace document');
  const result=await restoreConcert(fs.readFileSync(target,'utf8'));
  fs.writeFileSync(target,result.markdown);
  console.log(JSON.stringify(result.report));
}
