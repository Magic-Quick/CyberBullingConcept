// Host-only control strip on the game's bottom panel: run the contest by
// hand, extend timers, remove an entry, step through stand-up finalists and
// have the Lord read the current one.
//
//   topics      drawing topics { text, value } to choose from before the start (pixel)
//   onNextLevel starts the next level after the winner; no button without it
//   onReplay    starts the contest again from the beginning; no button without it
//   canAdvance  false while a film question is on: a background contest may
//               not take the stage then

import { h, setText, onPick } from './dom.mjs?v=px19';
import { uiText, messageFor } from './messages.ru.mjs?v=px19';

export function mountHostControls(root, {
  bridge, theme, stage = null, onRead = null, onReplay = null, onNextLevel = null, topics = null, canAdvance = () => true, getView, intervalMs = 300,
}) {
  const ui = (key, vars) => uiText(key, theme, vars);
  root.classList.add('contest-controls');
  // The key names both the label (ctlOpen) and the hint shown on hover (tipOpen).
  const btn = (action, key, extra = '') => h('button', { class: `btn btn-sm ${extra}`, type: 'button', 'data-action': action, title: ui(`tip${key}`), text: ui(`ctl${key}`) });
  const relabel = (b, key, sure = false) => {
    setText(b, ui(`ctl${key}${sure ? 'Sure' : ''}`));
    const tip = ui(`tip${key}`);
    if (b.title !== tip) b.title = tip;      // rewriting it would hide the hint under the pointer
  };
  const phase = h('span', { class: 'contest-phase' });
  const error = h('span', { class: 'contest-error' });
  const topic = topics && h('select', { class: 'btn btn-sm', 'aria-label': ui('ctlTopic'), title: ui('tipTopic') },
    topics.map(t => h('option', { value: String(t.value), text: t.text })));
  if (topic) {
    topic.value = String(bridge.contest.config.topic ?? 0);
    topic.addEventListener('change', () => { bridge.contest.config.topic = Number(topic.value); });
  }
  const buttons = {
    open: btn('open', 'Open', 'btn-primary'),
    prev: btn('prev', 'Prev'),
    fwd: btn('fwd', 'Fwd'),
    read: btn('read', 'Read'),
    skip: btn('skip', 'Skip'),
    open_vote: btn('open_vote', 'Vote', 'btn-primary'),
    next: btn('next', 'Next', 'btn-primary'),
    extend: btn('extend', 'Extend'),
    replay: btn('replay', 'Replay'),
    level: btn('level', 'Level', 'btn-primary'),
    finish: btn('finish', 'Finish'),
  };
  root.replaceChildren(phase, ...(topic ? [topic] : []), ...Object.values(buttons), error);

  const currentFinalist = v => v.finalists?.[Math.min(stage?.reading ?? 0, (v.finalists?.length || 1) - 1)];
  // The first click on a button that loses the work only asks again.
  let asked = null;
  let askedUntil = 0;
  const sure = action => asked === action && Date.now() < askedUntil;

  const off = onPick(root, '[data-action]', b => {
    const v = getView();
    const action = b.dataset.action;
    let res = { ok: true };
    if ((action === 'replay' || (action === 'finish' && v.phase !== 'reveal')) && !sure(action)) {
      asked = action;
      askedUntil = Date.now() + 4000;
    } else if (action === 'replay') return onReplay();
    else if (action === 'level') return onNextLevel();
    else if (action === 'prev' && stage) stage.reading = Math.max(0, stage.reading - 1);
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
    setText(phase, `${ui(`phase_${v.phase}`)}${v.round ? ` ${v.round}/${v.rounds}` : ''}${v.bg ? ` · ${ui('count', { n: v.n })}` : ''}`);
    const reading = v.phase === 'finale' && !v.open && Boolean(stage);
    if (topic) topic.hidden = v.phase !== 'ready';
    buttons.open.hidden = v.phase !== 'ready';
    relabel(buttons.next, v.phase === 'collect' ? 'Close' : 'Next');
    buttons.next.hidden = !['collect', 'review'].includes(v.phase) && !(v.phase === 'finale' && v.open);
    buttons.next.disabled = !canAdvance();
    buttons.open_vote.hidden = !(v.phase === 'finale' && !v.open);
    buttons.extend.hidden = !v.endsAt;
    relabel(buttons.replay, 'Replay', sure('replay'));
    buttons.replay.hidden = !onReplay || v.phase === 'ready';
    if (v.phase === 'reveal') relabel(buttons.finish, 'Continue');
    else relabel(buttons.finish, 'Finish', sure('finish'));
    buttons.level.hidden = !onNextLevel || v.phase !== 'reveal';
    buttons.finish.classList.toggle('btn-primary', v.phase === 'reveal' && !onNextLevel);
    for (const key of ['prev', 'fwd', 'read']) buttons[key].hidden = !reading || (key === 'read' && !onRead);
    buttons.skip.hidden = !(v.phase === 'finale' && !v.open);
  }
  refresh();
  const id = setInterval(refresh, intervalMs);
  return { refresh, destroy() { off(); clearInterval(id); root.replaceChildren(); } };
}
