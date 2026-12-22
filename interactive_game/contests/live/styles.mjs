// The stylesheet comes with the first contest, like the rest of the code.
// Screens are mounted after it, so they never flash unstyled.
let ready = null;

export function loadStyles() {
  return ready ??= new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = new URL('../core/contest.css?v=ny46', import.meta.url).href;
    link.onload = () => resolve();
    link.onerror = () => { link.remove(); ready = null; reject(new Error('contest.css')); };
    document.head.append(link);
  });
}
