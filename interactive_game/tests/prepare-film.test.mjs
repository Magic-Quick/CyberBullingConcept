import test from 'node:test';
import assert from 'node:assert/strict';

test('подготовка фильма повторяет только сбойные файлы и сохраняет ссылки для пультов', async t => {
  const site = 'https://example.test/game/';
  globalThis.window = {};
  globalThis.location = new URL('interactive_game/host.html', site);
  const oldFetch = globalThis.fetch;
  t.after(() => {
    for (const local of window.oscarMedia.values()) URL.revokeObjectURL(local);
    globalThis.fetch = oldFetch;
    delete globalThis.window;
    delete globalThis.location;
  });
  const calls = [];
  globalThis.fetch = async url => {
    if (url instanceof URL) return new Response('<base href="../../"> assets/intro.mp4 assets/intro.mp4 assets/line.mp3');
    calls.push(url);
    if (calls.length === 2) return new Response('', { status: 404 });
    return new Response('media');
  };
  const {prepareFilm, publicMedia} = await import('../prepare-film.mjs');
  const button = {};
  prepareFilm(button, '../repo/dist-new-year/index.html');
  await button.onclick();
  assert.match(button.textContent, /Повторить/);
  assert.equal(button.disabled, false);
  await button.onclick();
  assert.equal(button.disabled, true);
  assert.match(button.textContent, /100%/);
  assert.deepEqual(calls, ['intro.mp4', 'line.mp3', 'line.mp3'].map(file => site + 'assets/' + file));
  for (const [url, local] of window.oscarMedia) assert.equal(publicMedia(local), url);
});
