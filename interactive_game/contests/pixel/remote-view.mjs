// Pixel contest on the player's remote: the drawings are on the screen and are
// chosen by a tap; the deck holds the colours, then the player's name. DOM is built once per phase (or duel round) and
// then updated in place; picks go through delegated handlers. The layout is in
// pixel/remote.css.

import { h, setText, onPick, countdown, authorLine, remoteFrame } from '../core/dom.mjs?v=px16';
import { uiText, messageFor } from '../core/messages.ru.mjs?v=px16';
import { levelOf } from '../core/theme.mjs?v=px16';
import { createPixelCanvas, pixelsToCanvas } from './canvas.mjs?v=px16';
import pixel, { paintedCount } from './logic.mjs?v=px16';

const ICONS = {
  undo: 'M9 14 4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3',
  eraser: 'm7 21-4-4a2 2 0 0 1 0-3L13 4a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-9 9M8 9l8 8M7 21h14',
  bucket: 'm5 11 7-7 8 8-7 7a2 2 0 0 1-3 0l-5-5a2 2 0 0 1 0-3zM5 12h15M9 7 6 4M21 15c-1 2-2 3-2 4a2 2 0 0 0 4 0c0-1-1-2-2-4z',
  mirror: 'M12 3v18M8 7l-5 10h5zM16 7l5 10h-5z',
  clear: 'M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6',
};

function icon(name) {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', ICONS[name]);
  svg.append(path);
  return svg;
}

export function mountPixelRemote(root, { client, theme, teams = [], playerName = '' }) {
  const t = theme.pixel;
  const ui = (key, vars) => uiText(key, theme, vars);
  const { show, status, error } = remoteFrame(root);
  root.classList.add('px-remote');

  let key = null;
  let stops = [];
  let refs = {};
  let errorTimer = null;

  const clean = () => { stops.forEach(fn => fn()); stops = []; refs = {}; };
  const showError = code => {
    setText(error, messageFor(code, theme));
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => setText(error, ''), 3000);
  };

  function head(title) {
    const timer = h('span', { class: 'contest-timer' });
    stops.push(countdown(timer, () => client.view().pub?.endsAt, s => s ?? ''));
    return h('div', { class: 'px-head' }, h('h2', { class: 'screen-title', text: title }), timer);
  }

  // The same name plate as on the other screens of the game (play.mjs, identityDeck).
  const nameDeck = () => h('div', { class: 'deck identity-deck px-name' },
    h('strong', { class: `display-name${playerName.length > 20 ? ' long' : ''}`, text: playerName }));

  function choice(title, list, own, layout, vote) {
    const pictures = h('div', { class: layout, 'data-count': String(list.length) }, list.map((e, i) =>
      h('button', { class: 'px-pick', type: 'button', 'data-id': e.id, 'aria-label': ui('work', { n: i + 1 }), disabled: own?.has(e.id) },
        pixelsToCanvas(e.px, t.palette),
        own?.has(e.id) ? h('span', { class: 'px-own', text: ui('own') }) : null)));
    show([head(title), pictures], { deck: nameDeck() });
    refs.picks = [...pictures.children];
    stops.push(onPick(pictures, '[data-id]', async btn => {
      const res = await vote(btn.dataset.id);
      if (res && !res.ok) showError(res.error);
    }));
  }

  function drawing(v) {
    const holder = h('div', { class: 'px-canvas' });
    const tool = (name, attrs = {}) => h('button', {
      class: 'px-tool', type: 'button', 'data-tool': name, title: ui(name), 'aria-label': ui(name), ...attrs }, icon(name));
    const eraser = tool('eraser', { 'aria-pressed': 'false' });
    const tools = h('div', { class: 'px-tools' }, tool('undo'), eraser, tool('bucket', { 'aria-pressed': 'false' }), tool('mirror', { 'aria-pressed': 'false' }), tool('clear'));
    // The background colour is the eraser, so the palette holds the other fifteen.
    const palette = h('div', { class: 'deck px-deck px-palette', role: 'radiogroup' },
      t.palette.map((color, i) => (i === t.background ? null : h('button', {
        class: 'px-swatch', type: 'button', role: 'radio', 'data-color': String(i), style: { backgroundColor: color }, 'aria-label': color }))));
    holder.classList.add('is-editor');
    show([head(t.prompts[v.pub.topic ?? 0]?.text ?? ''), holder, tools], { deck: palette });

    const editor = createPixelCanvas(holder, { palette: t.palette, background: t.background,
      value: v.me.mine?.[0]?.px, onChange: px => { client.draft(px); update(client.view()); } });
    const setColor = i => {
      editor.setColor(i);
      eraser.setAttribute('aria-pressed', String(i === t.background));
      for (const b of palette.children) b.setAttribute('aria-checked', String(Number(b.dataset.color) === i));
    };
    setColor(editor.color());
    refs.editor = editor;
    stops.push(onPick(palette, '[data-color]', btn => setColor(Number(btn.dataset.color))));
    stops.push(onPick(tools, '[data-tool]', btn => {
      if (btn.dataset.tool === 'undo') editor.undo();
      if (btn.dataset.tool === 'clear') editor.clear();
      if (btn.dataset.tool === 'eraser') setColor(t.background);
      if (btn.dataset.tool === 'bucket') {
        editor.setBucket(!editor.bucket());
        btn.setAttribute('aria-pressed', String(editor.bucket()));
      }
      if (btn.dataset.tool === 'mirror') {
        editor.setMirror(!editor.mirror());
        btn.setAttribute('aria-pressed', String(editor.mirror()));
      }
    }));
    stops.push(() => editor.destroy());
  }

  const message = (text, note = '') => show([h('p', { class: 'screen-title', text }), note && h('p', { class: 'px-note', text: note })],
    { message: true, deck: nameDeck() });

  function build(v) {
    clean();
    switch (v.pub?.phase) {
      case 'collect':
        drawing(v);
        break;
      case 'review': {
        const pair = v.me.task?.pair || [];
        if (pair.length < 2) message(ui('waitOthers'), ui('round', { a: v.pub.round, b: v.pub.rounds }));
        else choice(ui('duelTitle'), pair, null, 'px-pair', id => client.duel(id));
        break;
      }
      case 'finale':
        choice(ui('finaleTitle'), v.shared.finalists || [], v.own, 'px-final',
          id => (client.view().pub?.open ? client.finalVote(id) : null));
        break;
      case 'reveal':
      case 'done': {
        const w = v.shared.winner;
        if (!w) { message(ui('noEntries')); break; }
        show([h('h2', { class: 'screen-title px-center', text: ui('winner') }),
          h('div', { class: 'px-canvas' }, pixelsToCanvas(w.px, t.palette)),
          h('div', { class: 'px-winner' }, h('small', { text: levelOf(theme, v.pub.topic).award }),
            w.authorName ? authorLine(w.authorName, teams[w.team]) : null)],
        { deck: nameDeck() });
        break;
      }
      default:
        message(ui('waiting'));
    }
  }

  // Too few cells and the drawing drops out at the buzzer, so say it in time.
  function drawingStatus(v) {
    const enough = px => paintedCount(px, t.background) >= pixel.defaults.minPixels;
    const px = refs.editor.value();
    const painted = paintedCount(px, t.background);
    if (painted < pixel.defaults.minPixels) return [ui('needMore', { n: pixel.defaults.minPixels - painted }), true];
    return [ui(v.me.mine?.some(e => enough(e.px)) ? 'accepted' : 'sending'), false];
  }

  function update(v) {
    const phase = v.pub?.phase;
    const picked = phase === 'review' ? v.me.task?.voted : phase === 'finale' ? v.me.finalVote : null;
    for (const b of refs.picks || []) {
      b.classList.toggle('is-picked', b.dataset.id === picked);
      b.setAttribute('aria-pressed', String(b.dataset.id === picked));
    }
    let text = '';
    let warn = false;
    if (phase === 'collect' && refs.editor) [text, warn] = drawingStatus(v);
    else if (v.pending) text = ui('sending');
    else if (picked) text = ui('voted');
    else if (phase === 'review' && refs.picks) text = ui('round', { a: v.pub.round, b: v.pub.rounds });
    else if (phase === 'finale' && v.pub.open) text = ui('tapPicture');
    setText(status, text);
    status.classList.toggle('is-warn', warn);
    status.classList.toggle('is-done', Boolean(text) && !warn && (phase === 'collect' || Boolean(picked)));
  }

  const unsubscribe = client.subscribe(v => {
    const k = JSON.stringify([
      v.pub?.phase, v.pub?.round, v.pub?.topic,
      (v.me.task?.pair || []).map(e => e.id),
      (v.shared.finalists || []).map(e => e.id),
      v.shared.winner?.id ?? null,
    ]);
    if (k !== key) { key = k; build(v); }
    update(v);
  });

  return { destroy() { unsubscribe(); clean(); clearTimeout(errorTimer); root.classList.remove('px-remote'); root.replaceChildren(); } };
}
