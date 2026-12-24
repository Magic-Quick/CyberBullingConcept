// The contest on a player's remote. play.mjs loads this file when the first
// contest starts and gives it one empty element.

import { createRemoteClient } from '../core/remote-client.mjs?v=px16';
import { h } from '../core/dom.mjs?v=px16';
import { mountPixelRemote } from '../pixel/remote-view.mjs?v=px16';
import { mountStandupRemote } from '../standup/remote-view.mjs?v=px16';
import { loadStyles } from './styles.mjs?v=px16';
import { theme } from './rules.mjs?v=px16';

// After contest.css, whose rules it narrows. Without it the contest still works.
const loadPixelStyles = () => new Promise(resolve => {
  const link = document.createElement('link');
  link.rel = 'stylesheet';
  link.href = new URL('../pixel/remote.css?v=wide1', import.meta.url).href;
  link.onload = link.onerror = () => resolve();
  document.head.append(link);
});

const MOUNT = { pixel: mountPixelRemote, standup: mountStandupRemote };

export async function joinContest({ root, teams, act, playerName }) {
  await loadStyles();
  await loadPixelStyles();
  let skew = Infinity;          // this device's clock minus the host's
  let timer = null;             // { from, at }: the same deadline on both clocks
  let contest = null;

  function open(pub) {
    const client = createRemoteClient({ request: msg => act(msg.action) });
    const toggle = h('button', { class: 'contest-panel-toggle', type: 'button', 'aria-expanded': 'false', text: theme[pub.id].panelTitle });
    const screen = h('div', {});
    const fold = on => {
      root.classList.toggle('is-open', on);
      toggle.setAttribute('aria-expanded', String(on));
      if (!on) document.activeElement?.closest?.('#contestView')?.querySelector('.joke-input')?.blur();   // closes the phone's keyboard
    };
    toggle.addEventListener('click', () => fold(!root.classList.contains('is-open')));
    root.replaceChildren(toggle, screen);
    contest = { key: pub.key, kind: pub.id, client, screen, fold, view: null };
  }

  function close() {
    contest?.view?.destroy();
    contest?.client.dispose();
    contest = null;
    root.replaceChildren();
    root.className = 'hidden';
  }

  return {
    // inbox: the latest contest messages by type, also those that came
    // before this file was loaded.
    update(snap, inbox) {
      const { key, ...pub } = snap.contest;
      if (contest && contest.key !== key) close();
      const first = !contest;
      if (first) open({ ...pub, key });
      if (first) for (const msg of Object.values(inbox)) this.receive(msg);
      skew = Math.min(skew, Date.now() - snap.serverNow);
      if (pub.endsAt !== timer?.from) timer = { from: pub.endsAt, at: pub.endsAt && pub.endsAt + skew };
      contest.client.setPublic({ ...pub, endsAt: timer.at });
      contest.view ??= MOUNT[contest.kind](contest.screen, { client: contest.client, theme, teams, playerName: playerName?.() });
      root.classList.remove('hidden');
      root.classList.toggle('contest-panel', Boolean(pub.bg));
    },
    receive(msg) { if (msg.key === contest?.key) contest.client.receive(msg); },
    reconnected() { contest?.client.reconnected(); },
    fold() { contest?.fold(false); },
    close,
  };
}
