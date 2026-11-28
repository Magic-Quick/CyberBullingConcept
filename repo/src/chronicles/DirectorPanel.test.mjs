import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import ts from 'typescript';

const transpile = source => ts.transpileModule(source, { compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext } }).outputText;
const moduleUrl = source => `data:text/javascript;base64,${Buffer.from(source).toString('base64')}`;
const timing = moduleUrl(transpile(await readFile(new URL('./timeline.ts', import.meta.url), 'utf8')));
const editing = moduleUrl(transpile(await readFile(new URL('./directorEditing.ts', import.meta.url), 'utf8')));
const assets = moduleUrl(transpile(await readFile(new URL('./directorAssets.ts', import.meta.url), 'utf8')));
const source = transpile(await readFile(new URL('./DirectorPanel.ts', import.meta.url), 'utf8'))
  .replace(/from ['"]\.\/timeline['"]/g, `from '${timing}'`)
  .replace(/from ['"]\.\/directorEditing['"]/g, `from '${editing}'`)
  .replace(/from ['"]\.\/directorAssets['"]/g, `from '${assets}'`)
  .replace(/import css from ['"]\.\/directorPanel\.css\?inline['"];?/, "const css = '';");
const { DirectorPanel } = await import(moduleUrl(source));

// Exercise the public editing API independently of DOM layout and media playback.
function fixture(locked = false) {
  let project = { schemaVersion: 1, id: 'test', title: 'Test', scenes: [{ id: 'scene', title: 'Scene', kind: 'room', utteranceIds: [], duration: 3 }], tracks: [{ id: 'V1', kind: 'frame', label: 'Frame', order: 1, locked }, { id: 'V2', kind: 'image', label: 'Image', order: 2, locked: true }], clips: [{ id: 'frame', sceneId: 'scene', trackId: 'V1', kind: 'frame', start: { type: 'scene', offset: 0 }, duration: 3, transform: { x: .5, y: .5, width: .8, opacity: .9 } }], assets: [], utterances: [], stops: [], sequence: [] };
  let changes = 0;
  const panel = Object.create(DirectorPanel.prototype);
  Object.assign(panel, { options: { getProject: () => project, onChange: value => { project = value; changes++; } }, history: [], future: [], selected: new Set(), visible: false, inform: () => {}, refresh: () => {} });
  return { panel, get project() { return project; }, get changes() { return changes; } };
}

test('preview selection does not mutate the project or create an undo operation', () => {
  const f = fixture();
  f.panel.selectClip('frame');
  assert.deepEqual([...f.panel.selected], ['frame']);
  assert.equal(f.panel.sceneId, 'scene');
  assert.equal(f.changes, 0);
  assert.equal(f.panel.history.length, 0);
});

test('preview move merges transforms and commits one reversible project edit', () => {
  const f = fixture(), before = f.project;
  f.panel.updateClip('frame', { transform: { x: .2, y: .3 } }, 'Move object');
  assert.notEqual(f.project, before);
  assert.deepEqual(f.project.clips[0].transform, { x: .2, y: .3, width: .8, opacity: .9 });
  assert.equal(before.clips[0].transform.x, .5);
  assert.equal(f.changes, 1);
  f.panel.undo();
  assert.equal(f.project.clips[0].transform.x, .5);
  f.panel.redo();
  assert.equal(f.project.clips[0].transform.x, .2);
});

test('a locked object cannot be changed through the preview API', () => {
  const f = fixture(true);
  f.panel.updateClip('frame', { transform: { x: .2 } }, 'Move locked object');
  assert.equal(f.changes, 0);
  assert.equal(f.project.clips[0].transform.x, .5);
});

test('moving to a locked or missing owner is rejected, and IDs remain stable', () => {
  const f = fixture();
  f.panel.updateClip('frame', { trackId: 'V2' }, 'Locked target');
  f.panel.updateClip('frame', { sceneId: 'missing' }, 'Missing target');
  assert.equal(f.changes, 0);
  f.panel.updateClip('frame', { id: 'replacement', label: 'Changed' }, 'Label');
  assert.equal(f.project.clips[0].id, 'frame');
  assert.equal(f.project.clips[0].label, 'Changed');
});

test('clean exposure and authored BASE ducking use the same reversible project model', () => {
  const f = fixture();
  f.panel.updateClip('frame', { cleanExposure: 3, duckBaseTo: .005 }, 'Presentation policy');
  assert.equal(f.project.clips[0].cleanExposure, 3);
  assert.equal(f.project.clips[0].duckBaseTo, .005);
  f.panel.undo();
  assert.equal(f.project.clips[0].cleanExposure, undefined);
  assert.equal(f.project.clips[0].duckBaseTo, undefined);
});

test('asset-less audio commands are persisted as one reversible value', () => {
  const f = fixture(), before = f.project;
  f.panel.updateClip('frame', { kind: 'audio', audioCommand: { action: 'duck', channel: 'GAME_THINK', gain: .05 } }, 'Music control');
  assert.deepEqual(f.project.clips[0].audioCommand, { action: 'duck', channel: 'GAME_THINK', gain: .05 });
  assert.equal(before.clips[0].audioCommand, undefined);
  f.panel.undo(); assert.equal(f.project.clips[0].audioCommand, undefined);
  f.panel.redo(); assert.equal(f.project.clips[0].audioCommand.gain, .05);
});

test('every restored sound heard in an ordinary scene is visible in its linear timeline', async () => {
  const {activeClips,clipRange}=await import(timing);
  const markdown=await readFile(new URL('./default-project.md',import.meta.url),'utf8');
  const p=JSON.parse(markdown.replaceAll('\r\n','\n').split('```chronicles-config\n')[1].split('\n```')[0]);
  const panel=Object.create(DirectorPanel.prototype);
  Object.assign(panel,{options:{getProject:()=>p},selectedEvent:''});
  const cues=p.clips.filter(c=>c.event?.startsWith('V1:'));
  assert.ok(cues.length>=30);
  for(const cue of cues){
    panel.sceneId=cue.sceneId;
    const range=clipRange(p,cue),at=range.start+Math.min(.1,(range.end-range.start)/2);
    assert.ok(activeClips(p,cue.sceneId,at).some(c=>c.id===cue.id),cue.id+': expected in playback');
    assert.ok(panel.visibleClips().some(c=>c.id===cue.id),cue.id+': hidden in linear timeline');
  }
});

test('game timelines still isolate the chosen answer branch', () => {
  const f=fixture(),p=f.project;
  p.scenes[0].kind='game';
  p.clips.push({...p.clips[0],id:'correct',event:'CORRECT'},{...p.clips[0],id:'wrong',event:'WRONG'});
  Object.assign(f.panel,{sceneId:'scene',selectedEvent:''});
  assert.deepEqual(f.panel.visibleClips().map(c=>c.id),['frame']);
  f.panel.selectedEvent='CORRECT';assert.deepEqual(f.panel.visibleClips().map(c=>c.id),['frame','correct']);
  f.panel.selectedEvent='__all';assert.deepEqual(f.panel.visibleClips().map(c=>c.id),['frame','correct','wrong']);
});

test('Copy writes selected clips to the system clipboard and preserves the internal clip buffer',async()=>{
  const f=fixture();let text='';
  f.panel.selected.add('frame');f.panel.writeClipboardText=async value=>{text=value;return true;};
  const before=JSON.stringify(f.project);await f.panel.copy();
  assert.deepEqual(JSON.parse(text),{type:'chronicles-clips',version:1,clips:[f.project.clips[0]]});
  assert.deepEqual(f.panel.clipboard,[f.project.clips[0]]);
  assert.notEqual(f.panel.clipboard[0],f.project.clips[0]);
  assert.equal(JSON.stringify(f.project),before);assert.equal(f.changes,0);
});

test('Copy with no selection leaves the system clipboard untouched',async()=>{
  const f=fixture();let writes=0;f.panel.writeClipboardText=async()=>{writes++;return true;};
  await f.panel.copy();assert.equal(writes,0);assert.deepEqual(f.panel.clipboard,[]);
});

test('internal duplication capture never overwrites the system clipboard',async()=>{
  const f=fixture();let writes=0;f.panel.selected.add('frame');
  f.panel.writeClipboardText=async()=>{writes++;return true;};await f.panel.copy(false);
  assert.equal(writes,0);assert.equal(f.panel.clipboard[0].id,'frame');
});
