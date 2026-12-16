import { LiveGameTransport } from './shared/transport.mjs';
import { ENDINGS } from './shared/game_data.mjs';

const transport = new LiveGameTransport();
let manifest = null;
let currentSnapshot = null;
let isMuted = false;

// Audio channels
const musicAudio = new Audio();
musicAudio.loop = true;
musicAudio.volume = 0.28;

const voiceAudio = new Audio();
voiceAudio.volume = 0.95;

const sfxAudio = new Audio();
sfxAudio.volume = 0.85;

// Prologue playback controller
const prologueCtrl = {
  active: false,
  paused: false,
  mode: 'idle', // 'opening' | 'prologue'
  openingTimer: null,
  openingElapsed: 0,
  openingTick: null,
  segmentIndex: 0,
  arkMusicStarted: false,
};

let countdownInterval = null;
let lastPhaseKey = '';
let lastCountdownActive = false;

// DOM refs
const modeBadgeText = document.getElementById('modeBadgeText');
const playersBadge = document.getElementById('playersBadge');
const scoreBadge = document.getElementById('scoreBadge');
const phaseBadge = document.getElementById('phaseBadge');
const voteProgressBadge = document.getElementById('voteProgressBadge');
const countdownBanner = document.getElementById('countdownBanner');
const countdownNum = document.getElementById('countdownNum');
const stageFrame = document.getElementById('stageFrame');
const stageBg = document.getElementById('stageBg');
const stageLayer = document.getElementById('stageLayer');
const chroniclesEmbed = document.getElementById('chroniclesEmbed');
const stageCenter = document.getElementById('stageCenter');
const CHRONICLES_EMBED_URL = '../game.html?v=chronicles_20261122_vika_original_lips';
let chroniclesMounted = false;
let chroniclesAutoStartTimer = null;
let chroniclesWatchTimer = null;
let lastEmbeddedSig = '';
let lastClickedEmbeddedKey = '';

function parseChoiceButtonText(raw, idx) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  const m = clean.match(/^([A-Za-zА-Яа-я0-9])\s*[:.)\-]\s*(.+)$/);
  if (m) return { id: m[1].toUpperCase(), label: m[2].trim() };
  const fallbackId = String.fromCharCode(65 + idx);
  return { id: fallbackId, label: clean };
}

function getChoiceButtonsFromIframe(doc) {
  if (!doc) return [];
  return Array.from(doc.querySelectorAll('.chronicles-choices button')).filter((b) => {
    if (b.hidden) return false;
    const style = doc.defaultView?.getComputedStyle(b);
    return style && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  });
}

function updateIframeVoteBadges(snap) {
  const iframe = chroniclesEmbed?.querySelector('iframe');
  if (!iframe || !snap || !snap.embeddedGame || snap.embeddedGame.kind !== 'choices') return;
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    const btns = getChoiceButtonsFromIframe(doc);
    const counts = snap.voteSummary?.counts || {};
    const tieLeaders = new Set((snap.embeddedGame.tieBreak?.leaders || []).map((l) => l.id));

    btns.forEach((btn, idx) => {
      // Strip existing badge text before parsing
      const existing = btn.querySelector('.plbx-live-vote-badge');
      if (existing) existing.remove();
      const parsed = parseChoiceButtonText(btn.textContent, idx);
      const count = counts[parsed.id] || 0;

      const badge = doc.createElement('span');
      badge.className = 'plbx-live-vote-badge';
      badge.textContent = `👥 ${count}`;
      badge.style.cssText = [
        'margin-left:auto',
        'padding:2px 9px',
        'background:rgba(4,10,20,0.9)',
        'border:1px solid ' + (tieLeaders.has(parsed.id) ? '#f59e0b' : '#00f5d4'),
        'color:' + (tieLeaders.has(parsed.id) ? '#fde68a' : '#00f5d4'),
        'font-family:monospace',
        'font-size:0.85em',
        'font-weight:800',
        'border-radius:3px',
        'pointer-events:none',
        'flex-shrink:0',
      ].join(';');
      if (doc.defaultView?.getComputedStyle(btn).display !== 'flex') {
        btn.style.display = 'inline-flex';
        btn.style.alignItems = 'center';
        btn.style.justifyContent = 'space-between';
        btn.style.gap = '10px';
      }
      btn.appendChild(badge);
    });

    // If a winner has been resolved by majority or host tie-break, click it in game.html once!
    const resolvedId = snap.embeddedGame.resolvedOptionId;
    const resolveKey = `${snap.embeddedGame.key}:${resolvedId}`;
    if (resolvedId && lastClickedEmbeddedKey !== resolveKey) {
      lastClickedEmbeddedKey = resolveKey;
      const targetBtn = btns.find((btn, idx) => {
        const clone = btn.cloneNode(true);
        clone.querySelectorAll('.plbx-live-vote-badge').forEach((el) => el.remove());
        return parseChoiceButtonText(clone.textContent, idx).id === resolvedId;
      });
      if (targetBtn && !targetBtn.disabled) {
        targetBtn.click();
      }
    }
  } catch {}
}

function inspectEmbeddedChroniclesGame(iframe) {
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    const gameEl = doc.querySelector('.chronicles-game');
    const isVisible = Boolean(gameEl && !gameEl.hidden && doc.defaultView?.getComputedStyle(gameEl).display !== 'none');

    if (!isVisible) {
      if (lastEmbeddedSig !== 'inactive') {
        lastEmbeddedSig = 'inactive';
        transport.hostAction('sync_embedded_game', { payload: { active: false } });
      }
      return;
    }

    const question = (doc.querySelector('#chronicles-game-question')?.textContent || '').trim();
    const imgEl = doc.querySelector('.chronicles-game-media img');
    const image = (imgEl && !imgEl.hidden && imgEl.getAttribute('src'))
      ? new URL(imgEl.getAttribute('src'), iframe.contentWindow.location.href).href
      : '../assets/ai_lord_throne_book_reading_narrator-BayNhaMA.webp';

    const choiceBtns = getChoiceButtonsFromIframe(doc);
    const options = choiceBtns.map((btn, idx) => {
      const clone = btn.cloneNode(true);
      clone.querySelectorAll('.plbx-live-vote-badge').forEach((el) => el.remove());
      return parseChoiceButtonText(clone.textContent, idx);
    });

    const kind = options.length >= 2 ? 'choices' : 'input';
    const key = `${kind}:${question}`;
    const sig = JSON.stringify({ key, image, options });
    if (sig !== lastEmbeddedSig) {
      lastEmbeddedSig = sig;
      transport.hostAction('sync_embedded_game', {
        payload: { active: true, key, kind, question, image, options },
      });
    }
  } catch {}
}

function syncIframeMute(muted) {
  const iframe = chroniclesEmbed?.querySelector('iframe');
  if (!iframe) return;
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    // Toggle built-in mute button inside ChroniclesTransport if its state differs
    const muteBtn = Array.from(doc.querySelectorAll('button')).find((b) =>
      /выключить звук|включить звук|mute|громкость/i.test((b.getAttribute('aria-label') || '') + ' ' + (b.title || '') + ' ' + (b.textContent || ''))
    );
    if (muteBtn) {
      const pressed = muteBtn.getAttribute('aria-pressed') === 'true' || /включить звук/i.test(muteBtn.getAttribute('aria-label') || muteBtn.title || '');
      if (pressed !== muted) muteBtn.click();
    }
    doc.querySelectorAll('audio, video').forEach((el) => {
      el.muted = muted;
    });
  } catch {}
}

function mountChroniclesPlayer() {
  if (chroniclesMounted) return;
  chroniclesMounted = true;
  stopMusic();
  voiceAudio.pause();
  // Clear and hide stage overlay so Lobby controls can never overlap the embedded player
  stageCenter.innerHTML = '';
  stageBottom.innerHTML = '';
  if (stageLayer) stageLayer.classList.add('hidden');
  chroniclesEmbed.classList.remove('hidden');
  chroniclesEmbed.innerHTML = '';

  const iframe = document.createElement('iframe');
  iframe.title = 'Хроники Продакшен-Ковчега — Оригинальный пролог';
  iframe.allow = 'fullscreen; autoplay; clipboard-write; display-capture';
  iframe.allowFullscreen = true;
  iframe.scrolling = 'no';
  iframe.src = `${CHRONICLES_EMBED_URL}&t=${Date.now()}`;

  // Try to auto-click the built-in "Начать просмотр" button once loaded (same-origin)
  iframe.addEventListener('load', () => {
    if (chroniclesAutoStartTimer) clearInterval(chroniclesAutoStartTimer);
    let tries = 0;
    chroniclesAutoStartTimer = setInterval(() => {
      tries += 1;
      if (!chroniclesMounted || tries > 40) {
        clearInterval(chroniclesAutoStartTimer);
        chroniclesAutoStartTimer = null;
        return;
      }
      try {
        const doc = iframe.contentDocument;
        if (!doc) return;
        if (isMuted) syncIframeMute(true);
        const buttons = Array.from(doc.querySelectorAll('button'));
        const startBtn = buttons.find((b) => !b.disabled && /начать|смотреть|запустить/i.test(b.textContent || ''));
        if (startBtn) {
          startBtn.click();
          if (isMuted) setTimeout(() => syncIframeMute(true), 200);
          clearInterval(chroniclesAutoStartTimer);
          chroniclesAutoStartTimer = null;
        }
      } catch {
        clearInterval(chroniclesAutoStartTimer);
        chroniclesAutoStartTimer = null;
      }
    }, 250);

    // Live bridge: detect interactive questions inside game.html and sync to all Player remotes
    if (chroniclesWatchTimer) clearInterval(chroniclesWatchTimer);
    lastEmbeddedSig = '';
    lastClickedEmbeddedKey = '';
    chroniclesWatchTimer = setInterval(() => {
      if (!chroniclesMounted) {
        clearInterval(chroniclesWatchTimer);
        chroniclesWatchTimer = null;
        return;
      }
      inspectEmbeddedChroniclesGame(iframe);
      if (currentSnapshot) updateIframeVoteBadges(currentSnapshot);
    }, 300);
  });

  chroniclesEmbed.appendChild(iframe);
}

function unmountChroniclesPlayer() {
  if (chroniclesAutoStartTimer) {
    clearInterval(chroniclesAutoStartTimer);
    chroniclesAutoStartTimer = null;
  }
  if (chroniclesWatchTimer) {
    clearInterval(chroniclesWatchTimer);
    chroniclesWatchTimer = null;
  }
  lastEmbeddedSig = '';
  lastClickedEmbeddedKey = '';
  if (!chroniclesMounted) return;
  chroniclesMounted = false;
  chroniclesEmbed.innerHTML = '';
  chroniclesEmbed.classList.add('hidden');
  if (stageLayer) stageLayer.classList.remove('hidden');
}
const stageBottom = document.getElementById('stageBottom');
const dockPrimary = document.getElementById('dockPrimary');
const dockSecondary = document.getElementById('dockSecondary');
const playerListEl = document.getElementById('playerList');
const sidebarPlayerCount = document.getElementById('sidebarPlayerCount');
const hostWorkspace = document.getElementById('hostWorkspace');

function setMute(muted) {
  isMuted = muted;
  musicAudio.muted = muted;
  voiceAudio.muted = muted;
  sfxAudio.muted = muted;
  syncIframeMute(muted);
  document.getElementById('muteBtn').textContent = muted ? '🔇 Звук: ВЫКЛ' : '🔊 Звук: ВКЛ';
}

function playMusic(src, volume = 0.28, loop = true) {
  if (!src) return;
  if (musicAudio.dataset.src === src && !musicAudio.paused) return;
  musicAudio.dataset.src = src;
  musicAudio.src = src;
  musicAudio.loop = loop;
  musicAudio.volume = volume;
  musicAudio.muted = isMuted;
  musicAudio.play().catch(() => {});
}

function stopMusic() {
  musicAudio.pause();
  musicAudio.currentTime = 0;
  musicAudio.dataset.src = '';
}

function playSfx(src, volume = 0.85) {
  if (!src) return;
  sfxAudio.pause();
  sfxAudio.currentTime = 0;
  sfxAudio.src = src;
  sfxAudio.volume = volume;
  sfxAudio.muted = isMuted;
  sfxAudio.play().catch(() => {});
}

function setStageImage(src) {
  if (!src) {
    stageBg.classList.remove('visible');
    stageBg.removeAttribute('src');
    return;
  }
  if (stageBg.getAttribute('src') !== src) {
    stageBg.classList.remove('visible');
    stageBg.src = src;
    requestAnimationFrame(() => stageBg.classList.add('visible'));
  } else {
    stageBg.classList.add('visible');
  }
}

function stopProloguePlayback() {
  prologueCtrl.active = false;
  prologueCtrl.paused = false;
  prologueCtrl.mode = 'idle';
  prologueCtrl.arkMusicStarted = false;
  if (prologueCtrl.openingTick) {
    clearInterval(prologueCtrl.openingTick);
    prologueCtrl.openingTick = null;
  }
  voiceAudio.onended = null;
  voiceAudio.pause();
  voiceAudio.currentTime = 0;
  stopMusic();
}

function startOpeningSequence() {
  if (!manifest) return;
  stopProloguePlayback();
  prologueCtrl.active = true;
  prologueCtrl.mode = 'opening';
  prologueCtrl.openingElapsed = 0;

  setStageImage(null);
  playMusic(manifest.opening.music, 0.55, false);

  const renderOpeningTick = () => {
    if (!prologueCtrl.active || prologueCtrl.mode !== 'opening') return;
    if (prologueCtrl.paused) return;
    prologueCtrl.openingElapsed += 0.1;
    const t = prologueCtrl.openingElapsed;
    const op = manifest.opening;
    const timing = op.timing || {};
    const discStart = timing.disclaimerStart ?? 0.4;
    const discTypeEnd = timing.disclaimerTypeEnd ?? 5.4;
    const discFadeEnd = timing.disclaimerFadeEnd ?? 7.8;
    const logoFadeOut = timing.logoFadeOutTime ?? 21;
    const titleDrop = timing.titleDropTime ?? 24;
    const titleFadeOut = timing.titleFadeOutTime ?? 33.5;
    const cycleStart = timing.cycleStartTime ?? 35.5;
    const cycleFadeOut = timing.cycleFadeOutTime ?? 40.5;
    const introEnd = op.duration || timing.introEndTime || 45.5;

    if (t < discStart) {
      stageCenter.innerHTML = '';
    } else if (t < discFadeEnd) {
      const fullText = op.disclaimer || '';
      const ratio = Math.min(1, Math.max(0, (t - discStart) / Math.max(0.1, discTypeEnd - discStart)));
      const visibleText = fullText.slice(0, Math.floor(fullText.length * ratio));
      stageCenter.innerHTML = `<div class="opening-disclaimer">${escapeHtml(visibleText)}</div>`;
    } else if (t < logoFadeOut) {
      stageCenter.innerHTML = `
        <img src="${op.skullLogo}" alt="Playbox" class="opening-logo">
        ${op.studioLogo ? `<img src="${op.studioLogo}" alt="Playbox Studios" style="max-width:260px; margin-top:8px; filter:drop-shadow(0 0 18px rgba(0,245,212,0.35));">` : ''}
        <div class="mono" style="color:var(--cyan); letter-spacing:0.3em; font-size:16px;">${escapeHtml(op.studiosText || 'STUDIOS')}</div>
        <div class="mono" style="color:var(--muted); letter-spacing:0.25em; font-size:13px;">${escapeHtml(op.presentsText || 'PRESENTS')}</div>
      `;
    } else if (t < titleDrop) {
      stageCenter.innerHTML = '';
    } else if (t < titleFadeOut) {
      stageCenter.innerHTML = `
        <img src="${op.titleLogo}" alt="Сыгравший в ящик" class="opening-series-title">
        <div class="mono" style="color:var(--cyan); letter-spacing:0.22em; font-size:18px; margin-top:6px;">${escapeHtml(op.seriesSubtitle || '[ ХРОНИКИ ПРОДАКШН-КОВЧЕГА ]')}</div>
      `;
    } else if (t < cycleStart) {
      stageCenter.innerHTML = '';
    } else if (t < cycleFadeOut) {
      stageCenter.innerHTML = `
        <div class="opening-cycle">${escapeHtml(op.cycleText || '[ ЧЕТЫРНАДЦАТЫЙ ЦИКЛ ]')}</div>
      `;
    } else if (t < introEnd) {
      stageCenter.innerHTML = '';
    } else {
      clearInterval(prologueCtrl.openingTick);
      prologueCtrl.openingTick = null;
      startPrologueNarration(0);
      return;
    }

    stageBottom.innerHTML = `
      <div class="subtitle-box" style="font-size:14px; color:var(--cyan);">
        ЗАСТАВКА ВСЕЛЕННОЙ · ${Math.min(Math.floor(t), Math.floor(introEnd))} / ${Math.floor(introEnd)} СЕК
      </div>
    `;
  };

  renderOpeningTick();
  prologueCtrl.openingTick = setInterval(renderOpeningTick, 100);
}

function startPrologueNarration(index = 0) {
  if (!manifest) return;
  if (prologueCtrl.openingTick) {
    clearInterval(prologueCtrl.openingTick);
    prologueCtrl.openingTick = null;
  }
  prologueCtrl.active = true;
  prologueCtrl.paused = false;
  prologueCtrl.mode = 'prologue';
  prologueCtrl.segmentIndex = index;

  const segments = manifest.prologue.segments;
  if (index >= segments.length) {
    stopProloguePlayback();
    stageCenter.innerHTML = `
      <div class="question-box" style="max-width:740px;">
        ПРОЛОГ ЗАВЕРШЁН. ЭКИПАЖ ГОТОВ К ТРЁМ РУБРИКАМ ИИ-ЛОРДА.
      </div>
      <button class="btn btn-primary" id="autoStartR1Btn" type="button">▶ Запустить Рубрику I · Миллионер Ковчега</button>
    `;
    stageBottom.innerHTML = '';
    document.getElementById('autoStartR1Btn')?.addEventListener('click', () => {
      transport.hostAction('start_round', { roundIndex: 0 });
    });
    return;
  }

  const seg = segments[index];
  setStageImage(seg.image);

  if (seg.id === manifest.prologue.arkMusicStartSegment && !prologueCtrl.arkMusicStarted) {
    prologueCtrl.arkMusicStarted = true;
    playMusic(manifest.prologue.arkMusic, 0.24, true);
  }
  if (seg.sfx && seg.sfx.audio) {
    playSfx(seg.sfx.audio, 0.72);
  }

  stageCenter.innerHTML = '';
  stageBottom.innerHTML = `
    <div class="subtitle-box">${escapeHtml(seg.text)}</div>
    <div class="mono" style="text-align:center; font-size:12px; color:var(--muted);">
      ПРОЛОГ · КАДР ${index + 1} / ${segments.length} ${seg.label ? '· ' + escapeHtml(seg.label) : ''}
    </div>
  `;

  voiceAudio.pause();
  voiceAudio.src = seg.audio;
  voiceAudio.muted = isMuted;
  voiceAudio.onended = () => {
    if (prologueCtrl.active && prologueCtrl.mode === 'prologue') {
      startPrologueNarration(index + 1);
    }
  };
  voiceAudio.play().catch(() => {
    // Autoplay blocked fallback: show play prompt button
    stageCenter.innerHTML = `
      <button class="btn btn-primary" id="resumeAudioBtn" type="button">🔊 Включить звук и продолжить пролог</button>
    `;
    document.getElementById('resumeAudioBtn')?.addEventListener('click', () => {
      voiceAudio.play().catch(() => {});
      musicAudio.play().catch(() => {});
      stageCenter.innerHTML = '';
    });
  });
}

function toggleProloguePause() {
  if (!prologueCtrl.active) return;
  prologueCtrl.paused = !prologueCtrl.paused;
  if (prologueCtrl.paused) {
    voiceAudio.pause();
    musicAudio.pause();
  } else {
    if (prologueCtrl.mode === 'prologue') voiceAudio.play().catch(() => {});
    musicAudio.play().catch(() => {});
  }
  renderDock(currentSnapshot);
}

function updateCountdownUI(snap) {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
  if (!snap || !snap.countdown || !snap.countdown.active || !snap.countdown.endsAt) {
    countdownBanner.classList.add('hidden');
    if (lastCountdownActive) {
      lastCountdownActive = false;
    }
    return;
  }
  if (!lastCountdownActive && manifest) {
    lastCountdownActive = true;
    playSfx(manifest.showAssets.countdown, 0.7);
  }
  countdownBanner.classList.remove('hidden');
  const tick = () => {
    const leftMs = snap.countdown.endsAt - Date.now();
    const leftSec = Math.max(0, Math.ceil(leftMs / 1000));
    countdownNum.textContent = String(leftSec);
    if (leftSec <= 0 && countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
      if (manifest) playSfx(manifest.showAssets.timeUp, 0.8);
    }
  };
  tick();
  countdownInterval = setInterval(tick, 180);
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function renderSidebar(snap) {
  const players = snap.players || [];
  const onlineCount = snap.onlineCount ?? players.filter((p) => p.online !== false).length;
  playersBadge.textContent = `Онлайн: ${onlineCount}` + (players.length !== onlineCount ? ` / ${players.length}` : '');
  sidebarPlayerCount.textContent = `${onlineCount} онлайн / ${players.length}`;
  scoreBadge.textContent = `Очки: ${snap.score} / ${snap.maxScore}`;

  if (players.length === 0) {
    playerListEl.innerHTML = `<div style="color:var(--dim); font-size:13px;">Пока никого нет. Отправьте ссылку участникам.</div>`;
    return;
  }
  const votedSet = new Set(snap.votedPlayerIds || []);
  const pickedId = snap.selectedPlayer ? snap.selectedPlayer.id : null;

  playerListEl.innerHTML = players.map((p) => {
    const isVoted = votedSet.has(p.id);
    const isPicked = pickedId === p.id;
    const isOnline = p.online !== false;
    return `
      <div class="player-row ${isVoted ? 'voted' : ''} ${isPicked ? 'picked' : ''}" style="${isOnline ? '' : 'opacity:0.5;'}">
        <div style="display:flex; align-items:center; gap:6px;">
          <span class="live-dot ${isOnline ? '' : 'offline'}" style="width:8px; height:8px;"></span>
          <span class="mono" style="color:var(--cyan);">#${String(p.number).padStart(2, '0')}</span>
          <strong>${escapeHtml(p.name)}</strong>
          ${isPicked ? '<span class="mono" style="color:var(--amber); margin-left:4px;">★</span>' : ''}
          ${isVoted ? '<span class="mono" style="color:var(--green); margin-left:4px;">✓</span>' : ''}
        </div>
        <button class="kick-btn" data-kick="${p.id}" title="Удалить игрока">✕</button>
      </div>
    `;
  }).join('');

  playerListEl.querySelectorAll('[data-kick]').forEach((btn) => {
    btn.addEventListener('click', () => {
      transport.hostAction('kick_player', { playerId: btn.dataset.kick });
    });
  });
}

function renderStage(snap) {
  const phaseKey = `${snap.phase}:${snap.prologueStage}:${snap.roundIndex}:${snap.endingId || ''}`;
  const phaseChanged = phaseKey !== lastPhaseKey;
  lastPhaseKey = phaseKey;

  if (snap.phase !== 'prologue') {
    unmountChroniclesPlayer();
    if (prologueCtrl.active) stopProloguePlayback();
  }

  // Apply approved game show skin (millionaire / pole_chudes / chgk)
  if ((snap.phase === 'round_active' || snap.phase === 'round_tiebreak' || snap.phase === 'round_result') && snap.currentRound?.format) {
    stageFrame.setAttribute('data-show', snap.currentRound.format);
  } else {
    stageFrame.removeAttribute('data-show');
  }

  updateCountdownUI(snap);

  if (snap.phase === 'lobby') {
    const players = snap.players || [];
    const onlineCount = snap.onlineCount ?? players.filter((p) => p.online !== false).length;
    phaseBadge.textContent = 'ЛОББИ · ОЖИДАНИЕ ЭКИПАЖА';
    voteProgressBadge.style.display = 'none';
    setStageImage('../web_assets/images/ship_cistam.png');

    const rosterChips = players.length > 0
      ? players.map((p) => {
          const isOnline = p.online !== false;
          return `
            <div class="lobby-player-chip ${isOnline ? '' : 'offline'}">
              <span class="live-dot ${isOnline ? '' : 'offline'}" style="width:8px; height:8px;"></span>
              <span class="mono" style="color:var(--cyan);">#${String(p.number).padStart(2, '0')}</span>
              <span>${escapeHtml(p.name)}</span>
            </div>
          `;
        }).join('')
      : `<div class="mono" style="color:var(--muted); font-size:13px;">Ожидание подключений… Отправьте ссылку участникам в общий чат Slack.</div>`;

    stageCenter.innerHTML = `
      <img src="../web_assets/images/gui/series_title_logo.png" alt="Сыгравший в ящик" style="max-width:340px; width:56%; filter:drop-shadow(0 0 24px rgba(0,245,212,0.4));">
      <div class="lobby-counter-box">
        <span class="live-dot ${onlineCount > 0 ? '' : 'offline'}"></span>
        <div style="text-align:left;">
          <div class="mono" style="font-size:11px; color:var(--muted); letter-spacing:0.12em;">УЧАСТНИКОВ ОНЛАЙН СЕЙЧАС</div>
          <div style="display:flex; align-items:baseline; gap:10px;">
            <span class="lobby-online-num" id="lobbyOnlineNum">${onlineCount}</span>
            ${players.length !== onlineCount ? `<span class="mono" style="font-size:12px; color:var(--muted);">(всего в списке: ${players.length})</span>` : ''}
          </div>
        </div>
      </div>
      <div class="lobby-roster-grid" id="lobbyRosterGrid">${rosterChips}</div>
      <div style="display:flex; flex-wrap:wrap; justify-content:center; gap:12px; margin-top:2px;">
        <button class="btn btn-primary" id="lobbyStartShowBtn" type="button" style="padding:13px 28px; font-size:16px;">
          ▶ НАЧАТЬ ИГРУ (Заставка + Пролог)
        </button>
        <button class="btn" id="lobbySkipToR1Btn" type="button" style="padding:13px 20px; font-size:14px;">
          ⏭ Сразу к Рубрике I
        </button>
      </div>
    `;
    document.getElementById('lobbyStartShowBtn')?.addEventListener('click', () => {
      transport.hostAction('start_prologue', { stage: 'opening' });
    });
    document.getElementById('lobbySkipToR1Btn')?.addEventListener('click', () => {
      transport.hostAction('start_round', { roundIndex: 0 });
    });
    stageBottom.innerHTML = `
      <div class="lord-banner"><strong>ИИ-ЛОРД:</strong> ${escapeHtml(snap.lordSpeech)}</div>
    `;
    if (phaseChanged) stopMusic();
    return;
  }

  if (snap.phase === 'prologue') {
    phaseBadge.textContent = snap.embeddedGame
      ? 'ХРОНИКИ · АКТИВНОЕ ГОЛОСОВАНИЕ'
      : 'ХРОНИКИ · ЗАСТАВКА И ПРОЛОГ (ОРИГИНАЛ)';
    voteProgressBadge.style.display = snap.embeddedGame?.kind === 'choices' ? 'inline-flex' : 'none';
    if (snap.embeddedGame?.kind === 'choices') {
      const vs = snap.voteSummary;
      voteProgressBadge.textContent = `Голосов: ${vs.totalVotes} / ${snap.players.length + 1} (Ведущий = 1)`;
    }
    mountChroniclesPlayer();
    updateIframeVoteBadges(snap);
    return;
  }

  if (snap.phase === 'round_active' || snap.phase === 'round_tiebreak' || snap.phase === 'round_result') {
    const round = snap.currentRound;
    if (!round) return;

    phaseBadge.textContent = round.rubricTitle.toUpperCase();
    setStageImage(round.image);

    if (phaseChanged && manifest) {
      if (snap.phase === 'round_active') {
        const bed = manifest.showAssets[round.bedAudioKey];
        if (round.format === 'chgk') {
          stopMusic();
          playSfx(bed, 0.85);
        } else {
          playMusic(bed, 0.28, true);
        }
      } else if (snap.phase === 'round_tiebreak') {
        playSfx(manifest.showAssets.lockAnswer, 0.85);
      } else if (snap.phase === 'round_result' && snap.roundResult) {
        stopMusic();
        const key = snap.roundResult.isCorrect ? round.correctAudioKey : round.wrongAudioKey;
        playSfx(manifest.showAssets[key], 0.85);
      }
    }

    // Center block: selected player + question + Pole Chudes board if applicable
    const spotlightHtml = snap.selectedPlayer ? `
      <div class="spotlight-pill">
        🎲 ИИ-ЛОРД ВЫБРАЛ: <strong>#${String(snap.selectedPlayer.number).padStart(2, '0')} ${escapeHtml(snap.selectedPlayer.name)}</strong>
        <span style="color:var(--cyan);">(${escapeHtml(snap.selectedPlayer.roleLabel)})</span>
      </div>
    ` : '';

    if (round.type === 'pole_chudes') {
      voteProgressBadge.style.display = 'none';
      const ps = snap.poleState;
      const cellsHtml = [...ps.word].map((ch) => {
        const open = ps.revealedLetters.includes(ch) || snap.phase === 'round_result';
        return `<div class="pole-cell ${open ? 'revealed' : ''}">${open ? ch : ''}</div>`;
      }).join('');

      stageCenter.innerHTML = `
        ${spotlightHtml}
        <div class="question-box" style="max-width:860px;">${escapeHtml(round.question)}</div>
        <div class="pole-board">${cellsHtml}</div>
        <div class="mono" style="font-size:13px; color:var(--amber);">
          Ошибок: ${ps.wrongLetters.length} / ${ps.maxMistakes}
          ${ps.wrongLetters.length ? ' · Промахи: ' + escapeHtml(ps.wrongLetters.join(', ')) : ''}
        </div>
      `;

      if (snap.phase === 'round_active') {
        const keysHtml = round.alphabet.map((letter) => {
          const isHit = ps.revealedLetters.includes(letter);
          const isMiss = ps.wrongLetters.includes(letter);
          const cls = isHit ? 'hit' : (isMiss ? 'miss' : '');
          return `<button class="pole-key ${cls}" data-letter="${letter}" ${isHit || isMiss ? 'disabled' : ''}>${letter}</button>`;
        }).join('');
        stageBottom.innerHTML = `
          <div class="lord-banner"><strong>ИИ-ЛОРД:</strong> ${escapeHtml(snap.lordSpeech)}</div>
          <div class="pole-keyboard">${keysHtml}</div>
        `;
        stageBottom.querySelectorAll('[data-letter]').forEach((btn) => {
          btn.addEventListener('click', () => {
            transport.hostAction('pole_letter', { letter: btn.dataset.letter });
          });
        });
      } else {
        const res = snap.roundResult;
        stageBottom.innerHTML = `
          <div class="lord-banner" style="border-color:${res?.isCorrect ? 'var(--green)' : 'var(--red)'};">
            <strong>${res?.isCorrect ? '✅ ВЕРНО:' : '❌ ПРОМАХ:'}</strong> ${escapeHtml(snap.lordSpeech)}
          </div>
        `;
      }
      return;
    }

    // Vote rounds (Millionaire / CHGK)
    const vs = snap.voteSummary;
    const totalEligible = snap.players.length + 1; // players + host (1 vote)
    voteProgressBadge.style.display = 'inline-flex';
    voteProgressBadge.textContent = `Голосов: ${vs.totalVotes} / ${totalEligible} (Ведущий = 1)`;

    stageCenter.innerHTML = `
      ${spotlightHtml}
      <div class="question-box" style="max-width:880px;">${escapeHtml(round.question)}</div>
    `;

    const isTie = snap.phase === 'round_tiebreak';
    const isResult = snap.phase === 'round_result';
    const leaderIds = new Set((snap.tieBreak?.leaders || []).map((l) => l.id));

    const optionsHtml = round.options.map((opt) => {
      const count = vs.counts[opt.id] || 0;
      const pct = vs.totalVotes > 0 ? Math.round((count / vs.totalVotes) * 100) : 0;
      const isHostPicked = vs.hostVote === opt.id;
      let extraClass = '';
      if (isResult && snap.roundResult) {
        if (opt.id === snap.roundResult.correctOptionId) extraClass = 'result-correct';
        else if (opt.id === snap.roundResult.chosenOptionId) extraClass = 'result-wrong';
      } else if (isTie && leaderIds.has(opt.id)) {
        extraClass = 'tie-candidate';
      } else if (isHostPicked) {
        extraClass = 'host-picked';
      }

      const clickLabel = isTie ? '⚖️ РЕШИТЬ' : (isHostPicked ? '★ ВАШ ГОЛОС' : '');
      return `
        <button class="option-btn ${extraClass}" data-opt="${opt.id}" ${isResult ? 'disabled' : ''}>
          <div class="option-fill" style="width:${pct}%"></div>
          <div class="option-left">
            <span class="option-key">${opt.id}</span>
            <span>${escapeHtml(opt.label)}</span>
          </div>
          <div class="option-count">
            ${clickLabel ? `<span style="font-size:11px; color:var(--amber);">${clickLabel}</span>` : ''}
            <span>${count}</span>
          </div>
        </button>
      `;
    }).join('');

    stageBottom.innerHTML = `
      <div class="lord-banner ${isTie ? 'tie-alert' : ''}">
        <strong>${isTie ? '⚖️ РЕШАЮЩЕЕ СЛОВО ВЕДУЩЕГО:' : 'ИИ-ЛОРД:'}</strong> ${escapeHtml(snap.lordSpeech)}
      </div>
      <div class="options-grid">${optionsHtml}</div>
    `;

    stageBottom.querySelectorAll('[data-opt]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const optionId = btn.dataset.opt;
        if (snap.phase === 'round_tiebreak') {
          transport.hostAction('host_decide', { optionId });
        } else if (snap.phase === 'round_active') {
          transport.vote({ role: 'host', optionId });
        }
      });
    });
    return;
  }

  if (snap.phase === 'ending') {
    const ending = ENDINGS[snap.endingId] || ENDINGS.ending_2;
    phaseBadge.textContent = `ФИНАЛ · ${ending.code}`;
    voteProgressBadge.style.display = 'none';
    setStageImage(ending.image);
    if (phaseChanged && manifest) {
      stopMusic();
      playSfx(manifest.showAssets.victory, 0.75);
    }

    const topPlayers = [...(snap.players || [])]
      .sort((a, b) => b.correctVotes - a.correctVotes)
      .slice(0, 5);

    stageCenter.innerHTML = `
      <div class="ending-card" style="border-color:${ending.badgeColor};">
        <div class="mono" style="font-size:14px; color:${ending.badgeColor}; letter-spacing:0.15em;">
          ИТОГОВЫЙ СЧЁТ ЭКИПАЖА: ${snap.score} / ${snap.maxScore}
        </div>
        <h1 class="mono" style="font-size:clamp(26px,3.2vw,42px); color:#fff;">${ending.code}</h1>
        <div style="font-size:16px; color:${ending.badgeColor}; font-weight:700;">${ending.tier}</div>
        <div class="ending-video-slot">
          🎬 [СЛОТ ПОД СГЕНЕРИРОВАННОЕ ФИНАЛЬНОЕ ВИДЕО]<br>
          ${escapeHtml(ending.videoPlaceholder)}
        </div>
        <div style="font-size:16px; color:#e2e8f0; line-height:1.45;">
          «${escapeHtml(ending.lordComment)}»
        </div>
        ${topPlayers.length ? `
          <div class="mono" style="font-size:12px; color:var(--muted); margin-top:6px;">
            ТОП ЭКИПАЖА: ${topPlayers.map((p) => `#${String(p.number).padStart(2, '0')} ${escapeHtml(p.name)} (${p.correctVotes}✓)`).join(' · ')}
          </div>
        ` : ''}
      </div>
    `;
    stageBottom.innerHTML = '';
  }
}

function renderDock(snap) {
  if (!snap) return;
  dockPrimary.innerHTML = '';
  dockSecondary.innerHTML = '';

  const addBtn = (container, label, cls, onClick) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `btn ${cls}`;
    b.textContent = label;
    b.addEventListener('click', onClick);
    container.appendChild(b);
  };

  if (snap.phase === 'lobby') {
    addBtn(dockPrimary, '▶ Начать шоу (Заставка + Пролог)', 'btn-primary', () => {
      transport.hostAction('start_prologue', { stage: 'opening' });
    });
    addBtn(dockPrimary, '🎙️ Сразу к Прологу', '', () => {
      transport.hostAction('start_prologue', { stage: 'prologue' });
    });
    addBtn(dockSecondary, '⏭ Пропустить пролог → Рубрика I', '', () => {
      transport.hostAction('start_round', { roundIndex: 0 });
    });
    return;
  }

  if (snap.phase === 'prologue') {
    const eg = snap.embeddedGame;
    if (eg && eg.kind === 'choices') {
      const vs = snap.voteSummary || { counts: {}, hostVote: null, totalVotes: 0 };
      if (eg.tieBreak) {
        const lbl = document.createElement('span');
        lbl.className = 'mono';
        lbl.style.color = 'var(--amber)';
        lbl.textContent = '⚖️ Почти поровну — решающее слово Ведущего:';
        dockPrimary.appendChild(lbl);
        eg.options.forEach((opt) => {
          addBtn(dockPrimary, `${opt.id} (${vs.counts[opt.id] || 0})`, 'btn-amber btn-sm', () => {
            transport.hostAction('host_decide_embedded', { optionId: opt.id });
          });
        });
      } else if (!eg.resolvedOptionId) {
        addBtn(dockPrimary, '⏱️ Отсчёт 10 сек', 'btn-amber btn-sm', () => {
          transport.hostAction('start_countdown', { seconds: 10 });
        });
        addBtn(dockPrimary, '📊 Подсчитать и нажать в фильме', 'btn-primary btn-sm', () => {
          transport.hostAction('evaluate_embedded');
        });
        const hostLabel = document.createElement('span');
        hostLabel.className = 'mono';
        hostLabel.style.cssText = 'font-size:12px; color:var(--muted); margin-left:6px;';
        hostLabel.textContent = 'Голос ведущего (1):';
        dockPrimary.appendChild(hostLabel);
        eg.options.forEach((opt) => {
          const picked = vs.hostVote === opt.id;
          addBtn(dockPrimary, `${opt.id}${picked ? ' ✓' : ''}`, picked ? 'btn-primary btn-sm' : 'btn-sm', () => {
            transport.vote({ role: 'host', optionId: opt.id });
          });
        });
      } else {
        const done = document.createElement('span');
        done.className = 'mono';
        done.style.color = 'var(--green)';
        done.textContent = `✅ Выбран вариант ${eg.resolvedOptionId} — отправлено в плеер.`;
        dockPrimary.appendChild(done);
      }
    } else if (eg && eg.kind === 'input') {
      addBtn(dockPrimary, '🎲 ИИ-Лорд выбирает участника по справедливости', 'btn-primary btn-sm', () => {
        transport.hostAction('pick_fair_player');
      });
      if (snap.selectedPlayer) {
        const sp = document.createElement('span');
        sp.className = 'mono';
        sp.style.color = 'var(--cyan)';
        sp.textContent = `★ Выбран: #${String(snap.selectedPlayer.number).padStart(2, '0')} ${snap.selectedPlayer.name}`;
        dockPrimary.appendChild(sp);
      }
    } else {
      const info = document.createElement('span');
      info.className = 'mono';
      info.style.fontSize = '13px';
      info.style.color = 'var(--muted)';
      info.textContent = 'Идёт оригинальный плеер Хроник · интерактивы фильма синхронизируются с пультом автоматически.';
      dockPrimary.appendChild(info);
    }

    addBtn(dockSecondary, '▶ Перейти к тестовым Рубрикам I–III', 'btn-sm', () => {
      unmountChroniclesPlayer();
      transport.hostAction('start_round', { roundIndex: 0 });
    });
    return;
  }

  if (snap.phase === 'round_active') {
    const round = snap.currentRound;
    if (round.type === 'pole_chudes') {
      addBtn(dockPrimary, '🎲 ИИ-Лорд выбирает участника', 'btn-primary', () => {
        transport.hostAction('pick_fair_player');
      });
      addBtn(dockPrimary, '✅ Засчитать слово целиком', '', () => {
        transport.hostAction('pole_word', { forceResult: 'win' });
      });
      addBtn(dockSecondary, '❌ Неверное слово (проигрыш)', 'btn-danger', () => {
        transport.hostAction('pole_word', { forceResult: 'lose' });
      });
    } else {
      addBtn(dockPrimary, '⏱️ Отсчёт ИИ-Лорда (10 сек)', 'btn-amber', () => {
        transport.hostAction('start_countdown', { seconds: 10 });
      });
      addBtn(dockPrimary, '📊 Подсчитать голоса сейчас', 'btn-primary', () => {
        transport.hostAction('evaluate_round');
      });
      if (round.type === 'chgk') {
        addBtn(dockSecondary, '🎲 ИИ-Лорд выбирает знатока', '', () => {
          transport.hostAction('pick_fair_player');
        });
      }
    }
    return;
  }

  if (snap.phase === 'round_tiebreak') {
    const note = document.createElement('span');
    note.className = 'mono';
    note.style.color = 'var(--amber)';
    note.textContent = '⚖️ Голоса почти поровну — кликните по выбранной кнопке ответа прямо на экране!';
    dockPrimary.appendChild(note);
    return;
  }

  if (snap.phase === 'round_result') {
    const nextLabel = snap.roundIndex + 1 < snap.totalRounds
      ? `▶ Следующая рубрика (${snap.roundIndex + 2} / ${snap.totalRounds})`
      : '🏁 Показать итоговую концовку';
    addBtn(dockPrimary, nextLabel, 'btn-primary', () => {
      transport.hostAction('next_step');
    });
    return;
  }

  if (snap.phase === 'ending') {
    addBtn(dockPrimary, 'Концовка 1', snap.endingId === 'ending_1' ? 'btn-primary' : '', () => {
      transport.hostAction('preview_ending', { endingId: 'ending_1' });
    });
    addBtn(dockPrimary, 'Концовка 2', snap.endingId === 'ending_2' ? 'btn-primary' : '', () => {
      transport.hostAction('preview_ending', { endingId: 'ending_2' });
    });
    addBtn(dockPrimary, 'Концовка 3', snap.endingId === 'ending_3' ? 'btn-primary' : '', () => {
      transport.hostAction('preview_ending', { endingId: 'ending_3' });
    });
    addBtn(dockSecondary, '↺ Новая игра (игроки остаются)', '', () => {
      transport.hostAction('reset_session', { keepPlayers: true });
    });
  }
}

async function boot() {
  try {
    const resp = await fetch('data/prologue_manifest.json');
    manifest = await resp.json();
  } catch (err) {
    console.error('Failed to load prologue_manifest.json', err);
  }

  const mode = await transport.init();
  modeBadgeText.textContent = mode === 'live'
    ? 'LIVE-СЕРВЕР АКТИВЕН (30–50+ игроков в реальном времени)'
    : 'ЛОКАЛЬНЫЙ ДЕМО-РЕЖИМ (синхронизация между вкладками браузера)';

  transport.subscribe((snap) => {
    currentSnapshot = snap;
    renderSidebar(snap);
    renderStage(snap);
    renderDock(snap);
  });

  // Topbar & sidebar actions
  document.getElementById('muteBtn').addEventListener('click', () => setMute(!isMuted));
  document.getElementById('toggleSidebarBtn').addEventListener('click', () => {
    hostWorkspace.classList.toggle('sidebar-hidden');
  });

  document.getElementById('copyPlayLinkBtn').addEventListener('click', async () => {
    const playUrl = new URL('play.html', window.location.href);
    if (transport.apiBase) playUrl.searchParams.set('api', transport.apiBase);
    try {
      await navigator.clipboard.writeText(playUrl.href);
      const btn = document.getElementById('copyPlayLinkBtn');
      const prev = btn.textContent;
      btn.textContent = '✅ Ссылка скопирована!';
      setTimeout(() => { btn.textContent = prev; }, 1800);
    } catch {
      window.prompt('Скопируйте ссылку для участников:', playUrl.href);
    }
  });

  const openPlayLink = document.getElementById('openPlayerTabLink');
  if (transport.apiBase) {
    openPlayLink.href = `play.html?api=${encodeURIComponent(transport.apiBase)}`;
  }

  document.getElementById('jumpOpeningBtn').addEventListener('click', () => {
    transport.hostAction('start_prologue', { stage: 'opening' });
  });
  document.getElementById('jumpPrologueBtn').addEventListener('click', () => {
    transport.hostAction('start_prologue', { stage: 'prologue' });
  });
  document.getElementById('jumpR1Btn').addEventListener('click', () => {
    transport.hostAction('start_round', { roundIndex: 0 });
  });
  document.getElementById('jumpR2Btn').addEventListener('click', () => {
    transport.hostAction('start_round', { roundIndex: 1 });
  });
  document.getElementById('jumpR3Btn').addEventListener('click', () => {
    transport.hostAction('start_round', { roundIndex: 2 });
  });
  document.querySelectorAll('[data-ending]').forEach((btn) => {
    btn.addEventListener('click', () => {
      transport.hostAction('preview_ending', { endingId: btn.dataset.ending });
    });
  });
  document.getElementById('resetKeepBtn').addEventListener('click', () => {
    transport.hostAction('reset_session', { keepPlayers: true });
  });
  document.getElementById('resetAllBtn').addEventListener('click', () => {
    transport.hostAction('reset_session', { keepPlayers: false });
  });
}

boot();
