// Tiny DOM helpers for contest screens. Screens build their DOM once per
// phase and then update text, classes and attributes in place: no innerHTML
// on updates, so a button is never replaced between press and release
// (issue #6). Text from players always goes in through textContent.

export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs || {})) {
    if (value == null || value === false) continue;
    if (key === 'class') el.className = value;
    else if (key === 'text') el.textContent = value;
    else if (key === 'style' && typeof value === 'object') Object.assign(el.style, value);
    else if (key.startsWith('data-')) el.setAttribute(key, value);
    else if (key in el && typeof value !== 'string') el[key] = value;
    else el.setAttribute(key, value === true ? '' : value);
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return el;
}

export function setText(el, text) {
  const value = String(text ?? '');
  if (el.textContent !== value) el.textContent = value;
}

export function applyThemeCss(root, theme) {
  for (const [key, value] of Object.entries(theme.css || {})) root.style.setProperty(key, value);
}

// One delegated handler on a container that is never rebuilt: it fires on
// the button under the pointer at release, even if a sibling was re-rendered.
export function onPick(container, selector, handler) {
  const listener = event => {
    const target = event.target.closest?.(selector);
    if (!target || !container.contains(target) || target.disabled) return;
    event.preventDefault();
    handler(target, event);
  };
  container.addEventListener('click', listener);
  return () => container.removeEventListener('click', listener);
}

export function secondsLeft(endsAt, now = Date.now()) {
  return endsAt ? Math.max(0, Math.ceil((endsAt - now) / 1000)) : null;
}

// The winner's name with the name and colour of their team. `team` is known
// only in the reveal; teams is the game's list of { name, color }.
export function authorLine(text, team) {
  return h('p', { class: 'contest-author' }, h('span', { text }),
    team ? h('span', { class: 'contest-team', style: { background: team.color }, text: team.name }) : null);
}

// Re-renders a countdown label without touching anything else.
export function countdown(el, getEndsAt, format = s => (s == null ? '' : `${s}`)) {
  const id = setInterval(() => setText(el, format(secondsLeft(getEndsAt()))), 250);
  setText(el, format(secondsLeft(getEndsAt())));
  return () => clearInterval(id);
}
