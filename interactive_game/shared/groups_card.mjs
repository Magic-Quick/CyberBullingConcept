// The card of «Лорд делит на группы»: a column for every group, the lord's line
// below, two buttons for the host. Draws only; host.mjs drives it. Names and
// nicknames are typed by people, so they go in as text, never as HTML.

// The look comes from the host page (playbox-host.css); the card stands inside the film.
const VARIABLES = ['--bg-card', '--border-bright', '--cyan', '--cyan-glow', '--muted', '--text'];
const SIZES = [1, .9, .8, .75, .7, .65, .6, .55, .5, .45, .4]; // of the card's own text

// add(tag, text, css) puts an element on the card. groups: [{ id, label, names, nickname? }]
export function drawGroups({ card, add }, { groups, late }) {
  const doc = card.ownerDocument, look = getComputedStyle(document.documentElement);
  for (const name of VARIABLES) card.style.setProperty(name, look.getPropertyValue(name));
  const put = (parent, tag, text, css) => {
    const el = doc.createElement(tag);
    el.textContent = text;
    el.style.cssText = css;
    parent.append(el);
    return el;
  };

  // A big group is wider, an empty one is the narrowest and still has room for its option.
  const total = groups.reduce((sum, g) => sum + g.names.length, 0);
  const width = g => Math.max(g.names.length, total * (g.names.length ? .3 : .2), 1);
  const board = add('div', '', 'flex:1 1 0;min-height:0;align-self:stretch;display:grid;gap:.6em;grid-template-rows:minmax(0,1fr);' +
    `grid-template-columns:${groups.map(g => `minmax(0,${width(g)}fr)`).join(' ')}`);
  const columns = new Map(groups.map(g => {
    const box = put(board, 'section', '', 'min-width:0;min-height:0;display:flex;flex-direction:column;gap:.25em;padding:.6em .7em;text-align:left;overflow:hidden;' +
      'border:2px solid var(--border-bright);border-radius:.6em;background:var(--bg-card);color:var(--text);transition:opacity .3s,border-color .3s,box-shadow .3s');
    box.dataset.group = g.id;
    put(box, 'div', `${g.id}. ${g.label}`, 'flex:none;font-size:.72em;line-height:1.2;overflow-wrap:anywhere;overflow:hidden;display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:4');
    const nickname = put(box, 'strong', '', 'display:none;flex:none;font-size:1em;line-height:1.15;overflow-wrap:anywhere;color:var(--cyan)');
    put(box, 'div', `${g.names.length} чел.`, 'flex:none;font-size:.6em;color:var(--muted)');
    const names = put(box, 'div', '', 'flex:1 1 0;min-height:0;overflow:hidden;display:grid;align-content:start;grid-auto-rows:max-content;gap:.1em .7em;font-family:system-ui,sans-serif;line-height:1.2;' +
      'grid-template-columns:repeat(auto-fill,minmax(min(11.5em,100%),1fr))');
    for (const name of g.names) put(names, 'span', name, 'overflow:hidden;text-overflow:ellipsis;white-space:nowrap');
    return [g.id, { box, nickname, names }];
  }));
  if (late) add('div', `Не успели выбрать: ${late}`, 'flex:none;font-size:.6em;color:var(--muted)');
  const caption = add('div', '', 'flex:none;min-height:2.4em;line-height:1.2;max-width:92%;white-space:pre-line;color:#58ffe8;text-shadow:0 0 12px #00f5d477');
  caption.setAttribute('aria-live', 'polite');

  // The same size for all: every name fits without scrolling and as few of them as
  // possible end with «…»; of equal sizes the largest. Small letters only for lack of room.
  function fit() {
    const all = [...columns.values()];
    const tall = () => all.some(({ names }) => names.scrollHeight > names.clientHeight);
    const cut = () => all.reduce((sum, { names }) => sum + [...names.children].filter(el => el.scrollWidth > el.clientWidth).length, 0);
    const set = size => all.forEach(({ names }) => { names.style.fontSize = `${size}em`; });
    let best = { size: SIZES.at(-1), cut: Infinity };
    for (const size of SIZES) {
      if (size < .6 && best.cut < Infinity) break;
      set(size);
      if (!tall() && cut() < best.cut) best = { size, cut: cut() };
    }
    set(best.size);
  }
  const watch = new ResizeObserver(fit);
  watch.observe(board);

  return {
    /** The lord has come to this group; null: he has spoken about all of them. */
    speakAbout(id) {
      for (const [key, { box }] of columns) {
        const now = key === id;
        box.style.opacity = now || id === null ? '1' : '.5';
        box.style.borderColor = now ? 'var(--cyan)' : 'var(--border-bright)';
        box.style.boxShadow = now ? '0 0 1.2em var(--cyan-glow)' : 'none';
        box.toggleAttribute('data-current', now);
      }
    },
    name(id, text) {
      const { nickname } = columns.get(id);
      nickname.textContent = text;
      nickname.style.display = text ? '' : 'none';
      fit();
    },
    say(text) { if (caption.textContent !== text) caption.textContent = text; },
    close: () => watch.disconnect(),
  };
}
