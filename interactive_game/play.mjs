import { LiveGameTransport } from './shared/transport.mjs?v=ny36';
import { ENDINGS } from './shared/game_data.mjs?v=ny36';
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
  const bgLayer = playView.querySelector('.player-bg-layer') || playView.querySelector('.player-media-box');
  const img = bgLayer?.querySelector('img');
  if (bgLayer && img && img.getAttribute('src')) {
    depthView.mount(bgLayer, img.getAttribute('src'));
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
        const myChoice = myLocalChoiceByRound[roundKey] || null;
        const locked = Boolean(eg.resolvedOptionId || eg.tieBreak);

        const optionsHtml = eg.options.map((opt) => {
          const isSelected = myChoice === opt.id;
          const isWinner = eg.resolvedOptionId === opt.id;
          const cls = `${isSelected ? 'selected' : ''} ${isWinner ? 'result-correct' : ''}`;
          return `
            <button
              class="option-btn ${cls}"
              data-opt="${opt.id}"
              ${locked ? 'disabled' : ''}
            >
              <div class="option-left">
                <span class="option-key">${escapeHtml(opt.id)}</span>
                <span>${escapeHtml(opt.label)}</span>
              </div>
            </button>
          `;
        }).join('');

        const bannerText = eg.tieBreak
          ? '⚖️ Голоса разделились почти поровну — решающее слово за Ведущим!'
          : (eg.resolvedOptionId
            ? `✓ Выбран вариант ${eg.resolvedOptionId}`
            : (myChoice ? `Ваш голос засчитан: вариант ${myChoice}` : (snap.lordSpeech || 'Голосуйте на своём пульте!')));

        playView.innerHTML = `
          <section class="player-stage-frame" data-show="${escapeHtml(showFormat)}">
            <div class="player-bg-layer"><img src="${escapeHtml(bgSrc)}" alt=""></div>
            <div class="stage-vignette"></div>
            <div class="stage-layer">
              <div class="stage-header">
                <span class="badge badge-cyan">ХРОНИКИ · ИНТЕРАКТИВ</span>
                ${countdownHtml}
              </div>
              <div class="stage-center">
                ${selectedBanner}
                ${questionHtml}
                ${contextHtml}
              </div>
              <div class="stage-bottom">
                <div class="lord-banner ${eg.tieBreak ? 'tie-alert' : ''}">
                  <strong>ИИ-ЛОРД:</strong> ${escapeHtml(bannerText)}
                </div>
                <div class="options-grid">${optionsHtml}</div>
              </div>
            </div>
          </section>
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

      // Keep the live input mounted while other players submit their versions.
      if (eg.kind==='input' && ['chgk','pole_chudes'].includes(showFormat)) {
        const key=JSON.stringify([snap.sessionId,eg.key,myPlayer.id]);
        if (playView.querySelector('#expertForm')?.dataset.key===key) return;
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
        const field=form.querySelector('input'), send=form.querySelector('button'), status=form.querySelector('output');
        form.onsubmit=async event=>{
          event.preventDefault();
          const text=field.value.trim();
          if(!text||send.disabled)return;
          send.disabled=true;
          status.textContent='Отправляем…';
          try{
            const result=await transport.vote({role:'player',playerId:myPlayer.id,optionId:{key:eg.key,text}});
            status.textContent=result.ok?'Ведущий получил вашу версию «'+text+'»':result.error;
            if(result.ok)send.textContent='Изменить';
          }catch{status.textContent='Нет связи. Попробуйте ещё раз.'}
          finally{send.disabled=false;}
        };
        return;
      }

      // Embedded letter game
      playView.innerHTML = `
        <section class="player-stage-frame" data-show="${escapeHtml(showFormat)}">
          <div class="player-bg-layer"><img src="${escapeHtml(bgSrc)}" alt=""></div>
          <div class="stage-vignette"></div>
          <div class="stage-layer">
            <div class="stage-header">
              <span class="badge badge-cyan">ХРОНИКИ · ИНТЕРАКТИВ</span>
              ${countdownHtml}
            </div>
            <div class="stage-center">
              ${selectedBanner}
              ${questionHtml}
              ${contextHtml}
            </div>
            <div class="stage-bottom">
              <div class="lord-banner">
                <strong>ИИ-ЛОРД:</strong> ${escapeHtml(isSelectedMe ? 'Ваш выход! Назовите букву или ответ ведущему.' : (snap.lordSpeech || 'Идёт раунд на экране ведущего.'))}
              </div>
            </div>
          </div>
        </section>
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
          Смотрите и слушайте на экране ведущего. Когда начнётся раунд, здесь появятся варианты или поле для ответа.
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

    // Pole Chudes: same stage look as Host (without letter keyboard)
    if (round.type === 'pole_chudes') {
      const ps = snap.poleState;
      const cells = [...ps.word].map((ch) => {
        const open = ps.revealedLetters.includes(ch) || snap.phase === 'round_result';
        return `<div class="pole-cell ${open ? 'revealed' : ''}">${open ? ch : ''}</div>`;
      }).join('');
      const res = snap.roundResult;
      playView.innerHTML = `
        <section class="player-stage-frame" data-show="pole_chudes">
          <div class="player-bg-layer"><img src="${round.image}" alt=""></div>
          <div class="stage-vignette"></div>
          <div class="stage-layer">
            <div class="stage-header">
              <span class="badge badge-cyan">${escapeHtml(round.rubricTitle)}</span>
              ${countdownHtml}
            </div>
            <div class="stage-center">
              ${selectedBanner}
              <div class="question-box" style="max-width:760px;">${escapeHtml(round.question)}</div>
              <div class="pole-board">${cells}</div>
              <div class="mono" style="font-size:13px; color:var(--amber);">
                Ошибок: ${ps.wrongLetters.length} / ${ps.maxMistakes}
                ${ps.wrongLetters.length ? ' · Промахи: ' + escapeHtml(ps.wrongLetters.join(', ')) : ''}
              </div>
            </div>
            <div class="stage-bottom">
              <div class="lord-banner" ${snap.phase === 'round_result' ? `style="border-color:${res?.isCorrect ? 'var(--green)' : 'var(--red)'};"` : ''}>
                <strong>${snap.phase === 'round_result' ? (res?.isCorrect ? '✅ ВЕРНО:' : '❌ ПРОМАХ:') : 'ИИ-ЛОРД:'}</strong> ${escapeHtml(snap.lordSpeech)}
              </div>
            </div>
          </div>
        </section>
      `;
      return;
    }

    // Vote rounds: same stage view as Host, WITHOUT vote counts or percentage bars
    const roundKey = `${snap.sessionId}:${round.id}`;
    const myChoice = myLocalChoiceByRound[roundKey] || null;
    const locked = snap.phase !== 'round_active';
    const isTie = snap.phase === 'round_tiebreak';
    const isResult = snap.phase === 'round_result';

    const optionsHtml = round.options.map((opt) => {
      const isSelected = myChoice === opt.id;
      let resClass = '';
      if (isResult && snap.roundResult) {
        if (opt.id === snap.roundResult.correctOptionId) {
          resClass = 'result-correct';
        } else if (opt.id === snap.roundResult.chosenOptionId) {
          resClass = 'result-wrong';
        }
      } else if (isSelected) {
        resClass = 'selected';
      }
      return `
        <button
          class="option-btn ${resClass}"
          data-opt="${opt.id}"
          ${locked ? 'disabled' : ''}
        >
          <div class="option-left">
            <span class="option-key">${opt.id}</span>
            <span>${escapeHtml(opt.label)}</span>
          </div>
          ${isSelected && !isResult ? '<span class="mono" style="font-size:11px; color:var(--cyan);">★ ВАШ ВЫБОР</span>' : ''}
        </button>
      `;
    }).join('');

    const statusLine = isTie
      ? '<div class="badge badge-amber" style="justify-content:center; align-self:center;">⚖️ Голоса почти поровну — решает Ведущий!</div>'
      : (isResult
        ? `<div class="badge ${snap.roundResult?.isCorrect ? 'badge-green' : 'badge-red'}" style="justify-content:center; align-self:center;">${snap.roundResult?.isCorrect ? '✅ КОМАНДА УГАДАЛА (+1 БАЛЛ)' : '❌ ПРОМАХ'}</div>`
        : (myChoice ? `<div class="mono" style="text-align:center; font-size:12px; color:var(--cyan);">Ваш голос засчитан: вариант ${myChoice}</div>` : ''));

    playView.innerHTML = `
      <section class="player-stage-frame" data-show="${escapeHtml(round.format)}">
        <div class="player-bg-layer"><img src="${round.image}" alt=""></div>
        <div class="stage-vignette"></div>
        <div class="stage-layer">
          <div class="stage-header">
            <span class="badge badge-cyan">${escapeHtml(round.rubricTitle)}</span>
            ${countdownHtml}
          </div>
          <div class="stage-center">
            ${selectedBanner}
            <div class="question-box" style="max-width:760px;">${escapeHtml(round.question)}</div>
          </div>
          <div class="stage-bottom">
            <div class="lord-banner ${isTie ? 'tie-alert' : ''}">
              <strong>${isTie ? '⚖️ РЕШАЮЩЕЕ СЛОВО ВЕДУЩЕГО:' : 'ИИ-ЛОРД:'}</strong> ${escapeHtml(snap.lordSpeech)}
            </div>
            <div class="options-grid">${optionsHtml}</div>
            ${statusLine}
          </div>
        </div>
      </section>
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

let signingIn = false;
function finishLogin(res) {
  if (!res.ok) {
    // A second tab shares localStorage with the first. Never erase its saved login.
    if (myPlayer) {
      myPlayer = null;
      transport.setPresencePlayerId('');
      playerIdentity.textContent = 'Не зарегистрирован';
      registerView.classList.remove('hidden');
      playView.classList.add('hidden');
    }
    showRegisterError(res.error || 'Ошибка регистрации.');
    return;
  }
  showRegisterError('');
  setRegisteredPlayer(res.player, res.token);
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
    showRegisterError('Не удалось подключиться. Повторите вход.');
  } finally {
    signingIn = false;
  }
}

registerForm.addEventListener('submit', ev => {
  ev.preventDefault();
  signIn(slackNameInput.value.trim());
});

async function boot() {
  const mode = await transport.init();
  document.getElementById('startGameBtn').disabled = false;
  connBadge.textContent = mode !== 'local' ? 'LIVE' : 'DEMO';
  connBadge.className = mode !== 'local' ? 'badge badge-green' : 'badge badge-amber';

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
