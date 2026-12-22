// Host-only control strip on the game's bottom panel: run the contest by
// hand, extend timers, remove an entry, step through stand-up finalists and
// have the Lord read the current one.
//
//   topics      drawing topics to choose from before the start (pixel)
//   canAdvance  false while a film question is on: a background contest may
//               not take the stage then

import { h, setText, onPick } from './dom.mjs?v=ny50';
import { uiText, messageFor } from './messages.ru.mjs?v=ny50';

export function mountHostControls(root, {
  bridge, theme, stage = null, onRead = null, topics = null, canAdvance = () => true, getView, intervalMs = 300,
}) {
  const ui = (key, vars) => uiText(key, theme, vars);
  root.classList.add('contest-controls');
  const btn = (action, label, extra = '') => h('button', { class: `btn btn-sm ${extra}`, type: 'button', 'data-action': action, text: label });
  const phase = h('span', { class: 'contest-phase' });
  const error = h('span', { class: 'contest-error' });
  const topic = topics && h('select', { class: 'btn btn-sm', 'aria-label': ui('ctlTopic') },
    topics.map((t, i) => h('option', { value: String(i), text: t.text })));
  if (topic) {
    topic.value = String(bridge.contest.config.topic ?? 0);
    topic.addEventListener('change', () => { bridge.contest.config.topic = Number(topic.value); });
  }
  const buttons = {
    open: btn('open', ui('ctlOpen'), 'btn-primary'),
    prev: btn('prev', ui('ctlPrev')),
    fwd: btn('fwd', ui('ctlFwd')),
    read: btn('read', ui('ctlRead')),
    skip: btn('skip', ui('ctlSkip')),
    open_vote: btn('open_vote', ui('ctlVote'), 'btn-primary'),
    next: btn('next', ui('ctlNext'), 'btn-primary'),
    extend: btn('extend', ui('ctlExtend')),
    finish: btn('finish', ui('ctlFinish')),
  };
  root.replaceChildren(phase, ...(topic ? [topic] : []), ...Object.values(buttons), error);

  const currentFinalist = v => v.finalists?.[Math.min(stage?.reading ?? 0, (v.finalists?.length || 1) - 1)];
  let sureUntil = 0;          // the first click on "finish" only asks again

  const off = onPick(root, '[data-action]', b => {
    const v = getView();
    const action = b.dataset.action;
    let res = { ok: true };
    if (action === 'finish' && v.phase !== 'reveal' && Date.now() > sureUntil) sureUntil = Date.now() + 4000;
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
    setText(buttons.next, ui(v.phase === 'collect' ? 'ctlClose' : 'ctlNext'));
    buttons.next.hidden = !['collect', 'review'].includes(v.phase) && !(v.phase === 'finale' && v.open);
    buttons.next.disabled = !canAdvance();
    buttons.open_vote.hidden = !(v.phase === 'finale' && !v.open);
    buttons.extend.hidden = !v.endsAt;
    setText(buttons.finish, ui(Date.now() < sureUntil ? 'ctlFinishSure' : 'ctlFinish'));
    buttons.finish.classList.toggle('btn-primary', v.phase === 'reveal');
    for (const key of ['prev', 'fwd', 'read']) buttons[key].hidden = !reading || (key === 'read' && !onRead);
    buttons.skip.hidden = !(v.phase === 'finale' && !v.open);
  }
  refresh();
  const id = setInterval(refresh, intervalMs);
  return { refresh, destroy() { off(); clearInterval(id); root.replaceChildren(); } };
}
