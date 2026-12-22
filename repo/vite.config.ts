import { defineConfig } from 'vite';
import { viteSingleFile } from 'vite-plugin-singlefile';
import { watchExternalMedia } from './tools/watch_external_media.mjs';
import { releaseMedia } from './tools/release_media.mjs';
import { webpFrames } from './tools/webp_frames.mjs';

export default defineConfig({
  base: './',
  cacheDir: '../scratch/movie-vite-cache',
  plugins: [
    watchExternalMedia(),
    releaseMedia(),
    viteSingleFile({ useRecommendedBuildConfig: false }),
    webpFrames(),
  ],
  server: {
    host: '0.0.0.0',
    port: 5174,
    strictPort: true,
    fs: {
      allow: ['..'],
    },
  },
  build: {
    target: 'es2020',
    modulePreload: false,
    assetsDir: 'assets',
    rollupOptions: {
      output: {
        format: 'iife',
        inlineDynamicImports: true,
      },
    },
  },
});
