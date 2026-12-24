// The final and the winner on the host stage: neon panels over the Lord's
// close-up, then the winning drawing in a gold frame beside his easel.
// Pictures come from the theme (pixel.show); host-view.mjs mounts a screen for
// the phase and calls update() while it lasts. Layout: pixel/stage.css, in
// units of 1/1920 of the stage width.

import { h, setText, countdown, authorLine } from '../core/dom.mjs?v=px18';
import { uiText } from '../core/messages.ru.mjs?v=px18';
import { levelOf } from '../core/theme.mjs?v=px18';
import { pixelsToCanvas } from './canvas.mjs?v=px18';

const PANEL = { width: 910, height: 600, gap: 46, max: 292 };   // the free part of the finale panel

// The largest square that fits `count` of them, and the columns it takes.
export function gridFor(count, { width, height, gap, max } = PANEL) {
  let best = { side: 0, cols: 1 };
  for (let cols = 1; cols <= count; cols++) {
    const rows = Math.ceil(count / cols);
    const side = Math.floor(Math.min(max, (width - gap * (cols - 1)) / cols, (height - gap * (rows - 1)) / rows));
    if (side > best.side) best = { side, cols };
  }
  return best;
}

const vars = values => Object.entries(values).map(([k, v]) => `--${k}:${v}`).join(';');
const picture = (name, src) => [h('img', { class: 'show-back', src, alt: '' }), h('img', { class: `show-art is-${name}`, src, alt: '' })];

function mount(root, name, src, ...parts) {
  const el = h('div', { class: `show is-${name}` }, ...picture(name, src), h('div', { class: 'show-ui' }, ...parts));
  root.append(el);
  return el;
}

export function mountFinale(root, { v, getView, theme, lord, playerCount }) {
  const t = theme.pixel;
  const ui = (key, values) => uiText(key, theme, values);
  const { side, cols } = gridFor(v.finalists.length);
  const timer = h('span', { class: 'show-time' });
  const items = v.finalists.map(e => {
    const votes = h('em', {});
    return { id: e.id, votes, card: h('div', { class: 'show-card', 'data-id': e.id }, pixelsToCanvas(e.px, t.palette), votes) };
  });
  const voted = h('span', {});
  const meter = h('i');
  const el = mount(root, 'finale', t.show.finale,
    h('div', { class: 'neon show-head' }, h('h2', { text: ui('finale') }), timer),
    h('div', { class: 'neon show-panel' },
      h('div', { class: 'show-grid', style: vars({ side, cols }) }, items.map(i => i.card))),
    h('div', { class: 'show-foot' }, voted, h('div', { class: 'show-meter' }, meter)),
    h('p', { class: 'show-say' }, h('b', { text: `${theme.lord.name}: ` }), lord));
  const stop = countdown(timer, () => getView().endsAt, s => s ?? '');

  return {
    update({ finalists }) {
      const votes = new Map(finalists.map(f => [f.id, f.votes || 0]));
      const top = Math.max(0, ...votes.values());
      const sum = [...votes.values()].reduce((a, b) => a + b, 0);
      const total = Math.max(1, sum, playerCount());
      for (const item of items) {
        const n = votes.get(item.id) || 0;
        setText(item.votes, n);
        item.card.classList.toggle('is-lead', top > 0 && n === top);
      }
      setText(voted, ui('votedCount', { a: sum, b: total }));
      meter.style.width = `${(sum / total) * 100}%`;
    },
    destroy() { stop(); el.remove(); },
  };
}

export function mountWinner(root, { v, theme, lord, teams }) {
  const t = theme.pixel;
  const ui = (key, values) => uiText(key, theme, values);
  const w = v.winner;
  const rest = (v.results || []).filter(r => r.id !== w?.id);
  const small = gridFor(rest.length, { width: 520, height: 96, gap: 16, max: 96 }).side;
  const name = w ? w.authorName || ui('winner') : ui('noEntries');
  // Fit a usual name on one line inside the left exhibition plaque; long names scale down, then wrap.
  const size = Math.round(Math.max(36, Math.min(64, 500 / (name.length * .6))));
  const { award } = levelOf(theme, v.topic);
  const scoreText = v.review === 'guess' ? ui('points', { n: w?.votes ?? 0 }) : ui('votes', { n: w?.votes ?? 0 });
  const topicText = w?.topic != null ? t.prompts[w.topic]?.text : null;
  const note = w ? [award, topicText ? `«${topicText}»` : null, scoreText, rest.some(r => r.votes === w.votes) ? ui('tie') : null] : [award];
  const el = mount(root, 'winner', t.show.winner,
    h('div', { class: 'show-col' },
      w ? h('div', { class: 'show-gold' }, pixelsToCanvas(w.px, t.palette)) : null,
      h('div', { class: 'neon show-win' },
        h('div', { class: 'show-name', style: vars({ size }) },
          h('small', { text: note.filter(Boolean).join(' · ') }),
          w?.authorName ? authorLine(w.authorName, teams[w.team]) : h('p', { class: 'contest-author', text: name }))),
      rest.length ? h('div', { class: 'show-rest', style: vars({ side: small }) },
        rest.map(r => h('div', {}, pixelsToCanvas(r.px, t.palette), String(r.votes)))) : null),
    lord ? h('p', { class: 'show-sub' }, h('b', { text: `${theme.lord.name}: ` }), lord) : null);
  return { update() {}, destroy() { el.remove(); } };
}
