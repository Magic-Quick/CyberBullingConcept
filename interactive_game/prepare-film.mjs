// Keep prepared media alive across film iframe remounts in this host tab.
// Only original public URLs may be passed to participants.
const media = window.oscarMedia = new Map();
const original = new Map();
export const publicMedia = url => original.get(url) ?? url;
let controller;
let total = 0;

export function stopPreparation() {
  controller?.abort();
  controller = undefined;
}

async function download(url, signal) {
  const response = await fetch(url, { signal: AbortSignal.any([signal, AbortSignal.timeout(90000)]) });
  if (!response.ok) throw Error(String(response.status));
  return response;
}

export function prepareFilm(button, path) {
  const ready = () => total > 0 && media.size === total;
  function refresh() {
    button.disabled = ready();
    button.textContent = ready() ? 'Фильм загружен · 100%' : 'Загрузить фильм заранее';
  }
  refresh();
  button.onclick = async () => {
    if (controller) {
      stopPreparation();
      refresh();
      return;
    }
    const job = controller = new AbortController();
    const { signal } = job;
    button.textContent = 'Проверка файлов · Отменить';
    try {
      const film = new URL(path, location.href);
      const html = await (await download(film, signal)).text();
      // package_site flattens the asset directory and inserts a base tag.
      const base = new URL(html.match(/<base href="([^"]+)"/)?.[1] ?? '.', film);
      if (base.origin !== location.origin) throw Error('Unexpected base');
      const files = new Set([...html.matchAll(/assets\/[\w.-]+\.(?:mp4|webm|mp3|wav|ogg|webp|png|jpe?g|svg|ttf|woff2?)/g)]
        .map(match => new URL(match[0], base).href));
      // The presentation and the clips of the archive are pages with everything inside.
      const pages = new Set([...html.matchAll(/media\/interactive\/new_year_2027\/clips\/[\w.-]+\.html/g)]
        .map(match => new URL('../../' + match[0], film).href));
      for (const page of pages) files.add(page);
      if (!files.size) throw Error('Empty film');
      total = files.size;
      const queue = [...files].filter(url => !media.has(url));
      queue.sort((a,b) => Number(b.includes('oscar-disclaimer-')) - Number(a.includes('oscar-disclaimer-')));
      async function worker() {
        while (!signal.aborted && queue.length) {
          const url = queue.shift();
          try {
            const blob = await (await download(url, signal)).blob();
            if (signal.aborted) return;
            if (!blob.size || (blob.type.startsWith('text/html') && !pages.has(url))) throw Error('Invalid media');
            const local = URL.createObjectURL(blob);
            media.set(url, local);
            original.set(local, url);
          } catch {
            if (signal.aborted) return;
          }
          button.textContent = 'Загрузка ' + Math.floor(100 * media.size / total) + '% · Отменить';
        }
      }
      await Promise.all([worker(), worker(), worker()]);
      if (!signal.aborted) {
        refresh();
        if (!ready()) button.textContent = 'Не загружено ' + (total-media.size) + ' · Повторить';
      }
    } catch {
      if (!signal.aborted) button.textContent = 'Ошибка загрузки · Повторить';
    } finally {
      if (controller === job) controller = undefined;
    }
  };
}
