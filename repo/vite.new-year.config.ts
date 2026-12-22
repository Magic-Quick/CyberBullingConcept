import { defineConfig } from 'vite';
import { fileURLToPath } from 'node:url';
import shared from './vite.config.ts';
import { releaseMedia } from './tools/release_media.mjs';

const project = fileURLToPath(new URL('./src/chronicles/new-year-project.md', import.meta.url));

// The same Chronicles renderer and transport, with a different authored project.
export default defineConfig({
  ...shared,
  cacheDir: '../scratch/new-year-vite-cache',
  plugins: shared.plugins?.map(plugin =>
    plugin && 'name' in plugin && plugin.name === 'chronicles-release-media'
      ? releaseMedia(project) : plugin),
  resolve: { alias: [{ find: './default-project.md?raw', replacement: project + '?raw' }] },
  // The JS is inlined into index.html. Emit its intermediate chunk beside
  // index.html so relative media URLs still resolve after inlining.
  build: { ...shared.build, outDir: 'dist-new-year', rollupOptions: {
    ...shared.build?.rollupOptions,
    output: { format: 'iife', inlineDynamicImports: true, entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
  } },
});
