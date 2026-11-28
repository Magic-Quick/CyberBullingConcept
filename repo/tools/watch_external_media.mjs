import { fileURLToPath } from 'node:url';

/** Globs include external media, but Vite only watches its root and imported files. */
export function watchExternalMedia(directories = [
  new URL('../../media/interactive/', import.meta.url),
  new URL('../../media/visual/generated/Gui/', import.meta.url),
]) {
  return {
    name: 'chronicles-external-media',
    configureServer(server) {
      // Watch the directories too, so adding/removing an asset invalidates its glob.
      server.watcher.add(directories.map(directory => fileURLToPath(directory)));
    },
  };
}
