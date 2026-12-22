// Stand-up on the player's phone: write jokes while the film runs, rate the
// jokes you are given, vote for the best finalist. Joke text always goes in
// through textContent.

import { h, setText, applyThemeCss, onPick, countdown, authorLine } from '../core/dom.mjs?v=ny45';
import { uiText, messageFor } from '../core/messages.ru.mjs?v=ny45';

export function mountStandupRemote(root, { client, theme, teams = [] }) {
  const t = theme.standup;
  const ui = (key, vars) => uiText(key, theme, vars);
  applyThemeCss(root, theme);
  root.classList.add('contest', 'contest-remote');
  const body = h('div', { class: 'contest-body', style: { display: 'flex', flexDirection: 'column', gap: '12px' } });
  const status = h('p', { class: 'contest-status', 'aria-live': 'polite' });
  const error = h('p', { class: 'contest-error', role: 'alert' });
  root.replaceChildren(body, status, error);

  let key = null;
  let stops = [];
  let refs = {};
  let errorTimer = null;

  const clean = () => { stops.forEach(fn => fn()); stops = []; refs = {}; };
  const showError = (code, vars) => {
    setText(error, messageFor(code, theme, vars));
    clearTimeout(errorTimer);
    errorTimer = setTimeout(() => setText(error, ''), 4000);
  };

  function build(v) {
    clean();
    const pub = v.pub;
    switch (pub?.phase) {
      case 'collect': {
        const input = h('textarea', { class: 'joke-input', maxlength: '280', rows: '4', 'aria-label': t.panelTitle });
        const counter = h('span', { class: 'contest-tag', text: ui('chars', { n: 0, max: 280 }) });
        const send = h('button', { class: 'contest-btn', type: 'button', text: ui('send') });
        const mine = h('div', { class: 'joke-list' });
        body.replaceChildren(
          h('h2', { class: 'contest-title', text: t.panelTitle }),
          h('p', { class: 'contest-note', text: t.submitHint }),
          h('p', { class: 'contest-note', text: t.revealNotice }),
          input, h('div', { class: 'contest-row', style: { justifyContent: 'space-between' } }, counter, send),
          mine);
        refs = { input, mine };
        const onInput = () => setText(counter, ui('chars', { n: [...input.value].length, max: 280 }));
        input.addEventListener('input', onInput);
        stops.push(() => input.removeEventListener('input', onInput));
        stops.push(onPick(send.parentElement, 'button', async () => {
          if (!input.value.trim()) return showError('empty');
          send.disabled = true;
          const res = await client.submit({ text: input.value });
          send.disabled = false;
          if (!res.ok) return showError(res.error, { max: 280 });
          input.value = '';
          onInput();
        }));
        break;
      }
      case 'review': {
        const items = v.me.task?.items || [];
        if (!items.length) {
          body.replaceChildren(h('p', { class: 'contest-note', text: ui('waitOthers') }));
          break;
        }
        const timer = h('span', { class: 'contest-timer' });
        const list = h('div', { class: 'joke-list' }, items.map(item => h('div', { class: 'joke-card', 'data-entry': item.id },
          h('p', { class: 'joke-text', text: item.text }),
          h('div', { class: 'joke-rate' }, t.rateLabels.map((label, score) => h('button', {
            class: 'contest-btn', type: 'button', 'data-id': item.id, 'data-score': String(score), text: label,
          }))))));
        body.replaceChildren(timer, list);
        refs = { list };
        stops.push(countdown(timer, () => client.view().pub?.endsAt, s => (s == null ? '' : ui('seconds', { s }))));
        stops.push(onPick(list, '[data-score]', async btn => {
          const res = await client.rate(btn.dataset.id, Number(btn.dataset.score));
          if (!res.ok) showError(res.error);
        }));
        break;
      }
      case 'finale': {
        // While the Lord reads, the phone stays empty: a joke must not appear
        // before it is spoken (AGENTS.md, Zero-Premature Visual).
        if (!pub.open) {
          body.replaceChildren(h('h2', { class: 'contest-title', text: ui('listen') }));
          break;
        }
        const list = h('div', { class: 'joke-list' }, (v.shared.finalists || []).map(e => h('button', {
          class: 'joke-card', type: 'button', 'data-id': e.id, disabled: v.own.has(e.id),
        }, h('p', { class: 'joke-text', text: e.text }), v.own.has(e.id) ? h('span', { class: 'contest-tag', text: ui('own') }) : null)));
        body.replaceChildren(h('h2', { class: 'contest-title', text: ui('pick') }), list);
        refs = { cards: list };
        stops.push(onPick(list, '[data-id]', async btn => {
          if (!client.view().pub?.open) return;
          const res = await client.finalVote(btn.dataset.id);
          if (!res.ok) showError(res.error);
        }));
        break;
      }
      case 'reveal':
      case 'done': {
        const w = v.shared.winner;
        body.replaceChildren(
          h('h2', { class: 'contest-title', text: ui(w ? 'winner' : 'noEntries') }),
          w ? h('p', { class: 'joke-text', text: w.text }) : null,
          w?.authorName ? authorLine(w.authorName, teams[w.team]) : null);
        break;
      }
      default:
        body.replaceChildren(h('p', { class: 'contest-note', text: ui('waiting') }));
    }
  }

  function update(v) {
    const phase = v.pub?.phase;
    if (phase === 'collect' && refs.mine) {
      const mine = v.me.mine || [];
      if (refs.mine.dataset.count !== String(mine.length)) {
        refs.mine.dataset.count = String(mine.length);
        refs.mine.replaceChildren(h('p', { class: 'contest-tag', text: mine.length ? ui('yours') : '' }),
          ...mine.map(e => h('div', { class: 'joke-card' }, h('p', { class: 'joke-text', text: e.text }))));
      }
    }
    if (phase === 'review' && refs.list) {
      const rated = v.me.task?.rated || {};
      refs.list.querySelectorAll('[data-score]').forEach(b => {
        b.classList.toggle('is-picked', rated[b.dataset.id] === Number(b.dataset.score));
      });
    }
    if (phase === 'finale' && refs.cards) {
      const picked = v.me.finalVote;
      refs.cards.querySelectorAll('[data-id]').forEach(b => {
        b.classList.toggle('is-picked', b.dataset.id === picked);
        b.classList.toggle('is-dim', Boolean(picked) && b.dataset.id !== picked);
      });
    }
    let text = '';
    if (v.pending) text = ui('sending');
    else if (phase === 'finale' && v.me.finalVote) text = ui('voted');
    else if (phase === 'review' && v.me.task?.items?.every(i => v.me.task.rated?.[i.id] !== undefined)) text = ui('waitOthers');
    setText(status, text);
  }

  const unsubscribe = client.subscribe(v => {
    const k = JSON.stringify([
      v.pub?.phase, v.pub?.open ?? false,
      (v.me.task?.items || []).map(e => e.id),
      (v.shared.finalists || []).map(e => e.id),
      v.shared.winner?.id ?? null,
    ]);
    if (k !== key) { key = k; build(v); }
    update(v);
  });

  return { destroy() { unsubscribe(); clean(); clearTimeout(errorTimer); root.replaceChildren(); } };
}
