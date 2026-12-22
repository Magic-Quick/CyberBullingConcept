import { LiveGameTransport } from './shared/transport.mjs?v=ny51';
import { ENDINGS } from './shared/game_data.mjs?v=ny51';
import { TEAMS, teamOf } from './shared/teams.mjs?v=ny51';
import { createBallot, ballotText, questionOf } from './shared/ballot.mjs?v=ny51';
import { createWakeLock } from './shared/wake_lock.mjs?v=ny51';
import { PlayerDepthParallax } from './shared/depth_parallax_view.mjs';
import { WORDS, PICTURES } from './shared/remote-words.mjs?v=ny51';
import { fill, keySlots, answerKey, createPulse, showPress, watchKeyboard, fitText } from './shared/console.mjs?v=ny51';

const TOKEN_KEY = 'plbx_live_player_token_v1';
const PLAYER_KEY = 'plbx_live_player_info_v1';

const transport = new LiveGameTransport();
const depthView = new PlayerDepthParallax();
const wakeLock = createWakeLock();
let myPlayer = null;
let myToken = localStorage.getItem(TOKEN_KEY) || '';
let countdownTimer = null;
let countdownKey = '';
let lastSnap = null;
let currentScreenKey = '';
let currentBgLayer = null;
let activeVoteContext = null;
let seenOptions = { key: '', options: [] };   // to keep a crossed-out option on its place

const consoleBody = document.getElementById('console');
const zoomView = document.getElementById('zoomView');
const linkNotice = document.getElementById('linkNotice');
const connBadge = document.getElementById('connBadge');
const playerIdentity = document.getElementById('playerIdentity');
const teamBadge = document.getElementById('teamBadge');
const registerView = document.getElementById('registerView');
const playView = document.getElementById('playView');
const registerForm = document.getElementById('registerForm');
const slackNameInput = document.getElementById('slackNameInput');
const registerError = document.getElementById('registerError');
const playerNotice = document.getElementById('playerNotice');

document.getElementById('loginHint').textContent = WORDS.loginHint;
document.getElementById('startGameBtn').textContent = WORDS.loginButton;
document.getElementById('loginLogo').hidden = !PICTURES.login;
if (PICTURES.login) document.getElementById('loginLogo').src = PICTURES.login;
slackNameInput.placeholder = WORDS.loginField;
slackNameInput.setAttribute('aria-label', WORDS.loginField);
playerIdentity.textContent = WORDS.guest;
zoomView.querySelector('button').textContent = WORDS.pictureClose;
zoomView.addEventListener('click', () => zoomView.close());
showPress(document);
watchKeyboard(consoleBody);

const pulse = createPulse({ quiet: () => matchMedia('(prefers-reduced-motion: reduce)').matches });
const fitObserver = new ResizeObserver(entries => entries.forEach(e => fitText(e.target)));

// The answer and its delivery live in ballot.mjs; the screens only show ballot.view().
const ballot = createBallot({
  send: (answer, key) => transport.vote({ role: 'player', playerId: myPlayer?.id, optionId: answer, key }),
  onChange: () => { if (lastSnap) renderPlayerScreen(lastSnap); },
});

// state: 'online' | 'restoring' | 'waiting'
transport.onLink = state => {
  connBadge.textContent = WORDS.badge[state];
  connBadge.dataset.link = state;
  linkNotice.hidden = state === 'online';
  linkNotice.textContent = WORDS.link[state] || '';
  document.getElementById('startGameBtn').disabled = state !== 'online';
  ballot.link(state === 'online');
};

// One way to answer: a key, its line on the screen or the laptop keyboard.
function pick(optionId) {
  const btn = [...playView.querySelectorAll('button[data-opt]')].find(b => b.dataset.opt === optionId);
  if (!btn || btn.disabled || !myPlayer || !activeVoteContext || activeVoteContext.locked) return;
  ballot.choose(optionId);
}

// Issue #6: Persistent delegated click handler so incoming snapshots never drop clicks.
playView.addEventListener('click', (event) => {
  const thumb = event.target?.closest?.('.thumb');
  if (thumb) {
    zoomView.querySelector('img').src = thumb.querySelector('img').src;
    zoomView.showModal();
    return;
  }
  const el = event.target?.closest?.('button[data-opt], [data-row]');
  if (el) pick(el.dataset.opt || el.dataset.row);
});

document.addEventListener('keydown', (event) => {
  // Only while the question itself is on the screen.
  if (!activeVoteContext || zoomView.open || document.body.classList.contains('contest-on')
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

const playerLabel = player => fill(WORDS.player, { number: String(player.number).padStart(2, '0'), name: player.name });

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
  playerIdentity.textContent = playerLabel(player);
  slackNameInput.blur();
  registerView.classList.add('hidden');
  playView.classList.remove('hidden');
}

function clearRegisteredPlayer() {
  myPlayer = null;
  wakeLock.off();
  myToken = '';
  currentScreenKey = '';
  currentBgLayer = null;
  activeVoteContext = null;
  ballot.reset();
  playerNotice.classList.add('hidden');
  syncCountdown(null);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PLAYER_KEY);
  transport.setPresencePlayerId('');
  playerIdentity.textContent = WORDS.guest;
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
  return `<p class="picked">${escapeHtml(fill(WORDS.selected, { player: playerLabel(snap.selectedPlayer) }))}</p>`;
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
function mountScreen({ state, body, message = false, foot = true, deck = '' }) {
  if (zoomView.open) zoomView.close();
  fitObserver.disconnect();
  playView.classList.toggle('has-form', deck.includes('<form'));
  playView.classList.toggle('keys-enter', deck.includes('deck-keys') && !playView.querySelector('.deck-keys'));
  playView.classList.remove('keys-off');
  playView.innerHTML = `
    <div class="screen" data-state="${state}">
      <div class="screen-body${message ? ' is-message' : ''}">${body}</div>
      ${foot ? '<div class="screen-foot"><p class="screen-status" aria-live="polite"></p><div id="playerCountdownSlot"></div></div>' : ''}
    </div>
    ${deck}`;
  if (!message) fitObserver.observe(playView.querySelector('.screen-body'));
}

function setStatus(text, tone = '') {
  const el = playView.querySelector('.screen-status');
  if (!el) return;
  if (el.textContent !== text) el.textContent = text;
  el.className = `screen-status${tone ? ` is-${tone}` : ''}`;
}

function askHtml(question, picture) {
  const thumb = picture ? `<button type="button" class="thumb" aria-label="${escapeHtml(WORDS.picture)}"><img src="${escapeHtml(picture)}" alt=""></button>` : '';
  return `<div class="ask"><p class="ask-text">${escapeHtml(question)}</p>${thumb}</div>`;
}

function keysHtml(slots) {
  const keys = slots.map(({ id, label, off }, i) => {
    const cap = `<span class="cap">${escapeHtml(id)}</span>`;
    return label || !off
      ? `<button type="button" class="key" data-opt="${escapeHtml(id)}" data-n="${i + 1}"${off ? ' data-off' : ''} aria-label="${escapeHtml(`${id}. ${label}`)}">${cap}</button>`
      : `<span class="key" aria-hidden="true">${cap}</span>`;
  }).join('');
  return `<div class="deck deck-keys" style="--key-rows:${Math.ceil(slots.length / 2)}">${keys}</div>`;
}

function rowsHtml(slots) {
  return `<ul class="rows">${slots.filter(s => s.label || !s.off).map(({ id, label, off }) =>
    `<li class="row${off ? ' is-off' : ''}" data-row="${escapeHtml(id)}"><b>${escapeHtml(id)}</b><span>${escapeHtml(label)}</span></li>`).join('')}</ul>`;
}

// marks(id) → class names for the key and its line on the screen.
function updateKeys(locked, marks) {
  let shown = !locked;   // closed keys stay only while they show a choice
  for (const btn of playView.querySelectorAll('button[data-opt]')) {
    btn.disabled = locked || 'off' in btn.dataset;
    const on = marks(btn.dataset.opt);
    btn.setAttribute('aria-pressed', String(Boolean(on.selected)));
    shown ||= Object.values(on).some(Boolean);
    for (const el of [btn, playView.querySelector(`[data-row="${CSS.escape(btn.dataset.opt)}"]`)]) {
      for (const [name, value] of Object.entries(on)) el?.classList.toggle(name, Boolean(value));
    }
  }
  playView.classList.toggle('keys-off', !shown);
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
  import('./contests/live/remote.mjs?v=ny51')
    .then(({ joinContest }) => joinContest({
      root: document.getElementById('contestView'),
      teams: TEAMS,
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
  const { notice, status } = ballot.view();
  const asked = myPlayer && questionOf(snap);
  pulse(asked?.open ? asked.key : '', status);
  playerNotice.textContent = notice;
  playerNotice.classList.toggle('hidden', !notice || !myPlayer);
  syncContest(snap);
  // A new question must be seen even by someone writing in the contest panel.
  const question = snap.embeddedGame?.key || '';
  if (question && question !== contestQuestion && contest && snap.contest?.bg) {
    contest.fold();
  }
  contestQuestion = question;
  const bgLayer = playView.querySelector('.player-media-box');
  if (bgLayer && bgLayer !== currentBgLayer) {
    currentBgLayer = bgLayer;
    depthView.mount(bgLayer, bgLayer.querySelector('img').getAttribute('src'));
  }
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

  // If server was wiped and our player no longer exists in roster -> show registration again
  if (myPlayer && Array.isArray(snap.players) && !snap.players.some((p) => p.id === myPlayer.id)) {
    clearRegisteredPlayer();
    setShowTheme('');
    showRegisterError(WORDS.loginReset);
    return;
  }

  if (!myPlayer) { setShowTheme(''); return; }

  // Keep player info fresh
  const serverMe = Array.isArray(snap.players) ? snap.players.find((p) => p.id === myPlayer.id) : null;
  if (serverMe) myPlayer = serverMe;
  renderTeam();

  if (snap.phase === 'lobby') {
    setShowTheme('');
    activeVoteContext = null;
    syncCountdown(null);
    const onlineCount = snap.onlineCount ?? (snap.players || []).length;
    const totalCount = (snap.players || []).length;
    const team = teamOf(myPlayer, snap.teamCount);
    const screenKey = `lobby:${snap.sessionId}:${myPlayer.id}:${myPlayer.number}:${myPlayer.name}:${team?.name ?? ''}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      mountScreen({ state: 'lobby', message: true, foot: false, body: `
        ${PICTURES.lobby ? `<div class="player-media-box"><img src="${escapeHtml(PICTURES.lobby)}" alt=""></div>` : ''}
        <p class="screen-title">${escapeHtml(WORDS.lobby)}</p>
        <p class="screen-note" id="lobbyOnlineNote"></p>`,
        deck: `<div class="deck"><div class="deck-status-pill"><span class="dot"></span>${team ? escapeHtml(team.name) : escapeHtml(myPlayer.name)}</div></div>` });
    }
    const lobbyOnline = document.getElementById('lobbyOnlineNote');
    if (lobbyOnline) lobbyOnline.textContent = fill(WORDS.online, { online: onlineCount, total: totalCount });
    setStatus(fill(WORDS.online, { online: onlineCount, total: totalCount }));
    return;
  }

  if (snap.phase === 'prologue' && snap.groups) {
    activeVoteContext = null;
    syncCountdown(null);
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
    mountScreen({ state: 'group', message: true, foot: false, body });
    return;
  }

  if (snap.phase === 'prologue') {
    const eg = snap.embeddedGame;
    if (eg) {
      const showFormat = eg.show || (eg.kind === 'choices' ? 'millionaire' : 'pole_chudes');
      setShowTheme(showFormat);
      const questionHtml = askHtml(eg.question, eg.contextImage);

      if (eg.kind === 'choices' && Array.isArray(eg.options) && eg.options.length > 0) {
        const roundKey = `${snap.sessionId}:emb:${eg.key}:${eg.attemptSig || ''}`;
        const myVote = ballot.view();
        const locked = Boolean(eg.resolvedOptionId || eg.tieBreak);
        activeVoteContext = { locked };

        const optSig = eg.options.map((o) => `${o.id}:${o.label}`).join('|');
        const screenKey = `emb-choices:${roundKey}:${eg.contextImage || ''}:${eg.question || ''}:${optSig}`;
        if (currentScreenKey !== screenKey) {
          currentScreenKey = screenKey;
          const slots = eg.groups ? eg.options : keySlots(eg.options, seenOptions.key === eg.key ? seenOptions.options : []);
          seenOptions = { key: eg.key, options: slots.filter(s => s.label) };
          mountScreen({ state: 'choice', body: `<div id="playerSelectedSlot"></div>${questionHtml}${rowsHtml(slots)}`, deck: keysHtml(slots) });
        }

        // Update dynamic state in-place without rebuilding buttons
        updateSelectedSlot(snap);
        syncCountdown(snap.countdown);
        const decided = eg.tieBreak ? WORDS.tie : eg.resolvedOptionId ? fill(WORDS.chosen, { id: eg.resolvedOptionId }) : '';
        setStatus([decided, ballotText(myVote)].filter(Boolean).join(' ') || snap.lordSpeech,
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
            <label for="expertText">${escapeHtml(field)}</label>
            <div><input id="expertText" class="field" maxlength="80" autocomplete="off" required enterkeyhint="send">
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
      const screenKey = `emb-info:${snap.sessionId}:${eg.key}:${eg.contextImage || ''}:${eg.question || ''}`;
      if (currentScreenKey !== screenKey) {
        currentScreenKey = screenKey;
        mountScreen({ state: 'info', body: `<div id="playerSelectedSlot"></div>${questionHtml}` });
      }
      updateSelectedSlot(snap);
      syncCountdown(snap.countdown);
      setStatus(snap.lordSpeech);
      return;
    }

    activeVoteContext = null;
    setShowTheme('');
    syncCountdown(null);
    const screenKey = `prologue-wait:${snap.sessionId}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      mountScreen({ state: 'film', message: true, foot: false, body: `
        <p class="screen-title">${escapeHtml(WORDS.film)}</p>
        <p class="screen-note">${escapeHtml(WORDS.filmHint)}</p>`,
        deck: `<div class="deck"><div class="deck-status-pill"><span class="dot"></span>${escapeHtml(WORDS.badge.online)}</div></div>` });
    }
    return;
  }

  if (snap.phase === 'round_active' || snap.phase === 'round_tiebreak' || snap.phase === 'round_result') {
    const round = snap.currentRound;
    if (!round) return;

    // Pole Chudes: same stage look as Host (without letter keyboard)
    if (round.type === 'pole_chudes') {
      setShowTheme('pole_chudes');
      activeVoteContext = null;
      const ps = snap.poleState;
      const res = snap.roundResult;
      const screenKey = `round-pole:${snap.sessionId}:${round.id}`;
      if (currentScreenKey !== screenKey) {
        currentScreenKey = screenKey;
        mountScreen({ state: 'info', body: `<div id="playerSelectedSlot"></div>${askHtml(round.question)}
          <div id="playerPoleBoard" class="pole-board"></div>
          <p id="playerPoleMistakes" class="pole-mistakes"></p>` });
      }
      updateSelectedSlot(snap);
      syncCountdown(snap.countdown);
      const boardEl = document.getElementById('playerPoleBoard');
      if (boardEl) {
        const cells = [...ps.word].map((ch) => {
          const open = ps.revealedLetters.includes(ch) || snap.phase === 'round_result';
          return `<div class="pole-cell ${open ? 'revealed' : ''}">${open ? ch : ''}</div>`;
        }).join('');
        if (boardEl.dataset.html !== cells) {
          boardEl.dataset.html = cells;
          boardEl.innerHTML = cells;
        }
      }
      const mistakesEl = document.getElementById('playerPoleMistakes');
      if (mistakesEl) {
        const misses = ps.wrongLetters.join(', ');
        mistakesEl.textContent = fill(WORDS.mistakes, { n: ps.wrongLetters.length, max: ps.maxMistakes }) + (misses ? ` (${misses})` : '');
      }
      const over = snap.phase === 'round_result';
      setStatus((over ? `${res?.isCorrect ? WORDS.right : WORDS.wrong} ` : '') + snap.lordSpeech, over ? (res?.isCorrect ? 'good' : 'bad') : '');
      return;
    }

    // Vote rounds: same stage view as Host, WITHOUT vote counts or percentage bars
    setShowTheme(round.show || 'millionaire');
    const roundKey = `${snap.sessionId}:${round.id}`;
    const myVote = ballot.view();
    const locked = snap.phase !== 'round_active';
    const isTie = snap.phase === 'round_tiebreak';
    const isResult = snap.phase === 'round_result';
    activeVoteContext = { locked };

    const screenKey = `round-vote:${roundKey}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      const slots = keySlots(round.options);
      mountScreen({ state: 'choice', body: `<div id="playerSelectedSlot"></div>${askHtml(round.question)}${rowsHtml(slots)}`, deck: keysHtml(slots) });
    }

    updateSelectedSlot(snap);
    syncCountdown(snap.countdown);

    const res = isResult ? snap.roundResult : null;
    if (isTie) setStatus([WORDS.tie, ballotText(myVote)].filter(Boolean).join(' '), 'alert');
    else if (isResult) setStatus(`${res?.isCorrect ? WORDS.right : WORDS.wrong} ${snap.lordSpeech}`, res?.isCorrect ? 'good' : 'bad');
    else setStatus(ballotText(myVote) || snap.lordSpeech, { waiting: 'alert', closed: 'alert', rejected: 'bad' }[myVote.status]);
    updateKeys(locked, id => ({
      selected: !isResult && myVote.answer === id && myVote.status !== 'closed',
      'result-correct': res && id === res.correctOptionId,
      'result-wrong': res && id !== res.correctOptionId && id === res.chosenOptionId,
    }));
    return;
  }

  if (snap.phase === 'ending') {
    setShowTheme('');
    activeVoteContext = null;
    syncCountdown(null);
    const ending = ENDINGS[snap.endingId] || ENDINGS.ending_2;
    const screenKey = `ending:${snap.sessionId}:${snap.endingId}:${snap.score}:${myPlayer.correctVotes}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      mountScreen({ state: 'ending', message: true, foot: false, body: `
        <div class="player-media-box"><img src="${escapeHtml(ending.image)}" alt=""></div>
        <p class="screen-title">${escapeHtml(WORDS.ending)}</p>`,
        deck: `<div class="deck"><div class="deck-status-pill"><span class="dot"></span>${escapeHtml(fill(WORDS.score, { score: snap.score, max: snap.maxScore }))}</div></div>` });
    }
  }
}

let signingIn = false;
function finishLogin(res) {
  if (!res.ok) {
    // A second tab shares localStorage with the first. Never erase its saved login.
    wakeLock.off();
    if (myPlayer) {
      myPlayer = null;
      transport.setPresencePlayerId('');
      playerIdentity.textContent = WORDS.guest;
      renderTeam();
      registerView.classList.remove('hidden');
      playView.classList.add('hidden');
    }
    showRegisterError(res.error || 'Ошибка регистрации.');
    return;
  }
  showRegisterError('');
  setRegisteredPlayer(res.player, res.token);
  ballot.connected(res.vote);
  contest?.reconnected();
  if (lastSnap?.players?.some(p=>p.id===myPlayer.id)) renderPlayerScreen(lastSnap);
}
transport.onResume = finishLogin;

async function signIn(name, automatic = false) {
  if (signingIn || myPlayer) return;
  signingIn = true;
  showRegisterError('');
  try {
    let result = await transport.register(name, myToken);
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

async function boot() {
  const mode = await transport.init();
  if (mode === 'local') {
    transport.onLink('online');
    connBadge.textContent = 'DEMO';
  }

  transport.subscribe(renderPlayerScreen);
  // Try silent reconnect if token exists
  const savedInfoRaw = localStorage.getItem(PLAYER_KEY);
  if (myToken && savedInfoRaw) {
    try {
      const saved = JSON.parse(savedInfoRaw);
      slackNameInput.value = saved.name;
      await signIn(saved.name, true);
    } catch {
      clearRegisteredPlayer();
    }
  }

  if(myPlayer && lastSnap?.players?.some(p=>p.id===myPlayer.id)) renderPlayerScreen(lastSnap);
}

boot();
