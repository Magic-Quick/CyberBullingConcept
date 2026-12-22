import { LiveGameTransport } from './shared/transport.mjs?v=ny45';
import { ENDINGS } from './shared/game_data.mjs?v=ny45';
import { TEAMS } from './shared/teams.mjs?v=ny45';
import { createBallot, ballotText } from './shared/ballot.mjs?v=ny45';
import { createWakeLock } from './shared/wake_lock.mjs?v=ny45';
import { PlayerDepthParallax } from './shared/depth_parallax_view.mjs';

const TOKEN_KEY = 'plbx_live_player_token_v1';
const PLAYER_KEY = 'plbx_live_player_info_v1';

const transport = new LiveGameTransport();
const LINK_TEXT = { online: 'На связи', restoring: 'Восстанавливаем связь…', waiting: 'Ждём ведущего…' };
const depthView = new PlayerDepthParallax();
const wakeLock = createWakeLock();
let myPlayer = null;
let myToken = localStorage.getItem(TOKEN_KEY) || '';
let countdownTimer = null;
let countdownKey = '';
let lastSnap = null;
let currentScreenKey = '';
let currentBgLayer = null;
let currentBgSrc = '';
let activeVoteContext = null;

const connBadge = document.getElementById('connBadge');
const playerIdentity = document.getElementById('playerIdentity');
const teamBadge = document.getElementById('teamBadge');
const registerView = document.getElementById('registerView');
const playView = document.getElementById('playView');
const registerForm = document.getElementById('registerForm');
const slackNameInput = document.getElementById('slackNameInput');
const registerError = document.getElementById('registerError');
const playerNotice = document.getElementById('playerNotice');

// The answer and its delivery live in ballot.mjs; the screens only show ballot.view().
const ballot = createBallot({
  send: (answer, key) => transport.vote({ role: 'player', playerId: myPlayer?.id, optionId: answer, key }),
  onChange: () => { if (lastSnap) renderPlayerScreen(lastSnap); },
});

// state: 'online' | 'restoring' | 'waiting'
transport.onLink = state => {
  connBadge.textContent = LINK_TEXT[state];
  connBadge.className = 'badge ' + (state === 'online' ? 'badge-green' : 'badge-amber');
  connBadge.dataset.link = state;
  document.getElementById('startGameBtn').disabled = state !== 'online';
  ballot.link(state === 'online');
};

// Issue #6: Persistent delegated click handler so incoming snapshots never drop clicks.
playView.addEventListener('click', (event) => {
  const btn = event.target?.closest?.('button[data-opt]');
  if (!btn || btn.disabled || !myPlayer || !activeVoteContext || activeVoteContext.locked) return;
  const optionId = btn.dataset.opt;
  if (optionId) ballot.choose(optionId);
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
  const team = TEAMS[myPlayer?.team];
  teamBadge.hidden = !team;
  if (!team) return;
  teamBadge.textContent = team.name;
  teamBadge.style.setProperty('--team', team.color);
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
  playerIdentity.textContent = `#${String(player.number).padStart(2, '0')} · ${player.name}`;
  registerView.classList.add('hidden');
  playView.classList.remove('hidden');
}

function clearRegisteredPlayer() {
  myPlayer = null;
  wakeLock.off();
  myToken = '';
  currentScreenKey = '';
  currentBgLayer = null;
  currentBgSrc = '';
  activeVoteContext = null;
  ballot.reset();
  playerNotice.classList.add('hidden');
  syncCountdown(null);
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PLAYER_KEY);
  transport.setPresencePlayerId('');
  playerIdentity.textContent = 'Не зарегистрирован';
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
        slot.innerHTML = `
          <div class="countdown-banner" style="justify-content:center; font-size:18px;">
            ⏱️ ИИ-ЛОРД СЧИТАЕТ: <span id="playerCountdownNum">10</span>
          </div>
        `;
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
  const isSelectedMe = snap.selectedPlayer && myPlayer && snap.selectedPlayer.id === myPlayer.id;
  if (isSelectedMe) {
    return `
      <div class="spotlight-pill" style="justify-content:center; font-size:14px; text-align:center;">
        ⚡ ИИ-ЛОРД ВЫБРАЛ ВАС! Назовите ответ голосом ведущему.
      </div>
    `;
  }
  if (snap.selectedPlayer) {
    return `
      <div class="badge badge-amber" style="justify-content:center;">
        🎲 Выбран участник: #${String(snap.selectedPlayer.number).padStart(2, '0')} ${escapeHtml(snap.selectedPlayer.name)}
      </div>
    `;
  }
  return '';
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
  import('./contests/live/remote.mjs?v=ny45')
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
  const { notice } = ballot.view();
  playerNotice.textContent = notice;
  playerNotice.classList.toggle('hidden', !notice || !myPlayer);
  syncContest(snap);
  // A new question must be seen even by someone writing in the contest panel.
  const question = snap.embeddedGame?.key || '';
  if (question && question !== contestQuestion && contest && snap.contest?.bg) {
    contest.fold();
    scrollTo(0, 0);
  }
  contestQuestion = question;
  const bgLayer = playView.querySelector('.player-bg-layer') || playView.querySelector('.player-media-box');
  const img = bgLayer?.querySelector('img');
  const src = img?.getAttribute('src') || '';
  if (bgLayer && src && (bgLayer !== currentBgLayer || src !== currentBgSrc)) {
    currentBgLayer = bgLayer;
    currentBgSrc = src;
    depthView.mount(bgLayer, src);
  }
}

// The typed text stays in its field; only the status line and the button change.
function updateExpertForm() {
  const form = playView.querySelector('#expertForm');
  const vote = ballot.view();
  const send = form.querySelector('button'), status = form.querySelector('output');
  const text = ballotText(vote) || 'Окончательный ответ даёт ведущий';
  if (status.textContent !== text) status.textContent = text;
  send.disabled = vote.status === 'sending';
  send.textContent = vote.status === 'accepted' ? 'Изменить' : 'Отправить';
}

function renderPlayerScreenBody(snap) {
  lastSnap = snap;

  // If server was wiped and our player no longer exists in roster -> show registration again
  if (myPlayer && Array.isArray(snap.players) && !snap.players.some((p) => p.id === myPlayer.id)) {
    clearRegisteredPlayer();
    showRegisterError('Сессия была сброшена ведущим. Введите имя из Slack заново.');
    return;
  }

  if (!myPlayer) return;

  // Keep player info fresh
  const serverMe = Array.isArray(snap.players) ? snap.players.find((p) => p.id === myPlayer.id) : null;
  if (serverMe) myPlayer = serverMe;
  renderTeam();

  if (snap.phase === 'lobby') {
    activeVoteContext = null;
    syncCountdown(null);
    const onlineCount = snap.onlineCount ?? (snap.players || []).length;
    const totalCount = (snap.players || []).length;
    const screenKey = `lobby:${snap.sessionId}:${myPlayer.id}:${myPlayer.number}:${myPlayer.name}:${myPlayer.team}`;
    const team = TEAMS[myPlayer.team];
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      playView.innerHTML = `
        <div class="player-card" style="text-align:center;">
          <div class="badge badge-green" style="align-self:center;">✓ ВЫ В ИГРЕ · НОМЕР #${String(myPlayer.number).padStart(2, '0')}</div>
          <h2 style="font-size:20px;">${escapeHtml(myPlayer.name)}</h2>
          ${team ? `<div class="team-card" style="--team:${team.color}">Ваша команда<strong>${escapeHtml(team.name)}</strong></div>` : ''}
          <div class="player-media-box">
            <img src="../web_assets/images/ship_cistam.png" alt="Ковчег">
          </div>
          <p style="font-size:14px; color:var(--muted);">
            Ждём команду ведущего. Сейчас онлайн: <strong id="lobbyOnlineCount" style="color:var(--cyan);">${onlineCount}</strong> (всего в списке: <span id="lobbyTotalCount">${totalCount}</span>).
          </p>
        </div>
      `;
    } else {
      const onlineEl = document.getElementById('lobbyOnlineCount');
      const totalEl = document.getElementById('lobbyTotalCount');
      if (onlineEl) onlineEl.textContent = String(onlineCount);
      if (totalEl) totalEl.textContent = String(totalCount);
    }
    return;
  }

  if (snap.phase === 'prologue') {
    const eg = snap.embeddedGame;
    if (eg) {
      const isSelectedMe = snap.selectedPlayer && snap.selectedPlayer.id === myPlayer.id;
      const showFormat = eg.show || (eg.kind === 'choices' ? 'millionaire' : 'pole_chudes');
      const bgSrc = eg.image || '../web_assets/images/ship_cistam.png';
      const contextHtml = eg.contextImage ? `
        <div class="player-context-wrap">
          <img class="player-context-img" src="${escapeHtml(eg.contextImage)}" alt="Контекст вопроса">
        </div>
      ` : '';
      const questionHtml = eg.question ? `
        <div class="question-box" style="max-width:760px;">${escapeHtml(eg.question)}</div>
      ` : '';

      if (eg.kind === 'choices' && Array.isArray(eg.options) && eg.options.length > 0) {
        const roundKey = `${snap.sessionId}:emb:${eg.key}:${eg.attemptSig || ''}`;
        const myVote = ballot.view();
        const locked = Boolean(eg.resolvedOptionId || eg.tieBreak);
        activeVoteContext = { locked };

        const bannerText = eg.tieBreak
          ? '⚖️ Голоса разделились почти поровну — решающее слово за Ведущим!'
          : (eg.resolvedOptionId
            ? `✓ Выбран вариант ${eg.resolvedOptionId}${myVote.status === 'closed' ? '. ' + ballotText(myVote) : ''}`
            : (ballotText(myVote) || snap.lordSpeech || 'Голосуйте на своём пульте!'));

        const optSig = eg.options.map((o) => `${o.id}:${o.label}`).join('|');
        const screenKey = `emb-choices:${roundKey}:${showFormat}:${bgSrc}:${eg.contextImage || ''}:${eg.question || ''}:${optSig}`;
        if (currentScreenKey !== screenKey) {
          currentScreenKey = screenKey;
          const optionsHtml = eg.options.map((opt) => `
            <button class="option-btn" data-opt="${escapeHtml(opt.id)}">
              <div class="option-left">
                <span class="option-key">${escapeHtml(opt.id)}</span>
                <span>${escapeHtml(opt.label)}</span>
              </div>
            </button>
          `).join('');

          playView.innerHTML = `
            <section class="player-stage-frame" data-show="${escapeHtml(showFormat)}">
              <div class="player-bg-layer"><img src="${escapeHtml(bgSrc)}" alt=""></div>
              <div class="stage-vignette"></div>
              <div class="stage-layer">
                <div class="stage-header">
                  <span class="badge badge-cyan">ХРОНИКИ · ИНТЕРАКТИВ</span>
                  <div id="playerCountdownSlot"></div>
                </div>
                <div class="stage-center">
                  <div id="playerSelectedSlot"></div>
                  ${questionHtml}
                  ${contextHtml}
                </div>
                <div class="stage-bottom">
                  <div id="playerLordBanner" class="lord-banner"></div>
                  <div class="options-grid">${optionsHtml}</div>
                </div>
              </div>
            </section>
          `;
        }

        // Update dynamic state in-place without rebuilding buttons
        updateSelectedSlot(snap);
        syncCountdown(snap.countdown);
        const bannerEl = document.getElementById('playerLordBanner');
        if (bannerEl) {
          bannerEl.classList.toggle('tie-alert', Boolean(eg.tieBreak));
          const html = `<strong>ИИ-ЛОРД:</strong> ${escapeHtml(bannerText)}`;
          if (bannerEl.dataset.html !== html) {
            bannerEl.dataset.html = html;
            bannerEl.innerHTML = html;
          }
        }
        playView.querySelectorAll('button[data-opt]').forEach((btn) => {
          const optId = btn.dataset.opt;
          btn.disabled = locked;
          btn.classList.toggle('selected', myVote.answer === optId && myVote.status !== 'closed');
          btn.classList.toggle('result-correct', eg.resolvedOptionId === optId);
        });
        return;
      }

      // Keep the live input mounted while other players submit their versions.
      if (eg.kind==='input' && ['chgk','pole_chudes'].includes(showFormat)) {
        activeVoteContext = null;
        syncCountdown(null);
        const key=JSON.stringify([snap.sessionId,eg.key,myPlayer.id]);
        currentScreenKey = `emb-input:${key}`;
        if (playView.querySelector('#expertForm')?.dataset.key===key) return updateExpertForm();
        playView.innerHTML=`
          <section class="player-stage-frame" data-show="${showFormat}">
            <div class="player-bg-layer"><img src="${escapeHtml(bgSrc)}" alt=""></div>
            <div class="stage-vignette"></div>
            <div class="stage-layer">
              <div class="stage-center">${questionHtml}${contextHtml}</div>
              <form id="expertForm" class="stage-bottom">
                <label for="expertText">${showFormat==='pole_chudes'?'Буква или слово целиком':'Ваша версия'}</label>
                <div><input id="expertText" maxlength="80" autocomplete="off" required enterkeyhint="send">
                <button class="btn btn-primary" type="submit">Отправить</button></div>
                <output aria-live="polite">Окончательный ответ даёт ведущий</output>
              </form>
            </div>
          </section>`;
        const form=playView.querySelector('#expertForm');
        form.dataset.key=key;
        const field=form.querySelector('input'), send=form.querySelector('button');
        form.onsubmit=event=>{
          event.preventDefault();
          const text=field.value.trim();
          if(text&&!send.disabled)ballot.choose({key:eg.key,text});
        };
        return updateExpertForm();
      }

      // Embedded letter game
      activeVoteContext = null;
      const screenKey = `emb-info:${snap.sessionId}:${eg.key}:${showFormat}:${bgSrc}:${eg.contextImage || ''}:${eg.question || ''}`;
      if (currentScreenKey !== screenKey) {
        currentScreenKey = screenKey;
        playView.innerHTML = `
          <section class="player-stage-frame" data-show="${escapeHtml(showFormat)}">
            <div class="player-bg-layer"><img src="${escapeHtml(bgSrc)}" alt=""></div>
            <div class="stage-vignette"></div>
            <div class="stage-layer">
              <div class="stage-header">
                <span class="badge badge-cyan">ХРОНИКИ · ИНТЕРАКТИВ</span>
                <div id="playerCountdownSlot"></div>
              </div>
              <div class="stage-center">
                <div id="playerSelectedSlot"></div>
                ${questionHtml}
                ${contextHtml}
              </div>
              <div class="stage-bottom">
                <div id="playerLordBanner" class="lord-banner"></div>
              </div>
            </div>
          </section>
        `;
      }
      updateSelectedSlot(snap);
      syncCountdown(snap.countdown);
      const bannerEl = document.getElementById('playerLordBanner');
      if (bannerEl) {
        const html = `<strong>ИИ-ЛОРД:</strong> ${escapeHtml(isSelectedMe ? 'Ваш выход! Назовите букву или ответ ведущему.' : (snap.lordSpeech || 'Идёт раунд на экране ведущего.'))}`;
        if (bannerEl.dataset.html !== html) {
          bannerEl.dataset.html = html;
          bannerEl.innerHTML = html;
        }
      }
      return;
    }

    activeVoteContext = null;
    syncCountdown(null);
    const screenKey = `prologue-wait:${snap.sessionId}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      playView.innerHTML = `
        <div class="player-card" style="text-align:center;">
          <div class="badge badge-cyan" style="align-self:center;">ПРОЛОГ ВСЕЛЕННОЙ</div>
          <div class="player-media-box">
            <img src="../web_assets/images/ship_cistam.png" alt="Ковчег">
          </div>
          <p style="font-size:14px; color:var(--muted);">
            Смотрите и слушайте на экране ведущего. Когда начнётся раунд, здесь появятся варианты или поле для ответа.
          </p>
        </div>
      `;
    }
    return;
  }

  if (snap.phase === 'round_active' || snap.phase === 'round_tiebreak' || snap.phase === 'round_result') {
    const round = snap.currentRound;
    if (!round) return;

    // Pole Chudes: same stage look as Host (without letter keyboard)
    if (round.type === 'pole_chudes') {
      activeVoteContext = null;
      const ps = snap.poleState;
      const res = snap.roundResult;
      const screenKey = `round-pole:${snap.sessionId}:${round.id}`;
      if (currentScreenKey !== screenKey) {
        currentScreenKey = screenKey;
        playView.innerHTML = `
          <section class="player-stage-frame" data-show="pole_chudes">
            <div class="player-bg-layer"><img src="${round.image}" alt=""></div>
            <div class="stage-vignette"></div>
            <div class="stage-layer">
              <div class="stage-header">
                <span class="badge badge-cyan">${escapeHtml(round.rubricTitle)}</span>
                <div id="playerCountdownSlot"></div>
              </div>
              <div class="stage-center">
                <div id="playerSelectedSlot"></div>
                <div class="question-box" style="max-width:760px;">${escapeHtml(round.question)}</div>
                <div id="playerPoleBoard" class="pole-board"></div>
                <div id="playerPoleMistakes" class="mono" style="font-size:13px; color:var(--amber);"></div>
              </div>
              <div class="stage-bottom">
                <div id="playerLordBanner" class="lord-banner"></div>
              </div>
            </div>
          </section>
        `;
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
        mistakesEl.textContent = `Ошибок: ${ps.wrongLetters.length} / ${ps.maxMistakes}${ps.wrongLetters.length ? ' · Промахи: ' + ps.wrongLetters.join(', ') : ''}`;
      }
      const bannerEl = document.getElementById('playerLordBanner');
      if (bannerEl) {
        bannerEl.style.borderColor = snap.phase === 'round_result' ? (res?.isCorrect ? 'var(--green)' : 'var(--red)') : '';
        const html = `<strong>${snap.phase === 'round_result' ? (res?.isCorrect ? '✅ ВЕРНО:' : '❌ ПРОМАХ:') : 'ИИ-ЛОРД:'}</strong> ${escapeHtml(snap.lordSpeech)}`;
        if (bannerEl.dataset.html !== html) {
          bannerEl.dataset.html = html;
          bannerEl.innerHTML = html;
        }
      }
      return;
    }

    // Vote rounds: same stage view as Host, WITHOUT vote counts or percentage bars
    const roundKey = `${snap.sessionId}:${round.id}`;
    const myVote = ballot.view();
    const locked = snap.phase !== 'round_active';
    const isTie = snap.phase === 'round_tiebreak';
    const isResult = snap.phase === 'round_result';
    activeVoteContext = { locked };

    const screenKey = `round-vote:${roundKey}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      const optionsHtml = round.options.map((opt) => `
        <button class="option-btn" data-opt="${escapeHtml(opt.id)}">
          <div class="option-left">
            <span class="option-key">${escapeHtml(opt.id)}</span>
            <span>${escapeHtml(opt.label)}</span>
          </div>
          <span class="mono choice-tag" style="font-size:11px; color:var(--cyan); display:none;">★ ВАШ ВЫБОР</span>
        </button>
      `).join('');

      playView.innerHTML = `
        <section class="player-stage-frame" data-show="${escapeHtml(round.format)}">
          <div class="player-bg-layer"><img src="${round.image}" alt=""></div>
          <div class="stage-vignette"></div>
          <div class="stage-layer">
            <div class="stage-header">
              <span class="badge badge-cyan">${escapeHtml(round.rubricTitle)}</span>
              <div id="playerCountdownSlot"></div>
            </div>
            <div class="stage-center">
              <div id="playerSelectedSlot"></div>
              <div class="question-box" style="max-width:760px;">${escapeHtml(round.question)}</div>
            </div>
            <div class="stage-bottom">
              <div id="playerLordBanner" class="lord-banner"></div>
              <div class="options-grid">${optionsHtml}</div>
              <div id="playerStatusLine"></div>
            </div>
          </div>
        </section>
      `;
    }

    updateSelectedSlot(snap);
    syncCountdown(snap.countdown);

    const bannerEl = document.getElementById('playerLordBanner');
    if (bannerEl) {
      bannerEl.classList.toggle('tie-alert', isTie);
      const html = `<strong>${isTie ? '⚖️ РЕШАЮЩЕЕ СЛОВО ВЕДУЩЕГО:' : 'ИИ-ЛОРД:'}</strong> ${escapeHtml(snap.lordSpeech)}`;
      if (bannerEl.dataset.html !== html) {
        bannerEl.dataset.html = html;
        bannerEl.innerHTML = html;
      }
    }

    playView.querySelectorAll('button[data-opt]').forEach((btn) => {
      const optId = btn.dataset.opt;
      const isSelected = myVote.answer === optId && myVote.status !== 'closed';
      let isCorrect = false;
      let isWrong = false;
      if (isResult && snap.roundResult) {
        isCorrect = optId === snap.roundResult.correctOptionId;
        isWrong = !isCorrect && optId === snap.roundResult.chosenOptionId;
      }
      btn.disabled = locked;
      btn.classList.toggle('result-correct', isCorrect);
      btn.classList.toggle('result-wrong', isWrong);
      btn.classList.toggle('selected', !isResult && isSelected);
      const tag = btn.querySelector('.choice-tag');
      if (tag) tag.style.display = isSelected && !isResult ? '' : 'none';
    });

    const statusEl = document.getElementById('playerStatusLine');
    if (statusEl) {
      const statusHtml = isTie
        ? '<div class="badge badge-amber" style="justify-content:center; align-self:center;">⚖️ Голоса почти поровну — решает Ведущий!</div>'
        : (isResult
          ? `<div class="badge ${snap.roundResult?.isCorrect ? 'badge-green' : 'badge-red'}" style="justify-content:center; align-self:center;">${snap.roundResult?.isCorrect ? '✅ КОМАНДА УГАДАЛА (+1 БАЛЛ)' : '❌ ПРОМАХ'}</div>`
          : (myVote.status ? `<div class="mono" style="text-align:center; font-size:12px; color:var(--cyan);">${escapeHtml(ballotText(myVote))}</div>` : ''));
      if (statusEl.dataset.html !== statusHtml) {
        statusEl.dataset.html = statusHtml;
        statusEl.innerHTML = statusHtml;
      }
    }
    return;
  }

  if (snap.phase === 'ending') {
    activeVoteContext = null;
    syncCountdown(null);
    const ending = ENDINGS[snap.endingId] || ENDINGS.ending_2;
    const screenKey = `ending:${snap.sessionId}:${snap.endingId}:${snap.score}:${myPlayer.correctVotes}`;
    if (currentScreenKey !== screenKey) {
      currentScreenKey = screenKey;
      playView.innerHTML = `
        <div class="player-card" style="text-align:center; border-color:${ending.badgeColor};">
          <div class="badge" style="align-self:center; border-color:${ending.badgeColor}; color:${ending.badgeColor};">
            ${ending.code} · СЧЁТ ${snap.score} / ${snap.maxScore}
          </div>
          <div class="player-media-box">
            <img src="${ending.image}" alt="">
          </div>
          <h2 style="font-size:18px; color:${ending.badgeColor};">${ending.tier}</h2>
          <p style="font-size:14px; color:var(--muted);">
            Смотрите финальное видео на экране ведущего! Ваши личные верные голоса: <strong>${myPlayer.correctVotes}</strong>.
          </p>
        </div>
      `;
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
      playerIdentity.textContent = 'Не зарегистрирован';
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
    showRegisterError('Не удалось подключиться. Повторите вход.');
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
    connBadge.className = 'badge badge-amber';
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
