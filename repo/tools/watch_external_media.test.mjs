import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, unlink, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';
import { watchExternalMedia } from './watch_external_media.mjs';

test('external media additions and removals refresh an already transformed asset glob', async () => {
  const scratch = fileURLToPath(new URL('../../scratch/', import.meta.url));
  await mkdir(scratch, { recursive: true });
  const fixture = await mkdtemp(join(scratch, 'media-watch-test-'));
  const root = join(fixture, 'app'), media = join(fixture, 'media');
  await mkdir(root); await mkdir(media);
  await writeFile(join(root, 'assets.js'), 'export const files=import.meta.glob("../media/*.mp3",{query:"?url",import:"default",eager:true});');
  const server = await createServer({ configFile: false, root,
    plugins: [watchExternalMedia([pathToFileURL(media)])],
    server: { host: '127.0.0.1', port: 0, fs: { allow: [fixture] } },
  });
  try {
    await server.listen();
    const url = `http://127.0.0.1:${server.httpServer.address().port}/assets.js`;
    const transformed = async () => (await fetch(url)).text();
    assert.doesNotMatch(await transformed(), /added-after-start/);
    // Wait for Chokidar's initial directory inventory before creating the file.
    await waitFor(async () => Object.keys(server.watcher.getWatched()).some(directory => resolve(directory) === resolve(media)));
    const added = join(media, 'added-after-start.mp3');
    await writeFile(added, 'local regression fixture');
    await waitFor(async () => /added-after-start/.test(await transformed()));
    await unlink(added);
    await waitFor(async () => !/added-after-start/.test(await transformed()));
  } finally {
    await server.close();
    assert.equal(dirname(resolve(fixture)), resolve(scratch));
    await rm(fixture, { recursive: true, force: true });
  }
});

async function waitFor(check) {
  const deadline = Date.now() + 5000;
  while (Date.now() < deadline) {
    if (await check()) return;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail('Vite did not refresh the external asset glob');
}
