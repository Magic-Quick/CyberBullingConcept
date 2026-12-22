import test from 'node:test';
import assert from 'node:assert/strict';
import {loadSources} from './filmSources.testutil.mjs';
const {DepthPolicy,depthOverride,softwareRenderer}=await loadSources('depthPolicy');
const run=(policy,ms,seconds)=>{let t=0;while(t<seconds*1000&&policy.enabled){policy.frame(ms);t+=ms;}return t/1000;};

test('a healthy video card keeps the relief',()=>{
  for(const ms of [8.3,16.7,20]){const p=new DepthPolicy();run(p,ms,60);assert.equal(p.enabled,true,ms+' ms');}
});
test('slow relief turns off within two seconds of being drawn',()=>{
  for(const ms of [30,50,83,125,250]){const p=new DepthPolicy();const s=run(p,ms,10);assert.equal(p.reason,'slow');assert.ok(s<=2.1,`${ms} ms took ${s} s`);}
});
test('single hitches on a healthy card are not a slow card',()=>{
  const p=new DepthPolicy();
  for(let i=0;i<2000;i++)p.frame(i%9===0?180:16.7);
  assert.equal(p.enabled,true);
});
test('a computer that slows down later still loses the relief, once and for good',()=>{
  const p=new DepthPolicy();run(p,16.7,30);assert.equal(p.enabled,true);
  run(p,60,10);assert.equal(p.reason,'slow');
  for(let i=0;i<5000;i++)p.frame(8);p.rest();for(let i=0;i<5000;i++)p.frame(8);
  assert.equal(p.enabled,false,'it must never blink back');
});
test('pauses, hidden tabs and loading are not measured',()=>{
  const p=new DepthPolicy();
  for(let i=0;i<50;i++){for(let n=0;n<8;n++)p.frame(60);p.rest();}
  for(let i=0;i<50;i++)p.frame(5000);
  assert.equal(p.enabled,true);
});
test('a 30 Hz screen is not a slow computer, but half its pace is',()=>{
  const p=new DepthPolicy();for(let i=0;i<60;i++)p.observeIdle(33.4);
  run(p,33.4,20);assert.equal(p.enabled,true);
  run(p,66.8,5);assert.equal(p.reason,'slow');
});
test('a jerky start of the page does not raise the limit',()=>{
  const p=new DepthPolicy();for(let i=0;i<60;i++)p.observeIdle(i%2?16.7:120);
  run(p,33.4,5);assert.equal(p.reason,'slow');
});
test('drawing without a video card is recognised by name',()=>{
  for(const name of ['ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)','llvmpipe (LLVM 15.0.7, 256 bits)','ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)'])assert.equal(softwareRenderer(name),true,name);
  for(const name of ['ANGLE (Apple, ANGLE Metal Renderer: Apple M2, Unspecified Version)','ANGLE (Intel, Intel(R) UHD Graphics 620)','ANGLE (NVIDIA, NVIDIA GeForce GTX 1050)','Mali-G57'])assert.equal(softwareRenderer(name),false,name);
  const p=new DepthPolicy();p.renderer('SwiftShader');assert.equal(p.reason,'software');
});
test('the address decides for testers',()=>{
  assert.equal(depthOverride('?depth=0'),false);assert.equal(depthOverride('?v=ny41&depth=1'),true);
  assert.equal(depthOverride('?v=ny41','?depth=0'),false,'the game page passes its own parameter');
  assert.equal(depthOverride('?v=ue23','?embed=player','?u=blue-light&depth=0'),false,'nested iframe inherits top page parameter');
  assert.equal(depthOverride('?depth=1','?depth=0'),true);assert.equal(depthOverride('?depth=abc'),undefined);assert.equal(depthOverride('',undefined),undefined);
  assert.equal(new DepthPolicy(false).reason,'manual');
  const forced=new DepthPolicy(true);forced.renderer('SwiftShader');run(forced,200,20);assert.equal(forced.enabled,true);
});
