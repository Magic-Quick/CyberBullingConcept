// The stylesheets come with the first contest, like the rest of the code.
// Screens are mounted after them, so they never flash unstyled.
let ready = null;

const load = path => new Promise((resolve, reject) => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL(path, import.meta.url).href;
  link.onload = () => resolve();
  link.onerror = () => { link.remove(); reject(new Error(path)); };
  document.head.append(link);
});

export function loadStyles() {
  return ready ??= load('../core/contest.css?v=px17')
    .then(() => load('../pixel/stage.css?v=px17'))
    .catch(error => { ready = null; throw error; });
}
