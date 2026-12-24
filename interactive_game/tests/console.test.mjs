// The remote as a console: keys, laptop keyboard, vibration, on-screen keyboard.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { keySlots, answerKey, createPulse, aboveKeyboard, fitText, fill } from '../shared/console.mjs';
import { WORDS } from '../shared/remote-words.mjs';

const OPTIONS = [...'ABCD'].map(id => ({ id, label: `вариант ${id}` }));
const press = (key, code, more = {}) => ({ key, code, ...more });

test('вычеркнутый вариант остаётся на своём месте погасшей кнопкой', () => {
  const slots = keySlots(OPTIONS.filter(o => o.id !== 'B'), OPTIONS);
  assert.deepEqual(slots.map(s => [s.id, s.off]), [['A', false], ['B', true], ['C', false], ['D', false]]);
  assert.equal(slots[1].label, 'вариант B');
});

test('опоздавший не видел вычеркнутый вариант: кнопка есть, но погасшая и без слов', () => {
  assert.deepEqual(keySlots(OPTIONS.slice(1))[0], { id: 'A', label: '', off: true });
  assert.ok(keySlots([]).every(s => s.off && !s.label));
});

test('ответ с клавиатуры: буквы, цифры, русская раскладка', () => {
  const ids = [...'ABCD'];
  assert.equal(answerKey(press('b', 'KeyB'), ids), 'B');
  assert.equal(answerKey(press('и', 'KeyB'), ids), 'B');
  assert.equal(answerKey(press('4', 'Digit4'), ids), 'D');
  assert.equal(answerKey(press('1', 'Numpad1'), ids), 'A');
  assert.equal(answerKey(press('e', 'KeyE'), ids), null);
  assert.equal(answerKey(press('5', 'Digit5'), ids), null);
});

test('клавиши не перехватываются в поле ввода, в сочетаниях и при удержании', () => {
  const field = { closest: selector => (selector.includes('textarea') ? {} : null) };
  for (const more of [{ target: field }, { ctrlKey: true }, { metaKey: true }, { altKey: true }, { repeat: true }]) {
    assert.equal(answerKey(press('a', 'KeyA', more), ['A']), null);
  }
});

test('вибрация: начало вопроса и подтверждение голоса, по одному разу', () => {
  const buzz = [];
  const pulse = createPulse({ vibrate: ms => buzz.push(ms) });
  pulse('', null);
  pulse('q1', null); pulse('q1', null);
  assert.equal(buzz.length, 1);
  pulse('q1', 'sending'); pulse('q1', 'accepted'); pulse('q1', 'accepted');
  assert.equal(buzz.length, 2);
  pulse('', null); pulse('q2', null);
  assert.equal(buzz.length, 3);
  pulse('q2', 'accepted');            // back after a reload: the answer was confirmed long ago
  assert.equal(buzz.length, 3);
  const still = createPulse({ vibrate: () => assert.fail('вибрация выключена'), quiet: () => true });
  still('q1', 'sending'); still('q1', 'accepted');
});

test('клавиатура телефона: консоль занимает только место над ней', () => {
  assert.deepEqual(aboveKeyboard({ full: 740, height: 410.4, top: 30, typing: true }), { top: 30, height: 410 });
  assert.equal(aboveKeyboard({ full: 740, height: 410, typing: false }), null);
  assert.equal(aboveKeyboard({ full: 740, height: 680, typing: true }), null, 'это панель браузера');
  assert.equal(aboveKeyboard({ full: 740, height: 410, scale: 1.8, typing: true }), null, 'это увеличение пальцами');
});

test('текст берёт самый крупный размер, который помещается', () => {
  const box = limit => ({ style: {}, clientHeight: 100, get scrollHeight() { return parseInt(this.style.fontSize, 10) > limit ? 101 : 100; } });
  assert.equal(fitText(box(18)), 18);
  assert.equal(fitText(box(1)), 14, 'мельче 14 px не бывает, дальше экран прокручивается');
});

test('подстановка в слова и поле ввода не мельче 16 px', () => {
  assert.equal(fill(WORDS.player, { number: '07', name: 'Аня' }), '#07 Аня');
  const css = readFileSync(new URL('../shared/remote.css', import.meta.url), 'utf8');
  assert.ok(Number(/\.field \{[^}]*font: 400 (\d+)px/.exec(css)[1]) >= 16, 'иначе iPhone увеличит страницу');
});

test('картинки пульта, взятые у фильма, попадают на сайт', () => {
  const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
  const taken = ['remote-shell-ny27.css', 'boxy/remote.css', 'remote.css', 'remote-theme.css']
    .flatMap(file => [...read(`../shared/${file}`).matchAll(/url\('(?:\.\.\/)+media\/interactive\/millionaire\/graphics\/([^']+)\.svg'\)/g)].map(m => m[1]));
  assert.ok(taken.length > 0);
  const packager = read('../../tools/package_site.py');
  for (const name of new Set(taken)) assert.ok(packager.includes(`'${name}'`), `${name}.svg нет в tools/package_site.py: на сайте будет 404`);
});
