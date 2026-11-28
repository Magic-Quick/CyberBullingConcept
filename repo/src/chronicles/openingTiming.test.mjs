import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';
const code = ts.transpileModule(await readFile(new URL('./openingTiming.ts', import.meta.url), 'utf8'),
  {compilerOptions:{module:ts.ModuleKind.ESNext}}).outputText;
const {openingSourceTime} = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));

test('the full film opening keeps its original clock at every phase', () => {
  for (const time of [0,.4,7.8,9,13,18,24,35.5,45.5]) assert.equal(openingSourceTime({}, time), time);
});
test('a shortened opening interpolates original animation phases and clamps seeks', () => {
  const config={timeMap:[{time:0,sourceTime:7.8},{time:1,sourceTime:9},{time:3,sourceTime:13},{time:13,sourceTime:45.5}]};
  assert.equal(openingSourceTime(config,-1),7.8);
  assert.equal(openingSourceTime(config,2),11);
  assert.equal(openingSourceTime(config,13),45.5);
  assert.equal(openingSourceTime(config,20),45.5);
});
test('the saved trailer finishes the original logos before the score enters at 13s', async () => {
  const md=await readFile(new URL('./trailer-project.md',import.meta.url),'utf8');
  const project=JSON.parse(/```chronicles-config\s*\n([\s\S]*?)\n```/.exec(md)[1]);
  const config=project.scenes[0].opening;
  assert.equal(config.activeUntil,13);
  assert.equal(openingSourceTime(config,0),7.8);
  assert.equal(openingSourceTime(config,6.6),24);
  assert.equal(openingSourceTime(config,13),45.5);
  const music=project.clips.find(c=>c.id==='trailer.music.death-star-riff');
  assert.equal(music.start.offset,13);
  for(const c of project.clips.filter(c=>c.id.startsWith('trailer.placeholder.'))) {
    assert.ok(!project.clips.some(v=>v.kind==='voice'&&v.start.offset<c.end.offset&&v.end.offset>c.start.offset));
  }
});
