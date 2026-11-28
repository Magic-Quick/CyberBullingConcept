import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import shared from './vite.config.ts';
import { releaseMedia } from './tools/release_media.mjs';

const project = fileURLToPath(new URL('./src/chronicles/trailer-project.md', import.meta.url));

// Same player, controls, director and renderer; only the source project differs.
export default defineConfig({
  ...shared,
  cacheDir: '../scratch/trailer-vite-cache',
  plugins: shared.plugins?.map(plugin =>
    plugin && 'name' in plugin && plugin.name === 'chronicles-release-media'
      ? releaseMedia(project) : plugin),
  resolve: { alias: [{ find: './default-project.md?raw', replacement: project + '?raw' }] },
  build: { ...shared.build, outDir: 'dist-trailer' },
});
