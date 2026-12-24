// Stand-up on the host stage. While collecting it shows only the count —
// the jokes stay secret until the Lord reads the finalists. In the finale
// the host steps through the finalists (stage.reading) and the Lord reads
// each one; then the vote opens.

import { h, setText, applyThemeCss, countdown, authorLine } from '../core/dom.mjs?v=px18';
import { uiText } from '../core/messages.ru.mjs?v=px18';
import { pickLine } from '../core/theme.mjs?v=px18';

const LINE_FOR = { ready: 'intro', collect: 'intro', review: 'review', finale: 'finale', reveal: 'winner', done: 'winner' };

export function createStageState() {
  return { reading: 0 };
}

export function mountStandupHost(root, { getView, theme, stage = createStageState(), teams = [], playerCount = () => 0, intervalMs = 250 }) {
  const t = theme.standup;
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
  const stopTimer = countdown(timer, () => getView().endsAt, s => (s == null ? '' : ui('seconds', { s })));

  function lordLine(phase) {
    const line = pickLine(t.lines[LINE_FOR[phase] || 'intro'], () => 0);
    subtitle.replaceChildren(h('b', { text: `${theme.lord.name}: ` }), line.text);
  }

  function build(v) {
    refs = {};
    lordLine(v.phase);
    switch (v.phase) {
      case 'collect': {
        setText(title, t.panelTitle);
        const count = h('p', { class: 'stage-joke' });
        main.replaceChildren(count);
        refs = { count };
        break;
      }
      case 'review': {
        setText(title, '');
        const meter = h('div', { class: 'stage-meter' }, h('i'));
        const done = h('p', { class: 'contest-note' });
        main.replaceChildren(h('div', { style: { display: 'grid', gap: '12px', justifyItems: 'center' } }, meter, done));
        refs = { meter: meter.firstChild, done };
        break;
      }
      case 'finale': {
        if (!v.open) {
          const index = Math.min(stage.reading, v.finalists.length - 1);
          const joke = v.finalists[index];
          setText(title, ui('progress', { a: index + 1, b: v.finalists.length }));
          main.replaceChildren(h('p', { class: 'stage-joke', text: joke?.text ?? '' }));
          break;
        }
        setText(title, ui('pick'));
        const rows = v.finalists.map(e => {
          const votes = h('span', { class: 'contest-note' });
          return { id: e.id, votes, row: h('div', { class: 'joke-card' }, h('p', { class: 'joke-text', text: e.text }), votes) };
        });
        main.replaceChildren(h('div', { class: 'stage-list' }, rows.map(r => r.row)));
        refs = { rows };
        break;
      }
      case 'reveal':
      case 'done': {
        const w = v.winner;
        setText(title, ui(w ? 'winner' : 'noEntries'));
        main.replaceChildren(h('div', { style: { display: 'grid', gap: '12px', justifyItems: 'center' } },
          w?.authorName ? authorLine(w.authorName, teams[w.team]) : null,
          w ? h('p', { class: 'stage-joke is-compact', text: w.text }) : null,
          w ? h('span', { class: 'contest-note', text: ui('votes', { n: w.votes }) }) : null));
        break;
      }
      default:
        setText(title, '');
        main.replaceChildren();
    }
  }

  function update(v) {
    if (v.phase === 'collect' && refs.count) setText(refs.count, ui('count', { n: v.n }));
    if (v.phase === 'review' && refs.meter) {
      const total = Math.max(1, playerCount());
      refs.meter.style.width = `${Math.min(100, Math.round(((v.done || 0) / total) * 100))}%`;
      setText(refs.done, ui('done', { a: v.done || 0, b: total }));
    }
    if (v.phase === 'finale' && refs.rows) {
      const votes = new Map(v.finalists.map(f => [f.id, f.votes]));
      for (const r of refs.rows) setText(r.votes, ui('votes', { n: votes.get(r.id) || 0 }));
    }
  }

  const tick = () => {
    const v = getView();
    const k = JSON.stringify([v.phase, v.open ?? false, stage.reading, (v.finalists || []).map(f => f.id), v.winner?.id ?? null]);
    if (k !== key) { key = k; build(v); }
    update(v);
  };
  tick();
  const id = setInterval(tick, intervalMs);

  return { refresh: tick, destroy() { clearInterval(id); stopTimer(); root.replaceChildren(); } };
}
