import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import shared from './vite.config.ts';
import { releaseMedia } from './tools/release_media.mjs';

const project = fileURLToPath(new URL('./src/chronicles/universe-explorer-project.md', import.meta.url));

// Shortened Chronicles demo (AI-Lord intro + 1 rubric "Куклодинг") for Universe Explorer.
export default defineConfig({
  ...shared,
  cacheDir: '../scratch/universe-explorer-vite-cache',
  plugins: shared.plugins?.map(plugin =>
    plugin && 'name' in plugin && plugin.name === 'chronicles-release-media'
      ? releaseMedia(project) : plugin),
  resolve: { alias: [{ find: './default-project.md?raw', replacement: project + '?raw' }] },
  build: {
    ...shared.build,
    outDir: 'dist-universe-explorer',
    rollupOptions: {
      ...shared.build?.rollupOptions,
      output: {
        format: 'iife',
        inlineDynamicImports: true,
        entryFileNames: '[name].js',
        chunkFileNames: '[name]-[hash].js',
      },
    },
  },
});
