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

const bootSplashHtml = `
  <div id="oscar-boot-splash" style="position:fixed;inset:0;z-index:9999;background:#091321;overflow:hidden">
    <img id="oscar-boot-poster" alt="" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover">
    <video id="oscar-boot-video" autoplay loop muted playsinline preload="auto" style="position:absolute;inset:0;width:100%;height:100%;object-fit:cover"></video>
    <div role="status" aria-live="polite" style="position:absolute;top:16%;left:68.5%;translate:-50% 0;z-index:2;display:inline-flex;align-items:center;gap:12px;padding:12px 30px;border-radius:12px;border:1.5px solid rgba(94,234,255,.78);background:linear-gradient(135deg,rgba(16,12,38,.86),rgba(10,22,46,.88));color:#e9fbff;font:700 clamp(17px,2.4vw,23px)/1.15 Onest,'Segoe UI',Arial,sans-serif;letter-spacing:.03em;text-shadow:0 0 12px rgba(75,232,255,.75);box-shadow:0 8px 26px rgba(0,0,0,.55),0 0 22px rgba(75,232,255,.42),0 0 42px rgba(156,64,255,.28);white-space:nowrap">
      <span aria-hidden="true" style="width:18px;height:18px;border-radius:50%;border:2.5px solid rgba(94,234,255,.24);border-top-color:#5eeaff;border-right-color:#c26dff;box-shadow:0 0 10px rgba(94,234,255,.75);animation:oscar-boot-spin .85s linear infinite;flex-shrink:0"></span>
      <span>Загрузка…</span>
    </div>
    <style>@keyframes oscar-boot-spin{to{transform:rotate(360deg)}}@media(prefers-reduced-motion:reduce){#oscar-boot-video{display:none}#oscar-boot-splash span{animation:none!important}}</style>
    <script>(function(){var u=function(n){return new URL('../../interactive_game/shared/theme-newyear/'+n,location.href).href;};var p=u('intro-sleigh-poster.jpg?v=ny83'),i=document.getElementById('oscar-boot-poster'),v=document.getElementById('oscar-boot-video');if(i)i.src=p;if(v){v.poster=p;v.src=u('intro-sleigh-loop.mp4?v=ny176');}})();</script>
  </div>`;

/** The host page shows «Очки: X / N» before the film is open. Only ids and shows: no texts, no answers. */
const questionList = {
  name: 'new-year-question-list',
  apply: 'build' as const,
  transformIndexHtml: (html: string) => html
    .replace(/<title>.*?<\/title>/, '<title>Новогодний Оскар Playbox</title>')
    .replace('<body>', '<body>' + bootSplashHtml),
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
