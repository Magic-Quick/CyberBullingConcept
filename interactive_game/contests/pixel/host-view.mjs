// Pixel contest on the host stage — what the whole call sees. Anonymous
// until the reveal. Reads hostView() locally; no network.

import { h, setText, applyThemeCss, countdown, authorLine } from '../core/dom.mjs?v=ny51';
import { uiText } from '../core/messages.ru.mjs?v=ny51';
import { pickLine } from '../core/theme.mjs?v=ny51';
import { drawPixels, pixelsToCanvas } from './canvas.mjs?v=ny51';
import { GRID } from './logic.mjs?v=ny51';

const LINE_FOR = { collect: 'drawing', review: 'duel', finale: 'finale', reveal: 'winner', done: 'winner' };

export function mountPixelHost(root, { getView, theme, teams = [], playerCount = () => 0, intervalMs = 250 }) {
  const t = theme.pixel;
  const ui = (key, vars) => uiText(key, theme, vars);
  applyThemeCss(root, theme);
  root.classList.add('contest', 'contest-stage');
  const kicker = h('p', { class: 'contest-kicker', text: t.rubricTitle });
  const title = h('h2', { class: 'contest-title' });
  const timer = h('span', { class: 'contest-timer' });
  const main = h('div', { class: 'stage-main' });
  const subtitle = h('p', { class: 'contest-subtitle' });
  root.replaceChildren(kicker, title, timer, main, subtitle);

  let key = null;
  let refs = {};
  let wallSig = '';
  const stopTimer = countdown(timer, () => getView().endsAt, s => (s == null ? '' : ui('seconds', { s })));

  function lordLine(phase, winner) {
    const result = phase === 'done' || phase === 'reveal';
    const group = result && !winner ? 'empty' : result && !winner.authorName ? 'anonymous' : LINE_FOR[phase];
    const lines = t.lines[group] ?? t.lines[LINE_FOR[phase] ?? 'intro'];
    const line = pickLine(lines, () => 0);
    const text = line.text.replace('{author}', () => winner?.authorName ?? '');
    subtitle.replaceChildren(h('b', { text: `${theme.lord.name}: ` }), text);
  }

  // Size of a drawing that fits `count` of them in one row of the free space.
  function fit(count, reserve, max) {
    const byHeight = main.clientHeight - reserve;
    const byWidth = (main.clientWidth - 24 * (count - 1)) / Math.max(1, count);
    return Math.max(48, Math.min(max, byHeight, byWidth));
  }

  function build(v) {
    refs = {};
    wallSig = '';
    lordLine(v.phase, v.winner);
    setText(kicker, v.phase === 'ready' ? '' : t.rubricTitle);
    switch (v.phase) {
      case 'collect': {
        setText(title, t.prompts[v.topic ?? 0]?.text ?? '');
        const wall = h('canvas', { class: 'stage-wall' });
        const count = h('p', { class: 'contest-note' });
        main.replaceChildren(h('div', { class: 'stage-wall-box' }, wall, count));
        refs = { wall, count };
        break;
      }
      case 'review': {
        setText(title, ui('round', { a: v.round, b: v.rounds }));
        const meter = h('div', { class: 'stage-meter' }, h('i'));
        const done = h('p', { class: 'contest-note' });
        main.replaceChildren(h('div', { style: { display: 'grid', gap: '12px', justifyItems: 'center' } }, meter, done));
        refs = { meter: meter.firstChild, done };
        break;
      }
      case 'finale': {
        setText(title, ui('pick'));
        const size = fit(v.finalists.length, 32, 220);
        const items = v.finalists.map(e => {
          const votes = h('span', { class: 'contest-note' });
          const card = h('div', { class: 'stage-card', 'data-id': e.id }, pixelsToCanvas(e.px, t.palette, size), votes);
          return { id: e.id, card, votes };
        });
        main.replaceChildren(...items.map(i => i.card));
        refs = { items };
        break;
      }
      case 'reveal':
      case 'done': {
        const w = v.winner;
        setText(title, ui(w ? 'winner' : 'noEntries'));
        const rest = (v.results || []).slice(1);
        const big = fit(1, 84, 320);
        const small = Math.min(big / 2, fit(rest.length + 2, 32, 120));
        main.replaceChildren(
          w ? h('div', { class: 'stage-card is-winner' }, pixelsToCanvas(w.px, t.palette, big),
            w.authorName ? authorLine(w.authorName, teams[w.team]) : null,
            h('span', { class: 'contest-note', text: ui('votes', { n: w.votes }) })) : null,
          ...rest.map(r => h('div', { class: 'stage-card' }, pixelsToCanvas(r.px, t.palette, small),
            h('span', { class: 'contest-note', text: ui('votes', { n: r.votes }) }))));
        break;
      }
      default:
        setText(title, t.rubricTitle);
        main.replaceChildren();
    }
  }

  // The wall: every drawing on one canvas, redrawn only when a drawing changes.
  function drawWall(v) {
    const list = v.entries;
    const room = `${main.clientWidth}x${main.clientHeight}`;
    const sig = `${room}|${list.map(e => e.id + e.px).join('|')}`;
    if (sig === wallSig) return;
    wallSig = sig;
    const cols = Math.max(4, Math.min(12, Math.ceil(Math.sqrt(list.length * 2.5))));
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const cell = GRID + 2;
    const canvas = refs.wall;
    canvas.width = cols * cell;
    canvas.height = rows * cell;
    // Fill the free space (image-rendering: pixelated keeps it crisp); leave room for the counter.
    const scale = Math.max(1, Math.min(main.clientWidth / canvas.width, (main.clientHeight - 28) / canvas.height));
    canvas.style.width = `${canvas.width * scale}px`;
    canvas.style.height = `${canvas.height * scale}px`;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    list.forEach((e, i) => drawPixels(ctx, e.px, t.palette, (i % cols) * cell + 1, Math.floor(i / cols) * cell + 1, 1));
  }

  function update(v) {
    if (v.phase === 'collect' && refs.wall) {
      drawWall(v);
      setText(refs.count, ui('count', { n: v.n }));
    } else if (v.phase === 'review' && refs.meter) {
      const total = Math.max(1, playerCount());
      refs.meter.style.width = `${Math.min(100, Math.round(((v.done || 0) / total) * 100))}%`;
      setText(refs.done, ui('done', { a: v.done || 0, b: total }));
    } else if (v.phase === 'finale' && refs.items) {
      const votes = new Map(v.finalists.map(f => [f.id, f.votes]));
      for (const item of refs.items) setText(item.votes, ui('votes', { n: votes.get(item.id) || 0 }));
    }
  }

  const tick = () => {
    const v = getView();
    const k = JSON.stringify([v.phase, v.round, v.topic, (v.finalists || []).map(f => f.id), v.winner?.id ?? null]);
    if (k !== key) { key = k; build(v); }
    update(v);
  };
  tick();
  const id = setInterval(tick, intervalMs);

  return { refresh: tick, destroy() { clearInterval(id); stopTimer(); root.replaceChildren(); } };
}
