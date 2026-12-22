#!/usr/bin/env node
// Rebuild a universe demo without the author's media library.
// Most of media/ lives only on the author's machine, but every shipped player
// carries the map "source path -> emitted file". This tool restores the library
// from that map into scratch/ and runs the normal Vite build there. The checkout,
// media/ and the shipped players are only read.
//
//   node repo/tools/build_from_shipped_media.mjs --out scratch/ue-new
//   node repo/tools/build_from_shipped_media.mjs --project-from repo/dist-ue-blue-light --out scratch/blue-new
//   --publish     compress only the frames this demo uses and leave out files that the published
//                 site already takes from repo/dist-new-year/assets (as the committed demos do)
//   --src <dir>   take repo/src from another checkout (for a "before" build)
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { compressFrames } from './webp_frames.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const argv = process.argv.slice(2);
const opt = (name, fallback) => { const i = argv.indexOf(name); return i < 0 ? fallback : argv[i + 1]; };
const from = path.resolve(root, opt('--project-from', 'repo/dist-universe-explorer'));
const out = path.resolve(root, opt('--out', 'scratch/universe-explorer'));
const sourceRepo = path.resolve(root, opt('--src', 'repo'));
if (/(^|[\\/])Fin([\\/]|$)/.test(out)) throw new Error('Never write into Fin');

const publish = argv.includes('--publish');
const html = fs.readFileSync(path.join(from, 'index.html'), 'utf8');
/** Balanced object literal around/after `start`, evaluated as plain data. */
function literal(start) {
  let depth = 0, quote = '';
  for (let i = start; i < html.length; i++) {
    const c = html[i];
    if (quote) { if (c === '\\') i++; else if (c === quote) quote = ''; continue; }
    if (c === '`' || c === '"' || c === "'") quote = c;
    else if (c === '{' || c === '[') depth++;
    else if ((c === '}' || c === ']') && --depth === 0) return vm.runInNewContext('(' + html.slice(start, i + 1) + ')', {}, { timeout: 5000 });
  }
  throw new Error('Unbalanced data in ' + from);
}
/** The nearest `={` before a marker that is known to live at the top of the object. */
const dataBefore = marker => { const at = html.indexOf(marker); if (at < 0) throw new Error('Missing ' + marker); return literal(html.lastIndexOf('={', at) + 1); };
const framing = dataBefore('artworks:[');
const manifest = dataBefore('version:`depth-v2');

const files = new Map([...html.matchAll(/([\w$]+)=(?:``\+)?new URL\([`"']([^`"']+)[`"']/g)].map(m => [m[1], m[2]]));
const pools = [path.join(from, 'assets'), ...['repo/dist-new-year/assets', 'assets'].map(d => path.join(root, d))];
const work = path.join(root, 'scratch', 'build-tree-' + path.basename(out));
fs.rmSync(work, { recursive: true, force: true });
// Tracked media first, then everything the shipped page knows about.
fs.cpSync(path.join(root, 'media'), path.join(work, 'media'), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
const repo = path.join(work, 'repo');
for (const name of ['src', 'tools', 'index.html', 'package.json', 'tsconfig.json', 'vite.config.ts', 'vite.universe-explorer.config.ts'])
  fs.cpSync(path.join(sourceRepo, name), path.join(repo, name), { recursive: true, mode: fs.constants.COPYFILE_FICLONE });
let restored = 0; const missing = [];
const wanted = [...html.matchAll(/"((?:\.\.\/)+media\/[^"]+|\.\/assets\/[^"]+)":([\w$]+)/g)]
  .map(([, source, id]) => [path.join(repo, source.startsWith('./') ? 'src' : 'src/chronicles', source), files.get(id)]);
// Direct imports have no key in the map; their emitted name is "<name>-<hash>.<ext>".
for (const [, name, ext] of fs.readFileSync(path.join(repo, 'src/assetsManager.ts'), 'utf8').matchAll(/^import \w+ from '\.\/(assets\/.+)\.(\w+)';/gm))
  wanted.push([path.join(repo, 'src', `${name}.${ext}`), [...files.values()].find(f => path.basename(f).startsWith(path.basename(name) + '-') && f.endsWith('.' + ext))]);
for (const [target, emitted] of wanted) {
  if (!emitted) continue;
  // A page with compressed frames still names their sources: take the original while any player has it.
  const names = [path.basename(emitted).replace(/\.webp$/, path.extname(target)), path.basename(emitted)];
  const found = names.flatMap(name => pools.map(p => path.join(p, name))).find(f => fs.existsSync(f));
  if (!found) { missing.push(path.relative(work, target)); continue; }
  if (fs.existsSync(target)) continue;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(found, target, fs.constants.COPYFILE_FICLONE); restored++;
}
// Every video in the library is bundled; one that the shipped page never had would only add weight.
const known = new Set(wanted.map(([target]) => target)), library = path.join(work, 'media/interactive');
for (const name of fs.readdirSync(library, { recursive: true }))
  if (/\.(mp4|webm)$/i.test(name) && !known.has(path.join(library, name))) fs.rmSync(path.join(library, name));
const gui = path.join(work, 'media/visual/generated/Gui');
for (const [name, data] of [['framing/framing.json', framing], ['depth-parallax/manifest.json', manifest]]) {
  fs.mkdirSync(path.dirname(path.join(gui, name)), { recursive: true });
  fs.writeFileSync(path.join(gui, name), JSON.stringify(data));
}
fs.symlinkSync(path.join(root, 'repo/node_modules'), path.join(repo, 'node_modules'), 'dir');
if (argv.includes('--project-from')) {
  // The shipped page embeds its own project text; use it instead of the checkout's demo.
  const at = html.search(/chronicles-config(?:\\r)?\s*(?:\\n)?\s*\{(?:\\r)?\s*(?:\\n)?\s*"schemaVersion"/);
  const open = html.lastIndexOf('=`', at) + 1; let end = open + 1;
  while (html[end] !== '`') end += html[end] === '\\' ? 2 : 1;
  fs.writeFileSync(path.join(repo, 'src/chronicles/universe-explorer-project.md'), vm.runInNewContext(html.slice(open, end + 1)));
}
console.log(`[restore] ${restored} media files${missing.length ? `, ${missing.length} not found: ${missing.slice(0, 5).join(', ')}` : ''}`);
const run = args => { const r = spawnSync(process.execPath, args, { cwd: repo, stdio: 'inherit', env: { ...process.env, WEBP_CACHE: path.join(root, 'scratch', 'webp-cache'), ...(publish ? { FRAME_WEBP: '0' } : {}) } }); if (r.status) process.exit(r.status ?? 1); };
if (argv.includes('--typecheck')) run(['node_modules/typescript/bin/tsc', '--noEmit']);
run(['node_modules/vite/bin/vite.js', 'build', '--config', 'vite.universe-explorer.config.ts', '--configLoader', 'native', '--logLevel', 'warn']);
run(['tools/patch_html.js', '--candidate', '--dist=dist-universe-explorer']);
const built = path.join(repo, 'dist-universe-explorer');
if (publish) await compressFrames([built], { usedOnly: true });
const shared = path.join(root, 'repo/dist-new-year/assets');
// Files the demo already carried stay with it, even if the shared folder has them by now.
const own = new Set(publish && fs.existsSync(path.join(out, 'assets')) ? fs.readdirSync(path.join(out, 'assets')) : []);
fs.rmSync(out, { recursive: true, force: true });
fs.cpSync(built, out, { recursive: true, mode: fs.constants.COPYFILE_FICLONE, filter: file => !publish || path.dirname(file) !== path.join(built, 'assets') || own.has(path.basename(file)) || !fs.existsSync(path.join(shared, path.basename(file))) });
console.log('[build] ' + path.relative(root, out));
