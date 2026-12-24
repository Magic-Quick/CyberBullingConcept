// «История»: the groups the lord made and the winners of contests, kept with the
// game until it is reset. Only the host page has it; snapshots do not carry it.

const keep = (state, entry) => {
  const list = state.history ??= [];
  const at = list.findIndex((e) => e.id === entry.id);
  if (at >= 0) list[at] = entry; else list.push(entry);
};

/** After the count. Names are stored: a player may leave later. The same question asked again replaces its entry. */
export function recordGroups(state) {
  const { gameId, options, members } = state.groups;
  const names = new Map([['host', 'Ведущий'], ...state.players.map((p) => [p.id, p.name])]);
  keep(state, {
    id: 'groups:' + gameId, type: 'groups', at: Date.now(), title: state.embeddedGame?.question || '',
    groups: options.map(({ id, label }) => ({ id, label, nickname: '', names: members[id].map((m) => names.get(m)).filter(Boolean) })),
  });
}

/** The question is asked anew or left without an answer: its old groups no longer count. */
export function forgetGroups(state, gameId) {
  state.history = (state.history || []).filter((e) => e.id !== 'groups:' + gameId);
}

export function recordNickname(state, id, nickname) {
  const group = state.history?.find((e) => e.id === 'groups:' + state.groups?.gameId)?.groups.find((g) => g.id === id);
  if (group) group.nickname = nickname;
}

/** `view` is hostView of a contest in its reveal: the author's name is there only if it may be shown. */
export function recordContest(state, key, view, topic = '') {
  const id = 'contest:' + key;
  if (!view.winner) return forgetContest(state, key); // the only work was hidden by the host
  const { authorName, votes, px, text } = view.winner;
  const at = state.history?.find((e) => e.id === id)?.at ?? Date.now();
  keep(state, { id, type: 'contest', at, title: topic, winner: { authorName, votes, px, text } });
}

/** The host plays the contest again: its first winner no longer counts. */
export function forgetContest(state, key) {
  state.history = (state.history || []).filter((e) => e.id !== 'contest:' + key);
}

export async function showHistory(entries) {
  const [{ h }, { pixelsToCanvas }, { theme }] = await Promise.all([
    import('../contests/core/dom.mjs?v=px17'), import('../contests/pixel/canvas.mjs?v=px17'), import('../contests/live/rules.mjs?v=px17'),
  ]);
  const time = (at) => new Date(at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const card = (e) => h('section', {},
    h('h3', { text: `${time(e.at)} · ${e.type === 'groups' ? 'Группы' : 'Конкурс'}${e.title ? ' · ' + e.title : ''}` }),
    e.type === 'groups'
      ? h('div', { class: 'history-groups' }, e.groups.map((g) => h('div', {},
        h('b', { text: `${g.id}. ${g.label}` }), g.nickname ? h('em', { text: g.nickname }) : null,
        h('p', { text: g.names.join(', ') || 'Никого' }))))
      : h('div', { class: 'history-winner' }, e.winner.px ? pixelsToCanvas(e.winner.px, theme.pixel.palette, 96) : null,
        h('div', {}, h('b', { text: 'Победитель: ' + (e.winner.authorName || 'автор не раскрыт') }),
          e.winner.text ? h('p', { text: e.winner.text }) : null, h('p', { text: 'Голосов: ' + e.winner.votes }))));
  const dialog = h('dialog', { class: 'host-dialog' }, h('h2', { text: 'История игры' }),
    entries.length ? [...entries].sort((a, b) => b.at - a.at).map(card) : h('p', { text: 'Групп и победителей пока нет.' }),
    h('form', { method: 'dialog' }, h('button', { class: 'btn btn-primary', text: 'Закрыть' })));
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
}
