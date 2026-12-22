import test from 'node:test';
import assert from 'node:assert/strict';
import { createWakeLock } from '../shared/wake_lock.mjs';

const settle = () => new Promise(resolve => setImmediate(resolve));
function phone({ refuse = false, supported = true } = {}) {
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
  const p = { doc, asked: 0, locks: [], refuse };
  const request = async () => {
    p.asked += 1;
    if (p.refuse) throw new Error('NotAllowedError');
    const lock = Object.assign(new EventTarget(), { released: false, async release() { lock.released = true; lock.dispatchEvent(new Event('release')); } });
    p.locks.push(lock);
    return lock;
  };
  p.held = () => p.locks.filter(l => !l.released).length;
  p.lock = createWakeLock({ doc, nav: supported ? { wakeLock: { request } } : {} });
  p.show = state => { doc.visibilityState = state; doc.dispatchEvent(new Event('visibilitychange')); };
  return p;
}

test('экран держится, пока игрок в игре, и отпускается после выхода', async () => {
  const p = phone();
  p.lock.on(); p.lock.on();
  await settle();
  assert.deepEqual([p.asked, p.held()], [1, 1]);
  p.lock.off();
  await settle();
  assert.equal(p.held(), 0);
  p.show('visible');
  await settle();
  assert.equal(p.asked, 1);
});

test('система сняла блокировку в фоне: при возврате запрашиваем снова', async () => {
  const p = phone();
  p.lock.on();
  await settle();
  p.show('hidden');
  await p.locks[0].release();
  await settle();
  assert.equal(p.asked, 1);
  p.show('visible');
  await settle();
  assert.equal(p.held(), 1);
});

test('вышел, пока запрос выполнялся: блокировка не остаётся', async () => {
  const p = phone();
  p.lock.on(); p.lock.off();
  await settle();
  assert.equal(p.held(), 0);
});

test('отказ: игра работает дальше, повтор при следующем касании', async () => {
  const p = phone({ refuse: true });
  p.lock.on();
  await settle();
  p.refuse = false;
  p.doc.dispatchEvent(new Event('pointerup'));
  await settle();
  assert.equal(p.held(), 1);
  p.doc.dispatchEvent(new Event('pointerup'));
  await settle();
  assert.equal(p.asked, 2);
});

test('нет поддержки: молча ничего не делаем', async () => {
  const p = phone({ supported: false });
  p.lock.on(); p.show('visible'); p.lock.off();
  await settle();
});
