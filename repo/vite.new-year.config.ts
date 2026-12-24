import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import shared from './vite.config.ts';
import { releaseMedia } from './tools/release_media.mjs';

// NEW_YEAR_PROJECT builds a trial project without touching the real one.
const project = process.argv.includes('oscar') ? fileURLToPath(new URL('./src/chronicles/oscar-project.md', import.meta.url))
  : process.env.NEW_YEAR_PROJECT ? resolve(process.env.NEW_YEAR_PROJECT)
  : fileURLToPath(new URL('./src/chronicles/new-year-project.md', import.meta.url));

/** The host page shows «Очки: X / N» before the film is open. Only ids and shows: no texts, no answers. */
const questionList = {
  name: 'new-year-question-list',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => html.replace(/<title>.*?<\/title>/, '<title>Новогодний Оскар Playbox</title>'),
  generateBundle(this: { emitFile(file: { type: 'asset'; fileName: string; source: string }): void }) {
    const { stops, sequence } = JSON.parse(/^```chronicles-config\s*\n([\s\S]*?)^```/m.exec(readFileSync(project, 'utf8'))![1]);
    const list = sequence.filter((n: { kind: string }) => n.kind === 'stop')
      .map((n: { stopId: string }) => stops.find((s: { id: string }) => s.id === n.stopId))
      .map(({ id, game }: { id: string; game: { show: string; lordFormat?: string; groups?: boolean } }) => ({ id, show: game.show, ...(game.lordFormat && { lordFormat: game.lordFormat }), ...(game.groups && { groups: true }) }));
    this.emitFile({ type: 'asset', fileName: 'questions.json', source: JSON.stringify(list) + '\n' });
  },
};

// The same Chronicles renderer and transport, with a different authored project.
export default defineConfig({
  ...shared,
  cacheDir: '../scratch/new-year-vite-cache',
  plugins: [...shared.plugins!.map(plugin =>
    plugin && 'name' in plugin && plugin.name === 'chronicles-release-media'
      ? releaseMedia(project, { usedOnly: true }) : plugin), questionList],
  define: { ...shared.define, 'import.meta.env.VITE_CHRONICLES_ONLY': 'true' },
  resolve: { alias: [{ find: './default-project.md?raw', replacement: project + '?raw' },
    { find: './MovieApp', replacement: fileURLToPath(new URL('./src/noOriginalFilm.ts', import.meta.url)) }] },
  // The JS is inlined into index.html. Emit its intermediate chunk beside
  // index.html so relative media URLs still resolve after inlining.
  build: { ...shared.build, outDir: 'dist-new-year', rollupOptions: {
    ...shared.build?.rollupOptions,
    output: { format: 'iife', inlineDynamicImports: true, entryFileNames: '[name].js', chunkFileNames: '[name]-[hash].js' },
  } },
});
