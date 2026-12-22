// Pixel contest on the player's phone. DOM is built once per phase (or duel
// round) and then updated in place; picks go through one delegated handler.

import { h, setText, onPick, countdown, authorLine, remoteFrame } from '../core/dom.mjs?v=ny50';
import { uiText, messageFor } from '../core/messages.ru.mjs?v=ny50';
import { createPixelCanvas, pixelsToCanvas } from './canvas.mjs?v=ny50';

export function mountPixelRemote(root, { client, theme, teams = [] }) {
  const t = theme.pixel;
  const ui = (key, vars) => uiText(key, theme, vars);
  const { show, status, error } = remoteFrame(root);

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
  const markColor = i => refs.palette?.querySelectorAll('[data-color]')
    .forEach(b => b.setAttribute('aria-checked', String(Number(b.dataset.color) === i)));

  function cards(list, own, size) {
    return list.map(e => h('button', { class: 'pixel-card', 'data-id': e.id, disabled: own?.has(e.id), type: 'button' },
      pixelsToCanvas(e.px, t.palette, size),
      own?.has(e.id) ? h('span', { class: 'contest-tag', text: ui('own') }) : null));
  }

  function build(v) {
    clean();
    const pub = v.pub;
    switch (pub?.phase) {
      case 'collect': {
        const timer = h('span', { class: 'contest-timer' });
        const holder = h('div', { class: 'pixel-holder' });
        const palette = h('div', { class: 'pixel-palette', role: 'radiogroup' },
          t.palette.map((color, i) => h('button', {
            class: 'pixel-swatch', type: 'button', role: 'radio', 'data-color': String(i),
            style: { backgroundColor: color }, 'aria-label': color,
          })));
        const tools = h('div', { class: 'pixel-tools' },
          h('button', { class: 'plate', type: 'button', 'data-tool': 'undo', text: ui('undo') }),
          h('button', { class: 'plate', type: 'button', 'data-tool': 'clear', text: ui('clear') }),
          h('button', { class: 'plate', type: 'button', 'data-tool': 'mirror', 'aria-pressed': 'false', text: ui('mirror') }));
        show([h('div', { class: 'pixel-head' }, h('h2', { class: 'screen-title', text: t.prompts[pub.topic ?? 0]?.text ?? '' }), timer),
          h('div', { class: 'pixel-room' }, holder)], { deck: h('div', { class: 'deck pixel-deck' }, palette, tools) });
        const editor = createPixelCanvas(holder, { palette: t.palette, background: t.background,
          value: v.me.mine?.[0]?.px, onChange: px => client.draft(px) });
        refs = { editor, palette };
        markColor(editor.color());
        stops.push(countdown(timer, () => client.view().pub?.endsAt, s => (s == null ? '' : ui('seconds', { s }))));
        stops.push(onPick(palette, '[data-color]', btn => { editor.setColor(Number(btn.dataset.color)); markColor(Number(btn.dataset.color)); }));
        stops.push(onPick(tools, '[data-tool]', btn => {
          if (btn.dataset.tool === 'undo') editor.undo();
          if (btn.dataset.tool === 'clear') editor.clear();
          if (btn.dataset.tool === 'mirror') {
            editor.setMirror(!editor.mirror());
            btn.setAttribute('aria-pressed', String(editor.mirror()));
          }
        }));
        stops.push(() => editor.destroy());
        break;
      }
      case 'review': {
        const pair = v.me.task?.pair || [];
        if (pair.length < 2) {
          show([h('p', { class: 'screen-title', text: ui('waitOthers') })], { message: true });
          break;
        }
        const duel = h('div', { class: 'deck pixel-duel' }, cards(pair, null, 150));
        show([h('h2', { class: 'screen-title', text: ui('pick') }),
          h('p', { class: 'screen-note', text: ui('round', { a: pub.round, b: pub.rounds }) })], { deck: duel, message: true });
        refs.cards = duel;
        stops.push(onPick(duel, '[data-id]', async btn => {
          const res = await client.duel(btn.dataset.id);
          if (!res.ok) showError(res.error);
        }));
        break;
      }
      case 'finale': {
        const grid = h('div', { class: 'pixel-grid' }, cards(v.shared.finalists || [], v.own, 110));
        show([h('h2', { class: 'screen-title', text: ui('pick') }), grid], { deck: null });
        refs.cards = grid;
        stops.push(onPick(grid, '[data-id]', async btn => {
          if (!client.view().pub?.open) return;
          const res = await client.finalVote(btn.dataset.id);
          if (!res.ok) showError(res.error);
        }));
        break;
      }
      case 'reveal':
      case 'done': {
        const w = v.shared.winner;
        show([h('h2', { class: 'screen-title', text: ui(w ? 'winner' : 'noEntries') }),
          w ? h('div', { class: 'pixel-room' }, h('div', { class: 'pixel-holder' }, pixelsToCanvas(w.px, t.palette))) : null,
          w?.authorName ? authorLine(w.authorName, teams[w.team]) : null], { message: true });
        break;
      }
      default:
        show([h('p', { class: 'screen-title', text: ui('waiting') })], { message: true });
    }
  }

  function update(v) {
    const phase = v.pub?.phase;
    const picked = phase === 'review' ? v.me.task?.voted : phase === 'finale' ? v.me.finalVote : null;
    refs.cards?.querySelectorAll('[data-id]').forEach(b => {
      b.classList.toggle('is-picked', b.dataset.id === picked);
      b.classList.toggle('is-dim', Boolean(picked) && b.dataset.id !== picked);
    });
    let text = '';
    if (v.pending) text = ui('sending');
    else if (picked) text = ui('voted');
    else if (phase === 'collect' && v.me.mine?.length) text = ui('saved');
    setText(status, text);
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

  return { destroy() { unsubscribe(); clean(); clearTimeout(errorTimer); root.replaceChildren(); } };
}
