import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { auditScreenshots } from '../../../tools/chronicles/audit_v1_screenshots.mjs';
import { loadModules } from '../../../tools/chronicles/restore_v1_music.mjs';

const markdown=await readFile(new URL('./default-project.md',import.meta.url),'utf8');
const {parseProject,resolveTime,activeClips,clipRange}=await loadModules();
const {project:p}=parseProject(markdown);

test('every frozen V1 screenshot has a visible clip, including custom Gorin cards',async()=>{
 const report=await auditScreenshots(markdown);
 assert.equal(report.total,22);assert.deepEqual(report.missing,[]);
 for(const screenshot of report.screenshots)for(const clip of screenshot.clips){
  assert.ok(activeClips(p,clip.scene,clip.start+.01).some(c=>c.id===clip.id),clip.id);
 }
});

test('tribunal and reward doors remain visible before their Lord shots',()=>{
 const doors=p.clips.filter(c=>c.sceneId==='VERDICT'&&c.kind==='frame'&&c.assetId==='image:retro_film_act6_tribunal_sealed_vault_door_mj_v1_1793571316_3');
 assert.equal(doors.length,2);
 assert.equal(resolveTime(p,'VERDICT',{type:'utterance',utteranceId:'VERDICT.P001',edge:'start',offset:0}),4.5);
 assert.equal(clipRange(p,doors[0]).start,0);
 for(const [index,door] of doors.entries()){
  const range=clipRange(p,door);
  assert.ok(Math.abs(range.end-range.start-[6.5,6.32][index])<1e-6);
  for(const time of [range.start+.01,range.end-.01])assert.equal(activeClips(p,'VERDICT',time).filter(c=>c.kind==='frame').at(-1)?.id,door.id);
  assert.equal(activeClips(p,'VERDICT',range.end+.01).filter(c=>c.kind==='frame').at(-1)?.assetId,'image:ai_lord_throne_tribunal_awards');
 }
 const reward=p.navigation.find(n=>n.id==='nav:reward');
 assert.equal(resolveTime(p,'VERDICT',reward.at),clipRange(p,doors[1]).start);
 assert.ok(!activeClips(p,'VERDICT',2).some(c=>['voice','subtitle','image','nameplate'].includes(c.kind)));
});

test('Gorin cards enter on their spoken words and remain together through the enumeration',()=>{
 const cards=p.clips.filter(c=>c.imageGroup==='gorin-typos');assert.equal(cards.length,4);
 for(const c of cards){
  const u=p.utterances.find(u=>u.id===c.start.utteranceId),key=p.assets.find(a=>a.id===c.assetId).key;
  assert.ok(u.words[c.start.wordIndex].text.toLowerCase().includes({ '01_jnghfdbk':'jnghfdbk','01c_korchoe':'корчое','01d_prishlizhat':'пришлижать','02_demoblil':'демоблил'}[key]));
  const r=clipRange(p,c);assert.ok(r.end-r.start>=4,c.id);
  assert.ok(!activeClips(p,c.sceneId,r.start-.01).some(v=>v.id===c.id));
 }
 const last=Math.max(...cards.map(c=>resolveTime(p,c.sceneId,c.start)));
 assert.equal(activeClips(p,'ROOM-II',last+.2).filter(c=>c.imageGroup==='gorin-typos').length,4);
 assert.ok(!p.clips.some(c=>c.id==='visual.I-03.table'));
});
