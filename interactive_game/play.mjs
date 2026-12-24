import { LiveGameTransport } from './shared/transport.mjs?v=seat1';
import { TEAMS, teamOf } from './shared/teams.mjs?v=ny51';
import { createBallot, ballotText, questionOf } from './shared/ballot.mjs?v=oscar131';
import { createWakeLock } from './shared/wake_lock.mjs?v=ny51';
import { WORDS, PICTURES } from './shared/remote-words.mjs?v=seat1';
import { remoteLayout, loadChassis, drawChassis } from './shared/chassis.mjs?v=portrait2';
import { fill, keySlots, answerKey, createPulse, showPress, watchKeyboard, fitText } from './shared/console.mjs?v=ny51';

// The test page (split_test.html) must not touch the login of the real game.
const TEST = new URLSearchParams(location.search).get('room') === 'oscar-local' ? '_test' : '';
const TOKEN_KEY = 'plbx_live_player_token_v1' + TEST;
const PLAYER_KEY = 'plbx_live_player_info_v1' + TEST;

const transport = new LiveGameTransport();
const wakeLock = createWakeLock();
let myPlayer = null;
let myToken = localStorage.getItem(TOKEN_KEY) || '';
let countdownTimer = null;
let countdownKey = '';
let lastSnap = null;
let currentScreenKey = '';
let rosterSize = 0;   // the roster comes only when it changes, so keep its last size
let activeVoteContext = null;
let seenOptions = { key: '', options: [] };   // to keep a crossed-out option on its place

const consoleBody = document.getElementById('console');
const linkNotice = document.getElementById('linkNotice');
const connBadge = document.getElementById('connBadge');
const teamBadge = document.getElementById('teamBadge');
const registerView = document.getElementById('registerView');
const playView = document.getElementById('playView');
const registerForm = document.getElementById('registerForm');
const slackNameInput = document.getElementById('slackNameInput');
const registerError = document.getElementById('registerError');

const startGameBtn = document.getElementById('startGameBtn');
document.getElementById('loginHint').textContent = WORDS.loginHint;
const takeoverBtn = document.getElementById('takeoverBtn');
takeoverBtn.textContent = WORDS.loginHere;
startGameBtn.textContent = 'Загрузка…';
startGameBtn.classList.add('is-loading');
document.getElementById('loginLogo').hidden = !PICTURES.login;
if (PICTURES.login) document.getElementById('loginLogo').src = PICTURES.login;
slackNameInput.placeholder = WORDS.loginField;
slackNameInput.setAttribute('aria-label', WORDS.loginField);
showPress(document);
// Fit the portrait console uniformly, including in the rehearsal pane.
let layout = null;
let chassis = null;
function paintChassis() {
  if (!chassis) return;
  for (const [id, source] of [['chassisBack', chassis.back], ['chassisFront', chassis.front]]) {
    drawChassis(document.getElementById(id), source, layout);
  }
}
function fitRemote() {
  // scroll-padding-left holds the notch: remote-shell-ny27.css.
  const next = remoteLayout(window.innerWidth, window.innerHeight, parseFloat(getComputedStyle(consoleBody).scrollPaddingLeft) || 0);
  if (JSON.stringify(next) === JSON.stringify(layout)) return;
  layout = next;
  consoleBody.classList.toggle('on-side', layout.onSide);
  consoleBody.classList.toggle('is-wide', layout.wide);
  for (const [name, value] of [['scale', layout.scale], ['width', `${layout.width}px`], ['height', `${layout.height}px`], ['unit', `${layout.unit}px`], ['deck', `${layout.deck}px`]]) {
    consoleBody.style.setProperty(`--remote-${name}`, value);
  }
  paintChassis();
}
fitRemote();
window.addEventListener('resize', fitRemote);
window.visualViewport?.addEventListener('resize', fitRemote); // an iPhone may tell the window its new size too early
loadChassis([...document.querySelectorAll('#chassisArt img')])
  .then(loaded => { chassis = loaded; paintChassis(); }, error => console.error('Chassis', error)); // the game works without it
watchKeyboard(consoleBody);

const pulse = createPulse({ quiet: () => matchMedia('(prefers-reduced-motion: reduce)').matches });
// Text sizes to try: a laptop or a tablet has room for larger words.
const TEXT_SIZES = {
  choice: [17, 16, 15, 14, 13], text: [20, 19, 18, 17, 16, 15, 14],
  largeChoice: [26, 24, 22, 20, 18, 17, 16, 15, 14, 13], largeText: [30, 28, 26, 24, 22, 20, 18, 17, 16, 15, 14],
};
const fitObserver = new ResizeObserver(entries => entries.forEach(({ target }) => {
  const choice = target.closest('[data-state=poll], [data-state=choice]');
  const large = target.clientWidth > 400;
  fitText(target, choice ? (large ? TEXT_SIZES.largeChoice : TEXT_SIZES.choice) : large ? TEXT_SIZES.largeText : TEXT_SIZES.text);
}));

// The answer and its delivery live in ballot.mjs; the screens only show ballot.view().
const ballot = createBallot({
  send: (answer, key) => transport.vote({ role: 'player', playerId: myPlayer?.id, optionId: answer, key }),
  onChange: () => { if (lastSnap) renderPlayerScreen(lastSnap); },
});

// state: 'online' | 'restoring' | 'waiting'
transport.onLink = state => {
  connBadge.setAttribute('aria-label', WORDS.badge[state]);
  connBadge.dataset.link = state;
  linkNotice.hidden = state === 'online';
  linkNotice.textContent = WORDS.link[state] || '';
  const online = state === 'online';
  startGameBtn.disabled = takeoverBtn.disabled = !online;
  startGameBtn.classList.toggle('is-loading', !online);
  startGameBtn.textContent = online ? WORDS.loginButton : 'Загрузка…';
  ballot.link(online);
};

// One way to answer: a key, its line on the screen or the laptop keyboard.
function pick(optionId) {
  const btn = [...playView.querySelectorAll('button[data-opt]')].find(b => b.dataset.opt === optionId);
  if (!btn || btn.disabled || !myPlayer || !activeVoteContext || activeVoteContext.locked) return;
  ballot.choose(optionId);
}

// Issue #6: Persistent delegated click handler so incoming snapshots never drop clicks.
playView.addEventListener('click', (event) => {
  const el = event.target?.closest?.('button[data-opt]');
  if (el) pick(el.dataset.opt);
});

document.addEventListener('keydown', (event) => {
  // Only while the question itself is on the screen.
  if (!activeVoteContext || document.body.classList.contains('contest-on')
    || document.querySelector('.contest-panel.is-open')) return;
  const optionId = answerKey(event, [...playView.querySelectorAll('button[data-opt]')].map(b => b.dataset.opt));
  if (!optionId) return;
  event.preventDefault();
  pick(optionId);
});

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function showRegisterError(msg) {
  if (!msg) {
    registerError.classList.add('hidden');
    registerError.textContent = '';
  } else {
    registerError.classList.remove('hidden');
    registerError.textContent = msg;
  }
}

function renderTeam() {
  const team = teamOf(myPlayer, lastSnap?.teamCount);
  teamBadge.hidden = !team;
  consoleBody.style.setProperty('--team', team ? team.color : '');
  if (team) teamBadge.textContent = team.name;
}


function setRegisteredPlayer(player, token) {
  myPlayer = player;
  wakeLock.on();
  if (token) {
    myToken = token;
    localStorage.setItem(TOKEN_KEY, token);
  }
  localStorage.setItem(PLAYER_KEY, JSON.stringify(player));
  transport.setPresencePlayerId(player.id);
  renderTeam();
  slackNameInput.blur();
  registerView.classList.add('hidden');
  playView.classList.remove('hidden');
}

// «Войти здесь» stands in place of the usual button while the name is taken.
function offerTakeover(on) {
  takeoverBtn.hidden = !on;
  startGameBtn.hidden = on;
}

function clearRegisteredPlayer() {
  leaveSeat();
  myToken = '';
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PLAYER_KEY);
}

// The saved login stays: another tab of this browser may be playing with it.
function leaveSeat() {
  myPlayer = null;
  wakeLock.off();
  currentScreenKey = '';
  activeVoteContext = null;
  ballot.reset();
  syncCountdown(null);
  transport.setPresencePlayerId('');
  renderTeam();
  registerView.classList.remove('hidden');
  playView.classList.add('hidden');
}

function syncCountdown(countdown) {
  const isCountdown = Boolean(countdown && countdown.active && countdown.endsAt);
  const nextKey = isCountdown ? String(countdown.endsAt) : '';
  const slot = document.getElementById('playerCountdownSlot');
  if (slot) {
    if (isCountdown) {
      if (!slot.querySelector('#playerCountdownNum')) {
        slot.innerHTML = `<div class="countdown" role="timer" aria-label="${escapeHtml(WORDS.countdown)}"><span id="playerCountdownNum">10</span></div>`;
      }
    } else if (slot.innerHTML) {
      slot.innerHTML = '';
    }
  }
  if (nextKey === countdownKey && (!isCountdown || countdownTimer)) return;
  countdownKey = nextKey;
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  if (isCountdown) {
    const endsAt = countdown.endsAt;
    const tick = () => {
      const numEl = document.getElementById('playerCountdownNum');
      const left = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
      if (numEl) numEl.textContent = String(left);
    };
    tick();
    countdownTimer = setInterval(tick, 200);
  }
}

function buildSelectedBannerHtml(snap) {
  if (!snap.selectedPlayer) return '';
  if (snap.selectedPlayer.id === myPlayer?.id) return `<p class="picked is-me">${escapeHtml(WORDS.selectedMe)}</p>`;
  return `<p class="picked">${escapeHtml(fill(WORDS.selected, { player: snap.selectedPlayer.name }))}</p>`;
}

function updateSelectedSlot(snap) {
  const slot = document.getElementById('playerSelectedSlot');
  if (!slot) return;
  const html = buildSelectedBannerHtml(snap);
  if (slot.dataset.html !== html) {
    slot.dataset.html = html;
    slot.innerHTML = html;
  }
}

// ---------- The console: a screen and a deck. Built once per screenKey, then updated in place. ----------

// Without a deck there is nothing to press, and the screen takes the whole console.
function mountScreen({ state, body, message = false, foot = true, deck = '', scene = '' }) {
  fitObserver.disconnect();
  playView.classList.toggle('has-form', deck.includes('<form'));
  playView.innerHTML = `
    <div class="screen" data-state="${state}">
      ${scene ? `<img class="scene" src="${escapeHtml(scene)}" alt="">` : ''}
      <div class="screen-body${message ? ' is-message' : ''}">${body}</div>
      ${foot ? '<div class="screen-foot"><p class="screen-status" aria-live="polite"></p><div id="playerCountdownSlot"></div></div>' : ''}
    </div>
    ${deck}`;
  if (!message) fitObserver.observe(playView.querySelector('.screen-body'));
}

function setStatus(text, tone = '') {
  const el = playView.querySelector('.screen-status');
  if (!el) return;
  el.status = { text, tone };
  drawStatus();
}

// News about the previous answer takes the status line for a while, so it never covers the question.
function drawStatus() {
  const el = playView.querySelector('.screen-status');
  if (!el) return;
  el.status ??= { text: el.textContent, tone: '' };
  const { notice } = ballot.view();
  const { text, tone } = notice ? { text: notice, tone: 'alert' } : el.status;
  if (el.textContent !== text) el.textContent = text;
  el.className = `screen-status${tone ? ` is-${tone}` : ''}`;
}

function askHtml(question) {
  return `<div class="ask"><p class="ask-text">${escapeHtml(question)}</p></div>`;
}

function identityDeck(status = '') {
  return `<div class="deck identity-deck">
    <strong class="display-name${myPlayer.name.length > 20 ? ' long' : ''}">${escapeHtml(myPlayer.name)}</strong>
    <div class="identity-status"><span class="screen-status" role="status">${escapeHtml(status)}</span><div id="playerCountdownSlot"></div></div>
  </div>`;
}

function mountSpeaker(snap) {
  const screenKey = `speaker:${snap.sessionId}`;
  if (currentScreenKey === screenKey) return;
  currentScreenKey = screenKey;
  mountScreen({ state: 'speaker', message: true, foot: false,
    body: `<img class="speaker-photo" src="${escapeHtml(PICTURES.speaker)}" alt="${escapeHtml(WORDS.speaker)}">`,
    deck: `<div class="deck identity-deck"><strong class="display-name">${escapeHtml(WORDS.speaker)}</strong>
      <div class="identity-status"><span class="screen-status">${escapeHtml(WORDS.speakerHint)}</span></div></div>` });
}

function mountChoices(question, slots, boxy) {
  const answers = slots.filter(s => s.label || !s.off).map(({ id, label, off }) =>
    `<button type="button" class="${boxy ? 'poll-answer' : 'row'}${off ? ' is-off' : ''}" data-opt="${escapeHtml(id)}"${off ? ' data-off disabled' : ''}><b>${escapeHtml(id)}</b><span>${escapeHtml(label)}</span></button>`
  ).join('');
  mountScreen({
    state: boxy ? 'poll' : 'choice', foot: false,
    body: `<div id="playerSelectedSlot"></div>${question}${answers}`,
    deck: identityDeck(),
  });
}

function updateKeys(locked, marks) {
  for (const btn of playView.querySelectorAll('button[data-opt]')) {
    btn.disabled = locked || 'off' in btn.dataset;
    const on = marks(btn.dataset.opt);
    btn.setAttribute('aria-pressed', String(Boolean(on.selected)));
    for (const [name, value] of Object.entries(on)) btn.classList.toggle(name, Boolean(value));
  }
}

// Contests (contests/live/remote.mjs) load only when the host starts one.
let contest = null;
let contestLoading = false;
const contestInbox = {}; // the latest contest message of each type
transport.onContest = msg => {
  contestInbox[msg.type] = msg;
  contest?.receive(msg);
};
function syncContest(snap) {
  const pub = myPlayer && snap.contest;
  document.body.classList.toggle('contest-on', Boolean(contest && pub && !pub.bg));
  if (!pub) return contest?.close();
  if (contest) return contest.update(snap, contestInbox);
  if (contestLoading) return;
  contestLoading = true;
  import('./contests/live/remote.mjs?v=wide2')
    .then(({ joinContest }) => joinContest({
      root: document.getElementById('contestView'),
      teams: TEAMS,
      playerName: () => myPlayer?.name,
      act: action => transport.vote({ role: 'player', playerId: myPlayer?.id, optionId: { contest: action } }),
    }))
    .then(joined => { contest = joined; }, error => console.error('Contest', error))
    .finally(() => {
      contestLoading = false;
      if (contest && lastSnap) syncContest(lastSnap);
    });
}

let contestQuestion = '';
function renderPlayerScreen(snap) {
  ballot.sync(snap);
  renderPlayerScreenBody(snap);
  drawStatus();
  const { status } = ballot.view();
  const asked = myPlayer && questionOf(snap);
  pulse(asked?.open ? asked.key : '', status);
  syncContest(snap);
  // A new question must be seen even by someone writing in the contest panel.
  const question = snap.embeddedGame?.key || '';
  if (question && question !== contestQuestion && contest && snap.contest?.bg) {
    contest.fold();
  }
  contestQuestion = question;
}

// The typed text stays in its field; only the status line and the button change.
function updateExpertForm() {
  const vote = ballot.view();
  const send = playView.querySelector('#expertForm button');
  setStatus(ballotText(vote) || WORDS.hostDecides, { waiting: 'alert', closed: 'alert', rejected: 'bad' }[vote.status]);
  send.disabled = vote.status === 'sending';
  send.textContent = vote.status === 'accepted' ? WORDS.change : WORDS.send;
}

function setShowTheme(show = '') {
  const el = document.getElementById('console');
  if (!el) return;
  if (show) el.dataset.show = show;
  else delete el.dataset.show;
}

function renderPlayerScreenBody(snap) {
  lastSnap = snap;
  if (Array.isArray(snap.players)) rosterSize = snap.players.length;

  // If server was wiped and our player no longer exists in roster -> show registration again
  if (myPlayer && Array.isArray(snap.players) && !snap.players.some((p) => p.id === myPlayer.id)) {
    clearRegisteredPlayer();
    setShowTheme('');
    showRegisterError(WORDS.loginReset);
  }

  // Tolya speaks to everyone: nobody is asked to sign in over him.
  const speaker = Boolean(snap.phase === 'prologue' && snap.speaker && !snap.embeddedGame);
  if (!myPlayer) {
    setShowTheme('');
    registerView.classList.toggle('hidden', speaker);
    playView.classList.toggle('hidden', !speaker);
    if (speaker) mountSpeaker(snap);
    return;
  }

  // Keep player info fresh
  const serverMe = Array.isArray(snap.players) ? snap.players.find((p) => p.id === myPlayer.id) : null;
  if (serverMe) myPlayer = serverMe;
  renderTeam();

  if (snap.phase === 'lobby') {
    setShowTheme('');
    activeVoteContext = null;
    syncCountdown(null);
    const onlineCount = snap.onlineCount ?? rosterSize;
    const team = teamOf(myPlayer, snap.teamCount);
    const screenKey = `lobby:${snap.sessionId}:${myPlayer.id}:${myPlayer.number}:${myPlayer.name}:${team?.name ?? ''}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      mountScreen({ state: 'lobby', message: true, foot: false, scene: PICTURES.lobby, body: `
        <p class="screen-title">${escapeHtml(WORDS.lobby)}</p>
        <p class="screen-note">${escapeHtml(WORDS.lobbyHint)}</p>`,
        deck: identityDeck() });
    }
    setStatus(fill(WORDS.online, { online: onlineCount, total: Math.max(rosterSize, onlineCount) }));
    return;
  }

  if (speaker) {
    activeVoteContext = null;
    syncCountdown(null);
    setShowTheme('');
    return mountSpeaker(snap);
  }

  if (snap.phase === 'prologue' && snap.groups) {
    activeVoteContext = null;
    syncCountdown(null);
    setShowTheme('boxy');
    // The nickname is here only after the lord has come to this group.
    const { options, members, shown } = snap.groups;
    const mine = options.find((o) => members[o.id].includes(myPlayer.id));
    const nickname = mine && shown[mine.id];
    const screenKey = `groups:${snap.sessionId}:${snap.groups.gameId}:${mine?.id}:${nickname}`;
    if (currentScreenKey === screenKey) return;
    currentScreenKey = screenKey;
    const body = nickname !== undefined
      ? `<p class="screen-note">${escapeHtml(WORDS.groupMine)}</p><p class="screen-title">${escapeHtml(nickname || mine.label)}</p>${nickname ? `<p class="screen-note">${escapeHtml(mine.label)}</p>` : ''}`
      : `<p class="screen-title">${escapeHtml(mine ? WORDS.groupsWait : WORDS.groupsLate)}</p><p class="screen-note">${escapeHtml(mine ? WORDS.groupsWaitHint : WORDS.groupsLateHint)}</p>`;
    mountScreen({ state: 'group', message: true, foot: false, scene: PICTURES.groups, body, deck: identityDeck('Голосование завершено') });
    return;
  }

  if (snap.phase === 'prologue') {
    const eg = snap.embeddedGame;
    if (eg) {
      const showFormat = eg.show || (eg.kind === 'choices' ? 'millionaire' : 'pole_chudes');
      setShowTheme(eg.groups || eg.lord ? 'boxy' : showFormat);
      const questionHtml = askHtml(eg.question);

      if (eg.kind === 'choices' && Array.isArray(eg.options) && eg.options.length > 0) {
        const roundKey = `${snap.sessionId}:emb:${eg.key}:${eg.attemptSig || ''}`;
        const myVote = ballot.view();
        const locked = Boolean(eg.resolvedOptionId || eg.tieBreak);
        activeVoteContext = { locked };

        const optSig = eg.options.map((o) => `${o.id}:${o.label}`).join('|');
        const screenKey = `emb-choices:${eg.groups || eg.lord ? 'boxy' : showFormat}:${roundKey}:${eg.question || ''}:${optSig}`;
        if (currentScreenKey !== screenKey) {
          currentScreenKey = screenKey;
          const slots = eg.groups ? eg.options : keySlots(eg.options, seenOptions.key === eg.key ? seenOptions.options : []);
          seenOptions = { key: eg.key, options: slots.filter(s => s.label) };
          mountChoices(questionHtml, slots, eg.groups || eg.lord || showFormat === 'boxy');
        }

        // Update dynamic state in-place without rebuilding buttons
        updateSelectedSlot(snap);
        syncCountdown(snap.countdown);
        const decided = eg.tieBreak ? WORDS.tie : eg.resolvedOptionId ? fill(WORDS.chosen, { id: eg.resolvedOptionId }) : '';
        if (eg.groups) {
          const status = { accepted: 'Голос принят', sending: 'Отправляем…', waiting: 'Ждём связи', closed: 'Голосование завершено' };
          setStatus(status[myVote.status] || myVote.error || WORDS.pick,
            { accepted: 'good', waiting: 'alert', closed: 'alert', rejected: 'bad' }[myVote.status]);
        } else setStatus([decided, ballotText(myVote)].filter(Boolean).join(' ') || WORDS.pick,
          eg.tieBreak || ['waiting', 'closed'].includes(myVote.status) ? 'alert' : myVote.status === 'rejected' ? 'bad' : '');
        updateKeys(locked, id => ({
          selected: myVote.answer === id && myVote.status !== 'closed',
          'result-final': eg.resolvedOptionId === id,
        }));
        return;
      }

      // Keep the live input mounted while other players submit their versions.
      if (eg.kind==='input' && ['chgk','pole_chudes'].includes(showFormat)) {
        activeVoteContext = null;
        syncCountdown(null);
        const key=JSON.stringify([snap.sessionId,eg.key,myPlayer.id]);
        currentScreenKey = `emb-input:${key}`;
        if (playView.querySelector('#expertForm')?.dataset.key===key) return updateExpertForm();
        const field=showFormat==='pole_chudes'?WORDS.letterField:WORDS.answerField;
        mountScreen({ state: 'input', body: questionHtml, deck: `
          <form id="expertForm" class="deck deck-form">
            <div><input id="expertText" class="field" placeholder="${escapeHtml(field)}" aria-label="${escapeHtml(field)}" maxlength="80" autocomplete="off" required enterkeyhint="send">
            <button class="plate is-main" type="submit">${escapeHtml(WORDS.send)}</button></div>
          </form>` });
        const form=playView.querySelector('#expertForm');
        form.dataset.key=key;
        const input=form.querySelector('input'), send=form.querySelector('button');
        form.onsubmit=event=>{
          event.preventDefault();
          const text=input.value.trim();
          if(text&&!send.disabled)ballot.choose({key:eg.key,text});
        };
        return updateExpertForm();
      }

      // Embedded letter game
      activeVoteContext = null;
      const screenKey = `emb-info:${snap.sessionId}:${eg.key}:${eg.question || ''}`;
      if (currentScreenKey !== screenKey) {
        currentScreenKey = screenKey;
        mountScreen({ state: 'info', body: `<div id="playerSelectedSlot"></div>${questionHtml}` });
      }
      updateSelectedSlot(snap);
      syncCountdown(snap.countdown);
      setStatus('');
      return;
    }

    activeVoteContext = null;
    setShowTheme('');
    syncCountdown(null);
    const screenKey = `prologue-wait:${snap.sessionId}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      mountScreen({ state: 'film', message: true, foot: false, scene: PICTURES.film, body: `
        <p class="screen-title">${escapeHtml(WORDS.film)}</p>
        <p class="screen-note">${escapeHtml(WORDS.filmHint)}</p>`,
        deck: identityDeck() });
    }
    return;
  }

}

let signingIn = false;
function finishLogin(res) {
  if (!res.ok) {
    // A second tab shares localStorage with the first. Never erase its saved login.
    wakeLock.off();
    if (res.code === 'KICKED') {
      // Not one tap away from the same name again.
      clearRegisteredPlayer();
      slackNameInput.value = '';
    } else if (res.code === 'TAKEN_OVER') {
      if (myPlayer) slackNameInput.value = myPlayer.name;
      leaveSeat();
    } else if (myPlayer) {
      myPlayer = null;
      transport.setPresencePlayerId('');
      renderTeam();
      registerView.classList.remove('hidden');
      playView.classList.add('hidden');
    }
    offerTakeover(res.code === 'NAME_IN_USE');
    showRegisterError(res.error || 'Ошибка регистрации.');
    if (lastSnap) renderPlayerScreen(lastSnap);
    return;
  }
  showRegisterError('');
  offerTakeover(false);
  setRegisteredPlayer(res.player, res.token);
  ballot.connected(res.vote);
  contest?.reconnected();
  if (lastSnap?.players?.some(p=>p.id===myPlayer.id)) renderPlayerScreen(lastSnap);
}
transport.onResume = finishLogin;

async function signIn(name, { automatic = false, takeover = false } = {}) {
  if (signingIn || myPlayer) return;
  signingIn = true;
  showRegisterError('');
  try {
    let result = await transport.register(name, myToken, takeover);
    if (automatic && result.code === 'NAME_IN_USE') {
      // A reload can briefly overlap the old connection.
      await new Promise(resolve => setTimeout(resolve, 450));
      result = await transport.register(name, myToken);
    }
    finishLogin(result);
  } catch {
    wakeLock.off();
    showRegisterError(WORDS.loginFailed);
  } finally {
    signingIn = false;
  }
}

registerForm.addEventListener('submit', ev => {
  ev.preventDefault();
  wakeLock.on(); // while this press still counts as a tap
  signIn(slackNameInput.value.trim());
});
takeoverBtn.addEventListener('click', event => {
  if (event.detail > 1) return; // the second half of a double click on «Войти в игру»
  wakeLock.on();
  signIn(slackNameInput.value.trim(), { takeover: true });
});
slackNameInput.addEventListener('input', () => { // another name, another seat
  if (takeoverBtn.hidden) return;
  offerTakeover(false);
  showRegisterError('');
});

async function boot() {
  const mode = await transport.init();
  if (mode === 'local') {
    transport.onLink('online');
  }

  transport.subscribe(renderPlayerScreen);
  // Try silent reconnect if token exists
  const savedInfoRaw = localStorage.getItem(PLAYER_KEY);
  if (myToken && savedInfoRaw) {
    try {
      const saved = JSON.parse(savedInfoRaw);
      slackNameInput.value = saved.name;
      await signIn(saved.name, { automatic: true });
    } catch {
      clearRegisteredPlayer();
    }
  }

  if(myPlayer && lastSnap?.players?.some(p=>p.id===myPlayer.id)) renderPlayerScreen(lastSnap);
}

boot();
