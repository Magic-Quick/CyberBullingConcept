import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const read = name => readFile(new URL('../' + name, import.meta.url), 'utf8');
const [page, host, transport, room] = await Promise.all(['host.html', 'host.mjs', 'shared/transport.mjs', 'shared/room.mjs'].map(read));

test('до загрузки скриптов на экране уже стоит Лорд на санях, а не чёрная рамка', () => {
  const stage = /<section class="([^"]*)" id="stageFrame">[\s\S]*?<div class="stage-center" id="stageCenter">([\s\S]*?)<\/section>/.exec(page);
  assert.match(stage[1], /\bis-lobby-sleigh\b/);
  const poster = /poster="([^"]+)"/.exec(host)[1];
  assert.ok(stage[2].includes(`src="${poster}"`), 'та же картинка, что у видео: подмена незаметна');
  assert.ok(stage[2].includes('sleigh-loading-badge'), 'до готовности кнопки на экране должна быть неоновая плашка «Загрузка…»');
  assert.ok(!stage[2].includes('<button'), 'кнопка появляется, только когда её можно нажать');
  assert.ok(!stage[2].includes('intro-splash"'), 'coverStage() ищет в .intro-splash кнопку: без неё обновление посреди игры упадёт');
});

test('при перезагрузке посреди игры вместо чёрного экрана поднимается заставка с санями и загрузкой', () => {
  assert.ok(host.includes('sleighSplashMarkup({ loading: true })'), 'coverStage() должен показывать сани с загрузкой вместо чёрного экрана');
});

test('предзагрузка просит ровно те файлы, которые потом импортируются', () => {
  const asked = [...page.matchAll(/<link rel="modulepreload" href="shared\/([^"]+)">/g)].map(m => './' + m[1]);
  const imported = [transport, room].flatMap(code => [...code.matchAll(/(?:from |import\()'(\.\/[^']+)'/g)].map(m => m[1]));
  assert.ok(asked.length > 0);
  for (const file of asked) assert.ok(imported.includes(file), `${file}: версия разошлась с импортом`);
});

test('все карточки итогов, групп и вердикта используют доску и не включают космос', () => {
  assert.ok(host.includes('verdict-board.webp'), 'должен использоваться фон доски verdict-board.webp');
  assert.doesNotMatch(host, /gemini_generated_video_42e28e3d|\.movie-opening video/, 'космоса не должно быть нигде');
});
