import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SRC = fileURLToPath(new URL('../src/', import.meta.url));
const stem = file => file.replace(/\\/g, '/').split('/').pop().replace(/\.[^.]+$/, '').toLowerCase();
const literals = text => [...text.matchAll(/(['"`])((?:(?!\1)[^\\\n]){2,200})\1/g)].map(m => m[2]);

/** What a finished film can actually request: its montage, plus names written in the player's code. */
function usage(project) {
  const { assets, ...film } = project;
  const text = JSON.stringify(film);
  const names = new Set(literals(text));
  // Only the chronicles player runs here. Director tools and depth-map lookup keys name media without playing it.
  const skip = new Set(['parallaxAssets.ts', 'parallaxReview.ts', 'DirectorPanel.ts', 'directorAssets.ts']);
  const code = [...['chronicles', 'interactive'].flatMap(dir => fs.readdirSync(path.join(SRC, dir)).map(f => path.join(dir, f))),
    'SoundEffects.ts', ...(text.includes('"randomSound":true') ? ['filmSounds.ts'] : [])]
    .filter(f => /\.ts$/.test(f) && !skip.has(path.basename(f)))
    .flatMap(f => literals(fs.readFileSync(path.join(SRC, f), 'utf8')));
  // Asset families picked at run time by prefix, e.g. the Lord's shuffled music.
  const prefixes = code.filter(s => /^(audio|image|video):.+-$/.test(s));
  const inCode = new Set(code);
  const used = assets.filter(a => names.has(a.id) || inCode.has(a.id) || prefixes.some(p => a.id.startsWith(p)));
  const framing = JSON.parse(fs.readFileSync(path.join(SRC, '../../media/visual/generated/Gui/framing/framing.json'), 'utf8'));
  const usedKeys = new Set(used.map(a => (a.key ?? a.path ?? '').toLowerCase()));
  const paths = new Set([...used.map(a => a.path),
    ...framing.artworks.filter(e => e.keys.some(k => usedKeys.has(k.replace(/^\.\//, '').toLowerCase()))).map(e => e.source)].filter(Boolean));
  const stems = new Set([...names, ...code, ...used.map(a => a.key)].filter(Boolean).map(stem));
  return { paths, stems };
}

/**
 * Keep the editor's full development library; ship only the project's media.
 * `usedOnly` also drops registered media that the finished film never shows or plays,
 * and the original film's library: a viewer would otherwise preload unused videos.
 */
export function releaseMedia(projectFile = fileURLToPath(new URL('../src/chronicles/default-project.md', import.meta.url)), { usedOnly = false } = {}) {
  let cached;
  return {
    name: 'chronicles-release-media',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      const file = id.replace(/\\/g, '/');
      const registry = file.endsWith('/src/chronicles/assets.ts');
      const library = usedOnly && file.endsWith('/src/assetsManager.ts');
      if (!registry && !library) return;
      if (!cached) {
        const markdown = fs.readFileSync(projectFile, 'utf8');
        const match = /^```chronicles-config\s*\n([\s\S]*?)^```/m.exec(markdown);
        if (!match) throw new Error('Missing chronicles project for release media');
        const project = JSON.parse(match[1]);
        cached = { project, ...(usedOnly && usage(project)) };
      }
      const { project, paths: usedPaths, stems } = cached;
      if (library) {
        let globs = 0;
        const next = code.replace(/import\.meta\.glob\(\[([\s\S]*?)\]/g, (_, list) => {
          globs++;
          const patterns = literals(list);
          const files = fs.globSync(patterns.filter(p => !p.startsWith('!')), { cwd: SRC, exclude: patterns.filter(p => p.startsWith('!')).map(p => p.slice(1)) })
            .map(f => './' + f.replace(/\\/g, '/').replace(/^\.\//, '')).filter(f => stems.has(stem(f))).sort();
          if (!files.length) return "import.meta.glob(['./assets/none']";
          return 'import.meta.glob(' + JSON.stringify(files);
        });
        if (globs !== 2) throw new Error('Library globs changed; review the production filter');
        return { code: next, map: null };
      }
      // Without usedOnly include the whole project registry, including alternate branches
      // and inactive clips, so editing or skipping games never removes their media.
      const registered = [...new Set(project.assets.map(asset => asset.path).filter(p => typeof p === 'string'))]
        .filter(p => !usedOnly || usedPaths.has(p));
      const paths = registered.filter(p => p.startsWith('media/interactive/')).sort().map(p => '../../../' + p);
      if (!paths.length) throw new Error('Empty release media registry');
      const only = (marker, list) => {
        if (!code.includes(marker)) throw new Error('Release media glob changed; review its production filter');
        code = code.replace(marker, `import.meta.glob(${JSON.stringify(list)},`);
      };
      only("import.meta.glob('../../../media/interactive/**/*.{mp3,wav,png,jpg,jpeg,webp,svg}',", paths);
      if (usedOnly) {
        only("import.meta.glob('../../../media/interactive/**/*.{mp4,webm}',", paths.filter(p => /\.(mp4|webm)$/.test(p)));
        only("import.meta.glob('../../../media/visual/generated/Gui/**/*.{png,jpg,jpeg,webp,svg}',",
          [...usedPaths].filter(p => p.startsWith('media/visual/generated/Gui/')).sort().map(p => '../../../' + p));
      }
      return { code, map: null };
    },
  };
}
