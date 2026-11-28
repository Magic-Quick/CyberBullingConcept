import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

/** Keep the editor's full development library; ship only the project's media. */
export function releaseMedia(projectFile = fileURLToPath(new URL('../src/chronicles/default-project.md', import.meta.url))) {
  return {
    name: 'chronicles-release-media',
    apply: 'build',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replace(/\\/g, '/').endsWith('/src/chronicles/assets.ts')) return;
      const markdown = fs.readFileSync(projectFile, 'utf8');
      const match = /^```chronicles-config\s*\n([\s\S]*?)^```/m.exec(markdown);
      if (!match) throw new Error('Missing chronicles project for release media');
      const project = JSON.parse(match[1]);
      // Include the whole project registry, including alternate branches and
      // inactive clips, so editing or skipping games never removes their media.
      const paths = [...new Set(project.assets.map(asset => asset.path)
        .filter(path => typeof path === 'string' && path.startsWith('media/interactive/')))]
        .sort().map(path => '../../../' + path);
      if (!paths.length) throw new Error('Empty release media registry');
      const marker = "import.meta.glob('../../../media/interactive/**/*.{mp3,wav,png,jpg,jpeg,webp,svg}',";
      if (!code.includes(marker)) throw new Error('Release media glob changed; review its production filter');
      return { code: code.replace(marker, `import.meta.glob(${JSON.stringify(paths)},`), map: null };
    },
  };
}
