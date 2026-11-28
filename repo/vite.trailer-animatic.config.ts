import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import shared from './vite.config.ts';
import { releaseMedia } from './tools/release_media.mjs';

const project = fileURLToPath(new URL('./src/chronicles/trailer-animatic-project.md', import.meta.url));

// Black-card animatic of the trailer: same player, separate project and output.
export default defineConfig({
  ...shared,
  cacheDir: '../scratch/trailer-animatic-vite-cache',
  plugins: shared.plugins?.map(plugin =>
    plugin && 'name' in plugin && plugin.name === 'chronicles-release-media'
      ? releaseMedia(project) : plugin),
  resolve: { alias: [{ find: './default-project.md?raw', replacement: project + '?raw' }] },
  build: { ...shared.build, outDir: 'dist-trailer-animatic' },
});
