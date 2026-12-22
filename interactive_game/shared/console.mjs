// The remote as a handheld console: key slots, the laptop keyboard, vibration,
// text size and the phone's on-screen keyboard. No game rules here.

export const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ''));

// The console always has keys A–D. An option that is no longer offered (a wrong
// answer) or never was stays as a dead key, so the letters keep their places.
export function keySlots(options, seen = []) {
  const live = new Set(options.map(o => o.id));
  const all = new Map([...seen, ...options].map(o => [o.id, o.label]));
  if ([...all.keys()].every(id => /^[A-D]$/.test(id))) {
    for (const id of 'ABCD') if (!all.has(id)) all.set(id, '');
  }
  return [...all].map(([id, label]) => ({ id, label, off: !live.has(id) })).sort((a, b) => (a.id < b.id ? -1 : 1));
}

// Which option a key press means: letters A–D or numbers 1–4. With the Russian
// layout on, the letter printed on the key counts (event.code).
export function answerKey(event, ids) {
  if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return null;
  if (event.target?.closest?.('input, textarea, select, [contenteditable]')) return null;
  const digit = /^(?:Digit|Numpad)([1-9])$/.exec(event.code || '')?.[1];
  if (digit) return ids[digit - 1] ?? null;
  const letter = /^[a-z]$/i.test(event.key || '') ? event.key.toUpperCase() : /^Key([A-Z])$/.exec(event.code || '')?.[1];
  return ids.includes(letter) ? letter : null;
}

// A short buzz when a question opens and when the host confirms the answer.
// iPhones have no vibration; people who asked for less motion do not get it.
export function createPulse({ vibrate = ms => navigator.vibrate?.(ms), quiet = () => false } = {}) {
  let question = '';
  let status = null;
  return (nextQuestion, nextStatus) => {
    const opened = nextQuestion && nextQuestion !== question;
    const confirmed = nextStatus === 'accepted' && (status === 'sending' || status === 'waiting');
    question = nextQuestion;
    status = nextStatus;
    if (quiet()) return;
    if (opened) vibrate(60);
    else if (confirmed) vibrate(25);
  };
}

// A key goes down under the finger at once: on touch screens :active is late.
export function showPress(doc) {
  let down = null;
  const up = () => { down?.classList.remove('is-down'); down = null; };
  doc.addEventListener('pointerdown', event => {
    up();
    down = event.target.closest?.('.key, .plate, .pixel-card, .row') ?? null;
    down?.classList.add('is-down');
  });
  for (const type of ['pointerup', 'pointercancel']) doc.addEventListener(type, up);
}

// The part of the page left above the on-screen keyboard, or null without one.
// `full` is the tallest view seen at this width. A pinch zoom is not a keyboard.
export function aboveKeyboard({ full, height, top = 0, scale = 1, typing }) {
  if (!typing || scale > 1.05 || full - height < 120) return null;
  return { top: Math.round(top), height: Math.round(height) };
}

export function watchKeyboard(root, { win = window, doc = document } = {}) {
  const view = win.visualViewport;
  if (!view || !win.matchMedia('(pointer: coarse)').matches) return;
  let width = 0;
  let full = 0;
  const update = () => {
    if (win.innerWidth !== width) { width = win.innerWidth; full = 0; }
    full = Math.max(full, view.height, win.innerHeight);
    // Losing focus is not the end: the layout may move only when the keyboard is
    // really gone, or the tap on «Отправить» would miss the button.
    const was = root.classList.contains('has-keyboard');
    const box = aboveKeyboard({
      full, height: view.height, top: view.offsetTop, scale: view.scale,
      typing: was || Boolean(doc.activeElement?.matches?.('input, textarea')),
    });
    root.classList.toggle('has-keyboard', Boolean(box));
    if (box) {
      root.style.setProperty('--view-height', `${box.height}px`);
      root.style.setProperty('--view-top', `${box.top}px`);
    } else if (was) {
      root.style.removeProperty('--view-height');
      root.style.removeProperty('--view-top');
      win.scrollTo(0, 0);       // iOS leaves the page shifted
    }
  };
  view.addEventListener('resize', update);
  view.addEventListener('scroll', update);
  doc.addEventListener('focusin', update);
}

// The largest text that fits the screen without scrolling.
const SIZES = [24, 22, 20, 18, 17, 16, 15, 14];
export function fitText(box, sizes = SIZES) {
  for (const size of sizes) {
    box.style.fontSize = `${size}px`;
    if (box.scrollHeight <= box.clientHeight) return size;
  }
  return sizes.at(-1);
}
