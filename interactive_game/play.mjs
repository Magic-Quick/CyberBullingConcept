import { LiveGameTransport } from './shared/transport.mjs';
import { ENDINGS } from './shared/game_data.mjs';
import { PlayerDepthParallax } from './shared/depth_parallax_view.mjs';

const TOKEN_KEY = 'plbx_live_player_token_v1';
const PLAYER_KEY = 'plbx_live_player_info_v1';

const transport = new LiveGameTransport();
const depthView = new PlayerDepthParallax();
let myPlayer = null;
let myToken = localStorage.getItem(TOKEN_KEY) || '';
let myLocalChoiceByRound = {};
let countdownTimer = null;
let lastSnap = null;

const connBadge = document.getElementById('connBadge');
const playerIdentity = document.getElementById('playerIdentity');
const registerView = document.getElementById('registerView');
const playView = document.getElementById('playView');
const registerForm = document.getElementById('registerForm');
const slackNameInput = document.getElementById('slackNameInput');
const registerError = document.getElementById('registerError');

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

function setRegisteredPlayer(player, token) {
  myPlayer = player;
  if (token) {
    myToken = token;
    localStorage.setItem(TOKEN_KEY, token);
  }
  localStorage.setItem(PLAYER_KEY, JSON.stringify(player));
  transport.setPresencePlayerId(player.id);
  playerIdentity.textContent = `#${String(player.number).padStart(2, '0')} · ${player.name}`;
  registerView.classList.add('hidden');
  playView.classList.remove('hidden');
}

function clearRegisteredPlayer() {
  myPlayer = null;
  myToken = '';
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(PLAYER_KEY);
  transport.setPresencePlayerId('');
  playerIdentity.textContent = 'Не зарегистрирован';
  registerView.classList.remove('hidden');
  playView.classList.add('hidden');
}

function renderPlayerScreen(snap) {
  renderPlayerScreenBody(snap);
  const mediaBox = playView.querySelector('.player-media-box');
  const img = mediaBox?.querySelector('img');
  if (mediaBox && img && img.getAttribute('src')) {
    depthView.mount(mediaBox, img.getAttribute('src'));
  }
}

function renderPlayerScreenBody(snap) {
  lastSnap = snap;
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }

  // If server was wiped and our player no longer exists in roster -> show registration again
  if (myPlayer && !(snap.players || []).some((p) => p.id === myPlayer.id)) {
    clearRegisteredPlayer();
    showRegisterError('Сессия была сброшена ведущим. Введите имя из Slack заново.');
    return;
  }

  if (!myPlayer) return;

  // Keep player info fresh
  const serverMe = (snap.players || []).find((p) => p.id === myPlayer.id);
  if (serverMe) myPlayer = serverMe;

  if (snap.phase === 'lobby') {
    const onlineCount = snap.onlineCount ?? (snap.players || []).length;
    playView.innerHTML = `
      <div class="player-card" style="text-align:center;">
        <div class="badge badge-green" style="align-self:center;">✓ ВЫ В ИГРЕ · НОМЕР #${String(myPlayer.number).padStart(2, '0')}</div>
        <h2 style="font-size:20px;">${escapeHtml(myPlayer.name)}</h2>
        <div class="player-media-box">
          <img src="../web_assets/images/ship_cistam.png" alt="Ковчег">
        </div>
        <p style="font-size:14px; color:var(--muted);">
          Ждём команду ведущего. Сейчас онлайн: <strong style="color:var(--cyan);">${onlineCount}</strong> (всего в списке: ${snap.players.length}).
        </p>
      </div>
    `;
    return;
  }

  if (snap.phase === 'prologue') {
    const eg = snap.embeddedGame;
    if (eg) {
      const isCountdown = snap.countdown && snap.countdown.active && snap.countdown.endsAt;
      const countdownHtml = isCountdown ? `
        <div class="countdown-banner" style="justify-content:center; font-size:18px;">
          ⏱️ ИИ-ЛОРД СЧИТАЕТ: <span id="playerCountdownNum">10</span>
        </div>
      ` : '';
      const isSelectedMe = snap.selectedPlayer && snap.selectedPlayer.id === myPlayer.id;
      const selectedBanner = isSelectedMe ? `
        <div class="spotlight-pill" style="justify-content:center; font-size:14px; text-align:center;">
          ⚡ ИИ-ЛОРД ВЫБРАЛ ВАС! Назовите ответ голосом ведущему.
        </div>
      ` : (snap.selectedPlayer ? `
        <div class="badge badge-amber" style="justify-content:center;">
          🎲 Выбран участник: #${String(snap.selectedPlayer.number).padStart(2, '0')} ${escapeHtml(snap.selectedPlayer.name)}
        </div>
      ` : '');

      if (eg.kind === 'choices' && Array.isArray(eg.options) && eg.options.length > 0) {
        const roundKey = `${snap.sessionId}:emb:${eg.key}`;
        const myChoice = myLocalChoiceByRound[roundKey] || null;
        const locked = Boolean(eg.resolvedOptionId || eg.tieBreak);

        const optionsHtml = eg.options.map((opt) => {
          const isSelected = myChoice === opt.id;
          const isWinner = eg.resolvedOptionId === opt.id;
          const cls = `${isSelected ? 'selected' : ''} ${isWinner ? 'result-correct' : ''}`;
          return `
            <button
              class="player-opt-btn ${cls}"
              data-opt="${opt.id}"
              ${locked ? 'disabled' : ''}
            >
              <span class="option-key">${escapeHtml(opt.id)}</span>
              <span>${escapeHtml(opt.label)}</span>
            </button>
          `;
        }).join('');

        const statusLine = eg.tieBreak
          ? '<div class="badge badge-amber" style="justify-content:center;">⚖️ Голоса почти поровну — решает Ведущий!</div>'
          : (eg.resolvedOptionId
            ? `<div class="badge badge-green" style="justify-content:center;">✓ Выбран вариант ${escapeHtml(eg.resolvedOptionId)}</div>`
            : (myChoice ? `<div class="mono" style="text-align:center; font-size:12px; color:var(--cyan);">Ваш голос засчитан: вариант ${escapeHtml(myChoice)}</div>` : ''));

        playView.innerHTML = `
          <div class="player-card" data-show="millionaire">
            <div class="player-media-box">
              <img src="${eg.image}" alt="">
            </div>
            ${countdownHtml}
            <div class="player-options">${optionsHtml}</div>
            ${statusLine}
          </div>
        `;

        playView.querySelectorAll('[data-opt]').forEach((btn) => {
          btn.addEventListener('click', async () => {
            const optionId = btn.dataset.opt;
            myLocalChoiceByRound[roundKey] = optionId;
            const res = await transport.vote({ role: 'player', playerId: myPlayer.id, optionId });
            if (res.ok) renderPlayerScreen(lastSnap);
          });
        });

        if (isCountdown) {
          const numEl = document.getElementById('playerCountdownNum');
          const tick = () => {
            const left = Math.max(0, Math.ceil((snap.countdown.endsAt - Date.now()) / 1000));
            if (numEl) numEl.textContent = String(left);
          };
          tick();
          countdownTimer = setInterval(tick, 200);
        }
        return;
      }

      // Embedded input game (Pole Chudes / CHGK inside game.html)
      playView.innerHTML = `
        <div class="player-card" data-show="pole_chudes">
          <div class="player-media-box">
            <img src="${eg.image}" alt="">
          </div>
          ${selectedBanner}
          <p style="font-size:14px; color:var(--muted); text-align:center;">
            ${isSelectedMe ? 'Ваш выход! Назовите букву или ответ ведущему.' : 'Идёт раунд на экране ведущего. ИИ-Лорд может выбрать участника по справедливости.'}
          </p>
        </div>
      `;
      return;
    }

    playView.innerHTML = `
      <div class="player-card" style="text-align:center;">
        <div class="badge badge-cyan" style="align-self:center;">ПРОЛОГ ВСЕЛЕННОЙ</div>
        <div class="player-media-box">
          <img src="../web_assets/images/ship_cistam.png" alt="Ковчег">
        </div>
        <p style="font-size:14px; color:var(--muted);">
          Смотрите и слушайте на экране ведущего. Как только появится вопрос с вариантами — они сразу откроются здесь.
        </p>
      </div>
    `;
    return;
  }

  if (snap.phase === 'round_active' || snap.phase === 'round_tiebreak' || snap.phase === 'round_result') {
    const round = snap.currentRound;
    if (!round) return;

    const isSelectedMe = snap.selectedPlayer && snap.selectedPlayer.id === myPlayer.id;
    const isCountdown = snap.countdown && snap.countdown.active && snap.countdown.endsAt;

    const countdownHtml = isCountdown ? `
      <div class="countdown-banner" style="justify-content:center; font-size:18px;">
        ⏱️ ИИ-ЛОРД СЧИТАЕТ: <span id="playerCountdownNum">10</span>
      </div>
    ` : '';

    const selectedBanner = isSelectedMe ? `
      <div class="spotlight-pill" style="justify-content:center; font-size:14px; text-align:center;">
        ⚡ ИИ-ЛОРД ВЫБРАЛ ВАС! Назовите ответ голосом ведущему.
      </div>
    ` : (snap.selectedPlayer ? `
      <div class="badge badge-amber" style="justify-content:center;">
        🎲 Выбран участник: #${String(snap.selectedPlayer.number).padStart(2, '0')} ${escapeHtml(snap.selectedPlayer.name)}
      </div>
    ` : '');

    // Pole Chudes: image + board status (no button spam needed)
    if (round.type === 'pole_chudes') {
      const ps = snap.poleState;
      const cells = [...ps.word].map((ch) => {
        const open = ps.revealedLetters.includes(ch) || snap.phase === 'round_result';
        return `<div class="pole-cell ${open ? 'revealed' : ''}" style="width:36px; height:44px; font-size:20px;">${open ? ch : ''}</div>`;
      }).join('');
      playView.innerHTML = `
        <div class="player-card" data-show="pole_chudes">
          <div class="badge badge-cyan" style="align-self:flex-start;">${escapeHtml(round.rubricTitle)}</div>
          <div class="player-media-box">
            <img src="${round.image}" alt="">
          </div>
          ${selectedBanner}
          <div class="pole-board" style="padding:10px; gap:5px;">${cells}</div>
          <p style="font-size:13px; color:var(--muted); text-align:center;">
            ${snap.phase === 'round_result'
              ? escapeHtml(snap.roundResult?.message || '')
              : 'В «Поле чудес» буквы открывает Ведущий (по выбору ИИ-Лорда).'}
          </p>
        </div>
      `;
      return;
    }

    // Vote rounds: ONLY image + answer buttons (as requested!)
    const roundKey = `${snap.sessionId}:${round.id}`;
    const myChoice = myLocalChoiceByRound[roundKey] || null;
    const locked = snap.phase !== 'round_active';

    const optionsHtml = round.options.map((opt) => {
      const isSelected = myChoice === opt.id;
      let resClass = '';
      if (snap.phase === 'round_result' && snap.roundResult) {
        if (opt.id === snap.roundResult.correctOptionId) {
          resClass = 'result-correct';
        } else if (opt.id === snap.roundResult.chosenOptionId) {
          resClass = 'result-wrong';
        }
      }
      return `
        <button
          class="player-opt-btn ${isSelected ? 'selected' : ''} ${resClass}"
          data-opt="${opt.id}"
          ${locked ? 'disabled' : ''}
        >
          <span class="option-key">${opt.id}</span>
          <span>${escapeHtml(opt.label)}</span>
        </button>
      `;
    }).join('');

    const statusLine = snap.phase === 'round_tiebreak'
      ? '<div class="badge badge-amber" style="justify-content:center;">⚖️ Голоса почти поровну — решает Ведущий!</div>'
      : (snap.phase === 'round_result'
        ? `<div class="badge ${snap.roundResult?.isCorrect ? 'badge-green' : 'badge-red'}" style="justify-content:center;">${snap.roundResult?.isCorrect ? '✅ КОМАНДА УГАДАЛА (+1 БАЛЛ)' : '❌ ПРОМАХ'}</div>`
        : (myChoice ? `<div class="mono" style="text-align:center; font-size:12px; color:var(--cyan);">Ваш голос засчитан: вариант ${myChoice}</div>` : ''));

    playView.innerHTML = `
      <div class="player-card" data-show="${escapeHtml(round.format)}">
        <div class="player-media-box">
          <img src="${round.image}" alt="">
        </div>
        ${countdownHtml}
        ${selectedBanner}
        <div class="player-options">${optionsHtml}</div>
        ${statusLine}
      </div>
    `;

    playView.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const optionId = btn.dataset.opt;
        myLocalChoiceByRound[roundKey] = optionId;
        const res = await transport.vote({ role: 'player', playerId: myPlayer.id, optionId });
        if (res.ok) renderPlayerScreen(lastSnap);
      });
    });

    if (isCountdown) {
      const numEl = document.getElementById('playerCountdownNum');
      const tick = () => {
        const left = Math.max(0, Math.ceil((snap.countdown.endsAt - Date.now()) / 1000));
        if (numEl) numEl.textContent = String(left);
      };
      tick();
      countdownTimer = setInterval(tick, 200);
    }
    return;
  }

  if (snap.phase === 'ending') {
    const ending = ENDINGS[snap.endingId] || ENDINGS.ending_2;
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

registerForm.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  showRegisterError('');
  const name = slackNameInput.value.trim();
  const res = await transport.register(name, myToken);
  if (!res.ok) {
    showRegisterError(res.error || 'Ошибка регистрации.');
    return;
  }
  setRegisteredPlayer(res.player, res.token);
  if (lastSnap) renderPlayerScreen(lastSnap);
});

async function boot() {
  const mode = await transport.init();
  connBadge.textContent = mode === 'live' ? 'LIVE' : 'DEMO';
  connBadge.className = mode === 'live' ? 'badge badge-green' : 'badge badge-amber';

  // Try silent reconnect if token exists
  const savedInfoRaw = localStorage.getItem(PLAYER_KEY);
  if (myToken && savedInfoRaw) {
    try {
      const saved = JSON.parse(savedInfoRaw);
      const res = await transport.register(saved.name, myToken);
      if (res.ok) {
        setRegisteredPlayer(res.player, res.token);
      } else {
        clearRegisteredPlayer();
      }
    } catch {
      clearRegisteredPlayer();
    }
  }

  transport.subscribe((snap) => {
    renderPlayerScreen(snap);
  });
}

boot();
