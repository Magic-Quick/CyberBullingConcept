#!/usr/bin/env node
// Lighter film pictures: PNG/JPEG frames of a built player become WebP of the same size.
// Run it on a finished build:
//
//   node repo/tools/webp_frames.mjs repo/dist-new-year                      # one ready build, in place
//   node repo/tools/webp_frames.mjs repo/dist-new-year repo/dist-ue-*       # together: they share files on the site
//   node repo/tools/webp_frames.mjs repo/dist-new-year --to scratch/ny-webp # leave the original alone
// Flags: --quality 82   --used-only (only pictures of the project inside the page)   --dry
//
// Files compressed before are not compressed again: pictures and videos with the same name are taken from the
// last committed build. A new video stays as it is; compress its source by hand.
//
// The author's sources are never touched, only files in the build folder. Depth maps stay lossless:
// WebP blocks would show up as steps on the relief. Needs `cwebp` in PATH (or CWEBP=path), or npm `sharp`.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = fileURLToPath(new URL('../../', import.meta.url));
const MIN_BYTES = 60_000;     // smaller files cost less than one extra request round
const MIN_GAIN = .15;
const TEXT_PSNR = 38;         // screenshots with thin coloured text fall below this and get a finer quality
const FINE_QUALITY = 92;
const stem = name => name.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');

/** source path -> emitted file name, as written by the bundler. */
export function emittedFiles(html) {
  const files = new Map([...html.matchAll(/([\w$]+)=(?:``\+)?new URL\([`"']([^`"']+)[`"']/g)].map(m => [m[1], path.posix.basename(m[2])]));
  const result = new Map();
  for (const [, source, id] of html.matchAll(/"((?:\.\.\/)+media\/[^"]+|\.\/assets\/[^"]+)":([\w$]+)/g)) if (files.has(id)) result.set(source, files.get(id));
  return result;
}
/** Depth maps and interface parts must stay exactly as drawn. */
export function keepsLossless(source, name) {
  return /\/depth-parallax\/|\/images\/gui\//.test(source) || /depth/i.test(name) || /^[0-9a-f]{20}-/.test(name);
}
/** Stems of the pictures that the project embedded in the page really uses. */
export function projectPictures(html) {
  const text = html.slice(Math.max(0, html.search(/chronicles-config(?:\\r)?\s*(?:\\n)?\s*\{/)));
  const used = new Set([...text.matchAll(/\\?"(?:path|key)\\?": ?\\?"([^"\\]+)/g)].map(m => stem(m[1]).toLowerCase()));
  for (const [, keys, , source] of html.matchAll(/\{keys:\[([^\]]*)\]((?:[^{}]|\{[^{}]*\})*?)source:`([^`]+)`/g))
    if ([...keys.matchAll(/`([^`]+)`/g)].some(k => used.has(stem(k[1]).toLowerCase()))) used.add(stem(source).toLowerCase());
  return used;
}
export function replaceNames(html, renamed) {
  let result = html.replace(/[\w.@%+~-]+\.(?:png|jpe?g)(?![\w.])/gi, name => renamed.get(name) ?? name);
  // Names outside ASCII are split by the fast pass; their files are about to be renamed too.
  for (const [name, webp] of renamed) if (/[^\w.@%+~-]/.test(name)) result = result.replaceAll(name, webp);
  return result;
}

/**
 * Pictures and videos of the builds in the last commit, by name. The bundler puts a hash of the source into the
 * name, so the same name means the same source, no matter how it was compressed since.
 */
export function committedMedia(git = (...args) => spawnSync('git', args, { cwd: root, maxBuffer: 2 ** 30 }).stdout) {
  const files = new Map();
  for (const line of String(git('ls-tree', '-r', '-l', '-z', 'HEAD', '--', 'assets', 'repo') ?? '').split('\0')) {
    const [, blob, size, file] = /^\S+ blob (\w+) +(\d+)\t(.*\/assets\/.*|assets\/.*)$/.exec(line) ?? [];
    if (!/-[\w-]{8}\.(webp|mp4)$/.test(file ?? '')) continue;
    const name = path.posix.basename(file), known = files.get(name);
    const own = file.startsWith('repo/dist-new-year/');   // the other players keep some files smaller, for smaller pictures
    if (!known || own || !known.own && Number(size) < known.bytes) files.set(name, { own, bytes: Number(size), read: () => git('cat-file', 'blob', blob) });
  }
  return files;
}
/** A lossy depth map shows up as steps on the relief: only VP8L will do. */
const usable = (name, data) => !/depth/i.test(name) && !/^[0-9a-f]{20}-/.test(name) || data.toString('latin1', 12, 16) === 'VP8L';

const run = (file, args) => new Promise((done, fail) => execFile(file, args, { maxBuffer: 1e7 }, (error, out, err) => error ? fail(error) : done(out + err)));
async function findEncoder() {
  const cwebp = process.env.CWEBP || 'cwebp';
  if (spawnSync(cwebp, ['-version'], { stdio: 'ignore' }).status === 0) {
    const encode = (from, to, q) => run(cwebp, ['-q', String(q), '-m', '6', '-sharp_yuv', '-exact', '-metadata', 'icc', '-print_psnr', from, '-o', to]);
    return async (from, to, q) => {
      const psnr = Number(/PSNR:.*?(?:All|Total):\s*([\d.]+)/.exec(await encode(from, to, q))?.[1] ?? 99);
      if (psnr < TEXT_PSNR && q < FINE_QUALITY) { await encode(from, to, FINE_QUALITY); return FINE_QUALITY; }
      return q;
    };
  }
  try {
    const sharp = (await import('sharp')).default;
    return async (from, to, q) => { await sharp(from).keepIccProfile().webp({ quality: q, effort: 6, smartSubsample: true, exact: true }).toFile(to); return q; };
  } catch { return null; }
}
/** Other pages of the site that may point at the same shared file. */
function otherPages(dirs) {
  const own = new Set(dirs.map(d => path.join(d, 'index.html'))), pages = [];
  // Old drafts and local previews lie in the same folders, but package_site.py names every published page and build.
  const site = fs.readFileSync(path.join(root, 'tools/package_site.py'), 'utf8'), published = name => site.includes(`'${name}'`);
  const add = (dir, test) => { if (fs.existsSync(dir)) for (const f of fs.readdirSync(dir)) if (test.test(f) && (dir !== root || published(f))) pages.push(path.join(dir, f)); };
  add(root, /\.html$/); for (const d of ['game-portal', 'interactive_game', 'universe_explorer']) add(path.join(root, d), /\.(html|mjs|js|css|json)$/);
  for (const d of fs.readdirSync(path.join(root, 'repo'))) if (d.startsWith('dist') && published(d)) add(path.join(root, 'repo', d), /^index\.html$/);
  return pages.filter(p => !own.has(p));
}

export async function compressFrames(folders, { quality = 82, usedOnly = false, dry = false, log = console.log, ready = committedMedia() } = {}) {
  const dirs = folders.map(d => path.resolve(d)).filter(d => fs.existsSync(path.join(d, 'index.html')));
  if (dirs.some(d => /(^|[\\/])Fin([\\/]|$)/.test(d))) throw new Error('Never write into Fin');
  if (!dirs.length) { log('[webp] No build with index.html found'); return null; }
  const encode = await findEncoder();
  const pages = dirs.map(dir => ({ dir, file: path.join(dir, 'index.html'), html: fs.readFileSync(path.join(dir, 'index.html'), 'utf8') }));
  const lossless = new Set(), used = usedOnly ? new Set() : null;
  for (const { html } of pages) {
    const names = usedOnly ? projectPictures(html) : null;
    for (const [source, name] of emittedFiles(html)) {
      if (keepsLossless(source, name)) lossless.add(name);
      if (names?.has(stem(source).toLowerCase())) used.add(name);
    }
  }
  const jobs = [], renamed = new Map(), done = [];
  let before = 0, after = 0, fine = 0, reused = 0;
  for (const { dir } of pages) for (const name of fs.existsSync(path.join(dir, 'assets')) ? fs.readdirSync(path.join(dir, 'assets')) : []) {
    const file = path.join(dir, 'assets', name), bytes = fs.statSync(file).size, webp = name.replace(/\.(png|jpe?g)$/i, '.webp');
    const old = webp !== name || name.endsWith('.mp4') ? ready.get(webp) : undefined, data = old && old.bytes < bytes ? old.read() : undefined;
    if (data && usable(name, data)) {
      before += bytes; after += data.length; reused++;
      if (webp === name) { if (!dry) fs.writeFileSync(file, data); }
      else { renamed.set(name, webp); done.push({ file, name, data }); }
      continue;
    }
    if (/\.(png|jpe?g)$/i.test(name) && bytes >= MIN_BYTES && !lossless.has(name) && !keepsLossless('', name) && (!used || used.has(name))) jobs.push({ file, name, bytes });
  }
  if (!encode && jobs.length) { log(`[webp] Neither cwebp nor sharp found: ${jobs.length} new pictures stay as they are (3-5 times heavier). Install WebP tools and run: node repo/tools/webp_frames.mjs <build folder>`); jobs.length = 0; }
  const cache = path.join(root, 'scratch', 'webp-cache');
  if (!dry) fs.mkdirSync(cache, { recursive: true });
  let next = 0;
  const worker = async () => {
    while (next < jobs.length) {
      const job = jobs[next++], ready = path.join(cache, createHash('sha256').update(fs.readFileSync(job.file)).digest('hex') + `-q${quality}-v1.webp`);
      if (!fs.existsSync(ready)) {
        if (dry) { before += job.bytes; continue; }
        const part = ready + `.${process.pid}.${next}.part`;
        try { if (await encode(job.file, part, quality) !== quality) fine++; } catch (error) { log(`[webp] ${job.name} stays as it is: ${String(error.message).split('\n')[0]}`); fs.rmSync(part, { force: true }); continue; }
        fs.renameSync(part, ready);
      }
      const size = fs.statSync(ready).size;
      if (size > job.bytes * (1 - MIN_GAIN)) continue;
      before += job.bytes; after += size;
      renamed.set(job.name, job.name.replace(/\.[^.]+$/, '.webp'));
      done.push({ ...job, ready });
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, os.cpus().length - 2) }, worker));
  if (dry) { log(`[webp] ${reused} files are ready in the last commit; ${jobs.length} new pictures, ${(jobs.reduce((n, j) => n + j.bytes, 0) / 1e6).toFixed(1)} MB would be compressed`); return { files: jobs.length }; }
  // New files first, then the page, then the leftovers: an interrupted run never leaves a broken page.
  for (const job of done) {
    const target = path.join(path.dirname(job.file), renamed.get(job.name));
    if (job.data) fs.writeFileSync(target, job.data); else fs.copyFileSync(job.ready, target);
  }
  for (const page of pages) { const html = replaceNames(page.html, renamed); if (html !== page.html) fs.writeFileSync(page.file, html); }
  const published = dirs.some(d => path.dirname(d) === path.join(root, 'repo'));
  const others = published ? otherPages(dirs).map(p => fs.readFileSync(p, 'utf8')).join('\n') : '';
  let kept = 0;
  for (const job of done) if (others.includes(job.name)) kept++; else fs.rmSync(job.file);
  log(`[webp] ${reused + jobs.length} files, ${reused} of them compressed before: ${(before / 1e6).toFixed(1)} -> ${(after / 1e6).toFixed(1)} MB` + (fine ? `, ${fine} with fine text at quality ${FINE_QUALITY}` : '') + (kept ? `; ${kept} originals kept for other pages of the site` : ''));
  return { files: done.length, reused, before, after, kept, renamed };
}

if (process.argv[1] && import.meta.url === pathToFileURL(fs.realpathSync(process.argv[1])).href) {
  const argv = process.argv.slice(2), value = new Set(['--quality', '--to']);
  const opt = name => { const i = argv.indexOf(name); return i < 0 ? undefined : argv[i + 1]; };
  let folders = argv.filter((a, i) => !a.startsWith('--') && !value.has(argv[i - 1]));
  if (opt('--to')) {
    if (folders.length !== 1) throw new Error('--to copies exactly one build');
    if (fs.existsSync(opt('--to'))) throw new Error('Already exists: ' + opt('--to'));
    fs.cpSync(folders[0], opt('--to'), { recursive: true, mode: fs.constants.COPYFILE_FICLONE }); folders = [opt('--to')];
  }
  if (!await compressFrames(folders, { quality: Number(opt('--quality') ?? 82), usedOnly: argv.includes('--used-only'), dry: argv.includes('--dry') })) process.exitCode = 1;
}
