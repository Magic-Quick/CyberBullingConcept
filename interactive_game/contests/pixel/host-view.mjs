import { hostMix } from '../../shared/host-mix.mjs';
// Pixel contest on the host stage — what the whole call sees. Anonymous
// until the reveal. Reads hostView() locally; no network.
// With `pixel.board` in the theme the drawings appear live on the canvas painted
// in that picture and stay there during the duels; with `pixel.show` the final
// and the winner get their own screens (pixel/host-show.mjs).

import { h, setText, applyThemeCss, countdown, authorLine } from '../core/dom.mjs?v=px19';
import { uiText } from '../core/messages.ru.mjs?v=px19';
import { pickLine, levelOf } from '../core/theme.mjs?v=px19';
import { drawPixels, pixelsToCanvas } from './canvas.mjs?v=px19';
import { GRID } from './logic.mjs?v=px19';
import { mountFinale, mountWinner } from './host-show.mjs?v=px19';

const LINE_FOR = { collect: 'drawing', review: 'duel', finale: 'finale', reveal: 'winner', done: 'winner' };

export function mountPixelHost(root, { getView, theme, onPixelAward, teams = [], playerCount = () => 0, intervalMs = 250 }) {
  const t = theme.pixel;
  const ui = (key, vars) => uiText(key, theme, vars);
  applyThemeCss(root, theme);
  root.classList.add('contest', 'contest-stage');
  const board = t.board;
  root.classList.toggle('has-board', Boolean(board));
  const kicker = h('p', { class: 'contest-kicker', text: t.rubricTitle });
  const title = h('h2', { class: 'contest-title' });
  const meta = h('span', { class: 'board-meta' });
  const timer = h('span', { class: 'contest-timer' });
  const main = h('div', { class: 'stage-main' });
  const subtitle = h('p', { class: 'contest-subtitle' });
  const head = h('div', { class: board ? 'stage-head board-head' : 'stage-head' }, kicker, title, board ? meta : null, timer);
  const canvas = board
    ? h('div', { class: 'stage-canvas' }, main)
    : h('div', { class: 'stage-canvas' }, head, main);
  if (board) {
    ['left', 'top', 'width', 'height'].forEach((side, i) => { canvas.style[side] = `${board.area[i]}%`; });
    head.style.left = `${board.area[0]}%`;
    head.style.width = `${board.area[2]}%`;
    root.replaceChildren(h('img', { class: 'stage-board', src: board.src, alt: '' }), head, canvas, subtitle);
  } else root.replaceChildren(canvas, subtitle);
  for (const src of Object.values(t.show || {})) new Image().src = src;   // ready before their phase

  let key = null;
  let refs = {};
  let wallSig = '';
  let show = null;
  let audio = null;
  let voice;
  let spokenAudio = null;
  const stopTimer = countdown(timer, () => getView().endsAt, s => (s == null ? '' : ui('seconds', { s })));

  function stopAudio() {
    if (!audio) return;
    audio.pause();
    voice.dispose();
    audio.currentTime = 0;
    audio = null;
  }

  function speak(url) {
    if (!url) { spokenAudio = null; stopAudio(); return; }
    if (url === spokenAudio) return;
    spokenAudio = url;
    stopAudio();
    if (typeof Audio !== 'function') return;
    audio = new Audio(url);
    voice = hostMix.bind(audio, 'voice');
    audio.play?.()?.catch?.(() => {});
  }

  // `named`: the sentence with the author's name is left out where the name is on the screen anyway.
  function lordEntry(phase, winner, named = true) {
    const result = phase === 'done' || phase === 'reveal';
    const group = result && !winner ? 'empty' : result && !winner.authorName ? 'anonymous' : LINE_FOR[phase];
    const own = levelOf(theme, getView().topic).lines;
    const lines = own[group] ?? own[LINE_FOR[phase] ?? 'intro'];
    const line = pickLine(lines, () => 0);
    const text = named ? line.text : line.text.split(/(?<=[.!?])\s+/).filter(s => !s.includes('{author}')).join(' ');
    return { text: text.replace('{author}', () => winner?.authorName ?? ''), audio: line.audio || null };
  }

  function lordLine(phase, winner) {
    const { text, audio: clip } = lordEntry(phase, winner);
    subtitle.replaceChildren(h('b', { text: `${theme.lord.name}: ` }), text);
    speak(clip);
  }

  // Size of a drawing that fits `count` of them in the free space, in one row or several.
  function fit(count, reserve, max, rowsMax = 1) {
    let best = 0;
    for (let rows = 1; rows <= rowsMax; rows++) {
      const cols = Math.ceil(count / rows);
      const byHeight = (main.clientHeight - 24 * (rows - 1)) / rows - reserve;
      const byWidth = (main.clientWidth - 24 * (cols - 1)) / Math.max(1, cols);
      best = Math.max(best, Math.min(byHeight, byWidth));
    }
    return Math.max(48, Math.min(max, Math.floor(best)));
  }

  // Captions grow with the screen, so shrink the drawings until everything is inside the canvas.
  function shrink(size, render) {
    let result = render(size);
    while (size > 32 && (main.scrollHeight > main.clientHeight + 1 || main.scrollWidth > main.clientWidth + 1)) {
      size = Math.floor(size * .92);
      result = render(size);
    }
    return result;
  }

  // The topic must be readable whole on the shared screen: the words of the bar shrink until it fits.
  let headFit = 1;
  function fitHead(reset = false) {
    if (!board) return;
    if (reset) headFit = 1;
    head.style.setProperty('--fit', headFit);
    while (headFit > .6 && title.scrollWidth > title.clientWidth + 1) {
      headFit = Math.round((headFit - .05) * 100) / 100;
      head.style.setProperty('--fit', headFit);
    }
  }

  function wallBox(...below) {
    const wall = h('canvas', { class: 'stage-wall' });
    main.replaceChildren(h('div', { class: 'stage-wall-box' }, wall, ...below));
    return wall;
  }

  let announced = false;
  function build(v) {
    if (v.phase === 'collect') announced = false;
    if (!announced && v.winner && ['reveal','done'].includes(v.phase)) {
      announced = true;
      onPixelAward?.();
    }
    refs = {};
    wallSig = '';
    show?.destroy();
    show = null;
    if (t.show && v.phase === 'finale') {
      const { text, audio: clip } = lordEntry(v.phase);
      show = mountFinale(root, { v, getView, theme, playerCount, lord: text });
      speak(clip);
      return;
    }
    if (t.show && ['reveal', 'done'].includes(v.phase)) {
      const { text, audio: clip } = lordEntry(v.phase, v.winner, false);
      show = mountWinner(root, { v, theme, teams, lord: text });
      speak(clip);
      return;
    }
    lordLine(v.phase, v.winner);
    // The name of the award belongs to the award itself, not to the minute of drawing.
    const level = levelOf(theme, v.topic);
    setText(meta, '');
    setText(kicker, v.phase === 'collect' ? (board ? (level.name || t.drawTitle) : [t.drawTitle, level.name].filter(Boolean).join(' · ')) : ['reveal', 'done'].includes(v.phase) ? level.award : '');
    switch (v.phase) {
      case 'collect': {
        setText(title, v.review === 'guess' ? ui('guessStage') : t.prompts[v.topic ?? 0]?.text ?? '');
        if (board) {
          refs = { wall: wallBox(), count: meta };
        } else {
          const count = h('p', { class: 'contest-note' });
          refs = { wall: wallBox(count), count };
        }
        break;
      }
      case 'review': {
        setText(title, ui('round', { a: v.round, b: v.rounds }));
        if (board) {
          refs = { wall: wallBox(), done: meta };
        } else {
          const meter = h('div', { class: 'stage-meter' }, h('i'));
          const done = h('p', { class: 'contest-note' });
          refs = { wall: wallBox(meter, done), meter: meter.firstChild, done };
        }
        break;
      }
      case 'finale': {
        setText(title, ui('pick'));
        const items = shrink(fit(v.finalists.length, 32, 220, 3), size => {
          const cards = v.finalists.map(e => {
            const votes = h('span', { class: 'contest-note', text: ui('votes', { n: e.votes || 0 }) });
            const card = h('div', { class: 'stage-card', 'data-id': e.id }, pixelsToCanvas(e.px, t.palette, size), votes);
            return { id: e.id, card, votes };
          });
          main.replaceChildren(...cards.map(i => i.card));
          return cards;
        });
        refs = { items };
        break;
      }
      case 'reveal':
      case 'done': {
        const w = v.winner;
        setText(title, ui(w ? 'winner' : 'noEntries'));
        const rest = (v.results || []).slice(1);
        const smallMax = fit(rest.length, 32, 120, 3);
        shrink(fit(1, 84, 320), big => main.replaceChildren(h('div', { class: 'stage-podium' },
          w ? h('div', { class: 'stage-card is-winner' }, pixelsToCanvas(w.px, t.palette, big),
            w.authorName ? authorLine(w.authorName, teams[w.team]) : null,
            h('span', { class: 'contest-note', text: ui('votes', { n: w.votes }) })) : null,
          rest.length ? h('div', { class: 'stage-rest', style: `grid-template-columns: repeat(${rest.length > 4 ? 3 : rest.length > 2 ? 2 : 1}, auto)` },
            ...rest.map(r => h('div', { class: 'stage-card' }, pixelsToCanvas(r.px, t.palette, Math.min(big / 2, smallMax)),
              h('span', { class: 'contest-note', text: ui('votes', { n: r.votes }) })))) : null)));
        break;
      }
      default:
        setText(title, board ? '' : t.rubricTitle);
        main.replaceChildren();
    }
    fitHead(true);
  }

  // The wall: every drawing on one canvas, redrawn only when a drawing changes.
  function drawWall(v) {
    const list = v.entries.filter(e => !e.out);
    const room = `${main.clientWidth}x${main.clientHeight}`;
    const sig = `${room}|${list.map(e => e.id + e.px).join('|')}`;
    if (sig === wallSig) return;
    wallSig = sig;
    // As large as the free space allows; leave room for the counter.
    const grid = (list[0] ? Math.round(Math.sqrt(list[0].px.length)) : 0) || v.grid || GRID;
    const cell = grid + 1;
    const below = [...refs.wall.parentElement.children].slice(1);   // the captions grow with the screen
    const free = main.clientHeight - below.reduce((sum, el) => sum + el.offsetHeight + 6, 2);
    const scaleFor = n => Math.min(main.clientWidth / (n * cell), free / (Math.ceil(list.length / n) * cell));
    let cols = 4;
    for (let n = 5; n <= 12; n++) if (scaleFor(n) > scaleFor(cols)) cols = n;
    const rows = Math.max(1, Math.ceil(list.length / cols));
    const canvas = refs.wall;
    canvas.width = cols * cell;
    canvas.height = rows * cell;
    const scale = Math.max(1, list.length ? scaleFor(cols) : 1);   // image-rendering: pixelated keeps it crisp
    canvas.style.width = `${canvas.width * scale}px`;
    canvas.style.height = `${canvas.height * scale}px`;
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    list.forEach((e, i) => drawPixels(ctx, e.px, t.palette, (i % cols) * cell, Math.floor(i / cols) * cell, 1));
  }

  function update(v) {
    if (show) return show.update(v);
    fitHead();   // the counter grows, and the stage may have been hidden when the bar was built
    if (v.phase === 'collect' && refs.wall) {
      setText(refs.count, t.countText ? t.countText.replace('{n}', v.n).replace('{total}', Math.max(v.n, playerCount())) : ui('count', { n: v.n }));
      drawWall(v);   // after the captions: it takes the room they leave
    } else if (v.phase === 'review' && refs.done) {
      const total = Math.max(1, playerCount());
      if (refs.meter) refs.meter.style.width = `${Math.min(100, Math.round(((v.done || 0) / total) * 100))}%`;
      setText(refs.done, ui('done', { a: v.done || 0, b: total }));
      drawWall(v);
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

  return { refresh: tick, destroy() { clearInterval(id); stopTimer(); stopAudio(); show?.destroy(); root.classList.remove('has-board'); root.replaceChildren(); } };
}
