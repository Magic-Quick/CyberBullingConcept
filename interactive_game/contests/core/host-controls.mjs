// Host-only control strip (not on the stage the call sees): run the contest
// by hand, extend timers, remove an entry, step through stand-up finalists
// and have the Lord read the current one.

import { h, setText, onPick } from './dom.mjs';
import { uiText, messageFor } from './messages.ru.mjs';

export function mountHostControls(root, { bridge, theme, stage = null, onRead = null, getView, intervalMs = 300 }) {
  const ui = (key, vars) => uiText(key, theme, vars);
  root.classList.add('contest-controls');
  const btn = (action, label) => h('button', { class: 'contest-btn', type: 'button', 'data-action': action, text: label });
  const phase = h('span', { class: 'contest-tag' });
  const error = h('span', { class: 'contest-error' });
  const buttons = {
    open: btn('open', ui('ctlOpen')),
    next: btn('next', ui('ctlNext')),
    open_vote: btn('open_vote', ui('ctlVote')),
    extend: btn('extend', ui('ctlExtend')),
    finish: btn('finish', ui('ctlFinish')),
    prev: btn('prev', ui('ctlPrev')),
    fwd: btn('fwd', ui('ctlFwd')),
    read: btn('read', ui('ctlRead')),
    skip: btn('skip', ui('ctlSkip')),
  };
  root.replaceChildren(phase, ...Object.values(buttons), error);

  const currentFinalist = v => v.finalists?.[Math.min(stage?.reading ?? 0, (v.finalists?.length || 1) - 1)];

  const off = onPick(root, '[data-action]', b => {
    const v = getView();
    const action = b.dataset.action;
    let res = { ok: true };
    if (action === 'prev' && stage) stage.reading = Math.max(0, stage.reading - 1);
    else if (action === 'fwd' && stage) stage.reading = Math.min((v.finalists?.length || 1) - 1, stage.reading + 1);
    else if (action === 'read') onRead?.(currentFinalist(v));
    else if (action === 'skip') res = bridge.hostAction({ type: 'skip', entryId: currentFinalist(v)?.id });
    else if (action === 'extend') res = bridge.hostAction({ type: 'extend', ms: 15_000 });
    else res = bridge.hostAction({ type: action });
    setText(error, res.ok ? '' : messageFor(res.error, theme));
    refresh();
  });

  function refresh() {
    const v = getView();
    setText(phase, `${v.phase}${v.round ? ` ${v.round}/${v.rounds}` : ''}`);
    const reading = v.phase === 'finale' && !v.open && Boolean(stage);
    buttons.open.hidden = v.phase !== 'ready';
    buttons.next.hidden = v.phase === 'ready' || v.phase === 'done';
    buttons.open_vote.hidden = !(v.phase === 'finale' && !v.open);
    buttons.extend.hidden = !v.endsAt;
    buttons.finish.hidden = v.phase === 'done';
    for (const key of ['prev', 'fwd', 'read']) buttons[key].hidden = !reading || (key === 'read' && !onRead);
    buttons.skip.hidden = !(v.phase === 'finale' && !v.open);
  }
  refresh();
  const id = setInterval(refresh, intervalMs);
  return { refresh, destroy() { off(); clearInterval(id); root.replaceChildren(); } };
}
