import test from 'node:test';
import assert from 'node:assert/strict';
import { emittedFiles, keepsLossless, projectPictures, replaceNames } from './webp_frames.mjs';

const url = name => 'new URL(`assets/' + name + '`,document.baseURI).href';
const html = 'var a=' + url('throne-AbCdEf12.png') + ',b=' + url('0148b83ca8e5d63d919c-CiZ1hgKe.png') + ',c=' + url('gui_btn-XXXXXXXX.png') +
  ',m={"../../../media/interactive/ny/throne.png":a,"../../../media/visual/generated/Gui/depth-parallax/0148b83ca8e5d63d919c.png":b,"./assets/images/gui/gui_btn.png":c}' +
  ',f=[{keys:[`Hero_Face`],position:[.5,.1],portrait:{focus:[.1,.2]},source:`media/visual/generated/Gui/framing/hero_wide.webp`}],p=`\\`\\`\\`chronicles-config\\n{"assets":[{"path": "media/interactive/ny/throne.png"},{"key": "hero_face"}]}`';

test('emitted files are matched with their sources', () => {
  assert.equal(emittedFiles(html).get('../../../media/interactive/ny/throne.png'), 'throne-AbCdEf12.png');
  assert.equal(emittedFiles(html).size, 3);
});
test('depth maps and interface parts are never compressed with losses', () => {
  const kept = [...emittedFiles(html)].filter(([source, name]) => keepsLossless(source, name)).map(([, name]) => name);
  assert.deepEqual(kept, ['0148b83ca8e5d63d919c-CiZ1hgKe.png', 'gui_btn-XXXXXXXX.png']);
  assert.equal(keepsLossless('', 'kovcheg_ship_fg_depth-1234abcd.png'), true);
  assert.equal(keepsLossless('../../../media/interactive/ny/throne.png', 'throne-AbCdEf12.png'), false);
});
test('only emitted names change, source paths of the project stay', () => {
  const next = replaceNames(html + 'x-throne-AbCdEf12.png', new Map([['throne-AbCdEf12.png', 'throne-AbCdEf12.webp']]));
  assert.ok(next.includes('assets/throne-AbCdEf12.webp`')); assert.ok(next.includes('ny/throne.png'));
  assert.ok(next.includes('x-throne-AbCdEf12.png'), 'a longer name is another file');
  assert.equal(replaceNames('a/Экран-12345678.png', new Map([['Экран-12345678.png', 'Экран-12345678.webp']])), 'a/Экран-12345678.webp');
});
test('pictures of the embedded project include their wide versions', () => {
  const used = projectPictures(html);
  assert.ok(used.has('throne') && used.has('hero_face') && used.has('hero_wide')); assert.equal(used.has('gui_btn'), false);
});
