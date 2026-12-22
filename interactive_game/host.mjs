import { LiveGameTransport } from './shared/transport.mjs?v=ny46';
import { ENDINGS, ROUNDS } from './shared/game_data.mjs?v=ny46';
import { TEAMS, recordTeams, teamTotals, winners } from './shared/teams.mjs?v=ny46';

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
const scoreMinus = document.getElementById('scoreMinus');
const scorePlus = document.getElementById('scorePlus');

function renderScore(snap) {
  const film = snap.phase === 'prologue';
  const doc = film && chroniclesEmbed.querySelector('iframe')?.contentDocument;
  const value = film ? doc?.documentElement?.dataset.teamScore : undefined;
  const score = film ? Number(value ?? 0) : snap.score;
  scoreBadge.textContent = `Очки: ${score} / ${snap.maxScore}`;
  scoreMinus.disabled = value == null || score <= 0;
  scorePlus.disabled = value == null || score >= snap.maxScore;
}

function adjustScore(delta) {
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  if (doc) doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-adjust-score', {detail:delta}));
}
const phaseBadge = document.getElementById('phaseBadge');
const voteProgressBadge = document.getElementById('voteProgressBadge');
const countdownBanner = document.getElementById('countdownBanner');
const countdownNum = document.getElementById('countdownNum');
const stageFrame = document.getElementById('stageFrame');
const stageBg = document.getElementById('stageBg');
const stageLayer = document.getElementById('stageLayer');
const chroniclesEmbed = document.getElementById('chroniclesEmbed');
const stageCenter = document.getElementById('stageCenter');
const CHRONICLES_EMBED_URL = '../repo/dist-new-year/index.html?v=ny43';
const HOST_FILM_POS_KEY = 'plbx_host_film_pos_v1';
let chroniclesMounted = false;
let pendingRubric = null;
let pendingSceneJump = null;
let restoringFilmUntil = 0;

function saveFilmPosition(pos) {
  try {
    const sid = currentSnapshot?.sessionId || '';
    sessionStorage.setItem(HOST_FILM_POS_KEY, JSON.stringify({ ...pos, sessionId: sid, savedAt: Date.now() }));
  } catch {}
}

function loadFilmPosition(sessionId) {
  try {
    const raw = sessionStorage.getItem(HOST_FILM_POS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (sessionId && parsed.sessionId && parsed.sessionId !== sessionId) return null;
    return parsed;
  } catch {
    return null;
  }
}

function clearFilmPosition() {
  try { sessionStorage.removeItem(HOST_FILM_POS_KEY); } catch {}
}

function rubricIndexFromEmbeddedGame(eg) {
  if (!eg) return null;
  if (eg.show === 'millionaire') return 0;
  if (eg.show === 'pole_chudes') return 1;
  if (eg.show === 'chgk') return 2;
  return null;
}

function clearNavigation() {
  pendingSceneJump = null;
  pendingRubric = null;
  pendingHostChoice = null;
  restoringFilmUntil = 0;
  lastEmbeddedSig = '';
  lastClickedEmbeddedKey = '';
  lastEvaluatedEmbeddedKey = '';
  stopProloguePlayback();
  sfxAudio.pause();
  sfxAudio.currentTime = 0;
  updateCountdownUI(null);
}

function restartShow() {
  clearNavigation();
  clearFilmPosition();
  unmountChroniclesPlayer();
  transport.hostAction('start_prologue', { stage: 'opening' });
}

function continueShow(snap) {
  const next = snap.roundIndex + 1;
  if (next < snap.totalRounds) jumpToRubric(next);
  else jumpToScene(snap.score >= ENDINGS.ending_1.minScore ? 'NY-END-GOOD' :
    snap.score >= ENDINGS.ending_2.minScore ? 'NY-END-NEUTRAL' : 'NY-END-BAD');
}

function jumpToScene(sceneId) {
  clearNavigation();
  pendingSceneJump = sceneId;
  saveFilmPosition({ sceneId });
  if (currentSnapshot?.phase !== 'prologue') {
    transport.hostAction('start_prologue', { stage: 'prologue' });
  } else {
    applySceneJump();
  }
}

function applySceneJump() {
  if (!pendingSceneJump) return;
  const iframe = chroniclesEmbed?.querySelector('iframe');
  const doc = iframe?.contentDocument;
  if (!doc?.querySelector('.chronicles-game')) return; // Player still loading.
  const sceneId = pendingSceneJump;
  pendingSceneJump = null;
  pendingHostChoice = null;
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-jump-scene', { detail: { sceneId } }));
}

function adminGiveCorrectAnswer() {
  const snap = currentSnapshot;
  if (!snap) return;
  if (snap.phase === 'prologue') {
    const iframe = chroniclesEmbed?.querySelector('iframe');
    const doc = iframe?.contentDocument;
    if (!doc) return;
    pendingHostChoice = null;
    saveSolvedTeams(doc, snap);
    doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-solve-game'));
    return;
  }
  if (snap.phase === 'round_active' || snap.phase === 'round_tiebreak') {
    const round = ROUNDS[snap.roundIndex] || snap.currentRound;
    if (!round) return;
    if (round.type === 'pole_chudes') {
      transport.hostAction('pole_word', { forceResult: 'win' });
    } else if (round.correctOptionId) {
      transport.hostAction('host_decide', { optionId: round.correctOptionId });
    }
  }
}

// The film solves a question for the admin without a verdict event.
function saveSolvedTeams(doc, snap) {
  const game = snap.embeddedGame;
  const round = ROUNDS[rubricIndexFromEmbeddedGame(game)];
  if (!round || doc.querySelector('.chronicles-game')?.dataset.phase !== 'game_wait') return;
  const record = recordTeams({ result: { final: true }, round: { game: {
    kind: round.type === 'vote' ? 'choice' : round.type === 'chgk' ? 'free' : 'word',
    question: game.question,
    options: [{ id: round.correctOptionId, correct: true }],
    answer: round.word,
    acceptedAnswers: round.acceptedAnswers,
  } } }, snap);
  if (record) transport.hostAction('save_team_result', record);
}

// Totals and contests stay closed from the start of a question until its cards are over.
function betweenQuestions() {
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  return Boolean(doc && !doc.querySelector('.lord-verdict') &&
    !['game_intro', 'game_wait', 'reaction', 'game_done'].includes(doc.querySelector('.chronicles-game')?.dataset.phase));
}
function canShowTotals(snap) {
  return betweenQuestions() && Object.keys(snap?.teamResults || {}).length > 0 && !contestOnStage(snap);
}

async function showTotalsNow() {
  if (!canShowTotals(currentSnapshot)) return;
  const resume = pauseFilm();
  await presentTotals();
  resume();
}

// Returns a function that plays the film again if it was playing.
function pauseFilm() {
  const play = chroniclesEmbed.querySelector('iframe')?.contentDocument?.querySelector('[aria-label="Воспроизведение / пауза"]');
  const wasPlaying = play?.getAttribute('aria-pressed') === 'true';
  if (wasPlaying) play.click();
  return () => { if (wasPlaying && play.isConnected) play.click(); };
}

// ---------- Contests ----------
// Optional: nothing from contests/ is requested until the host starts one.
// Only for the browser room; server.mjs does not know contest messages.
const contestBtn = document.getElementById('contestBtn');
const contestMenu = document.getElementById('contestMenu');
const contestStage = document.getElementById('contestStage');
const contestOnStage = (snap) => Boolean(snap?.contest && !snap.contest.bg);
let contest = null;
let contestLoading = false;
let resumeFilm = null;

function canStageContest() {
  if (currentSnapshot?.phase === 'lobby') return true;
  return currentSnapshot?.phase === 'prologue' && betweenQuestions() && pendingRubric === null && pendingSceneJump === null &&
    Boolean(chroniclesEmbed.querySelector('iframe').contentDocument.querySelector('.chronicles-game'));
}

async function loadContest(kind) {
  if (contest || contestLoading) return;
  contestLoading = true;
  try {
    const { openContest } = await import('./contests/live/host.mjs?v=ny46');
    contest = await openContest({
      room: transport.room, kind, teams: TEAMS, isFree: canStageContest,
      stageRoot: contestStage, controlsRoot: document.getElementById('contestControls'),
    });
    contestBtn.textContent = '🎨 Конкурсы';
    if (kind) focusFilm();
  } catch (error) {
    console.error('Contest', error);
    contestBtn.textContent = '🎨 Конкурс не загрузился, повторите';
  } finally {
    contestLoading = false;
    if (contest) syncContest(currentSnapshot);
    else if (currentSnapshot?.contest) setTimeout(() => syncContest(currentSnapshot), 3000);
  }
}

function syncContest(snap) {
  if (!transport.room) return;
  if (snap.contest && !contest) loadContest(null); // the host page was reloaded
  if (!snap.contest && contest) { contest.destroy(); contest = null; }
  const staged = contestOnStage(snap);
  if (staged === Boolean(resumeFilm)) return;
  contestStage.classList.toggle('hidden', !staged);
  stageLayer.inert = chroniclesEmbed.inert = staged;
  if (staged) resumeFilm = pauseFilm();
  else { resumeFilm(); resumeFilm = null; focusFilm(); }
}

// The film's keyboard shortcuts work only while its frame has the focus.
function focusFilm() {
  chroniclesEmbed.querySelector('iframe')?.focus();
}

function updateContestButton(snap) {
  contestBtn.hidden = !transport.room || Boolean(snap.contest);
  contestBtn.disabled = !canStageContest();
  if (contestBtn.hidden || contestBtn.disabled) contestMenu.hidden = true;
  contestBtn.setAttribute('aria-expanded', String(!contestMenu.hidden));
}

function updateAdminBar(snap) {
  document.getElementById('teamTotalsBtn').disabled = !canShowTotals(snap);
  updateContestButton(snap);
  const solveBtn = document.getElementById('adminSolveBtn');
  if (!solveBtn || !snap) return;
  const canSolve = snap.phase === 'prologue' || snap.phase === 'round_active' || snap.phase === 'round_tiebreak';
  solveBtn.disabled = !canSolve || contestOnStage(snap);
}

function jumpToRubric(index) {
  clearNavigation();
  pendingRubric = index;
  saveFilmPosition({ rubricIndex: index });
  if (currentSnapshot?.phase !== 'prologue') {
    transport.hostAction('start_prologue', { stage: 'prologue' });
  } else {
    applyRubricJump();
  }
}

function applyRubricJump() {
  if (pendingRubric === null) return;
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  const marker = doc?.querySelectorAll('.chronicles-stops .game-marker')[pendingRubric];
  if (!marker) return; // The player may still be loading.
  pendingRubric = null;
  pendingHostChoice = null;
  marker.click();
}
let chroniclesWatchTimer = null;
let lastEmbeddedSig = '';
let lastClickedEmbeddedKey = '';
let lastEvaluatedEmbeddedKey = '';
let pendingHostChoice = null;

function parseChoiceButtonText(raw, idx) {
  const clean = String(raw || '').replace(/\s+/g, ' ').trim();
  const m = clean.match(/^([A-Za-zА-Яа-я0-9])\s*[:.)\-]\s*(.+)$/);
  if (m) return { id: m[1].toUpperCase(), label: m[2].trim() };
  const fallbackId = String.fromCharCode(65 + idx);
  return { id: fallbackId, label: clean };
}

function readButtonOption(btn, idx) {
  const clone = btn.cloneNode(true);
  clone.querySelectorAll('.plbx-live-vote-badge').forEach((el) => el.remove());
  return parseChoiceButtonText(clone.textContent, idx);
}

function getChoiceButtonsFromIframe(doc) {
  if (!doc) return [];
  return Array.from(doc.querySelectorAll('.chronicles-choices button')).filter((b) => {
    if (b.hidden) return false;
    const style = doc.defaultView?.getComputedStyle(b);
    return style && style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  });
}

function embeddedRunKey(doc, kind) {
  const game = doc.querySelector('.chronicles-game');
  const question = (doc.querySelector('#chronicles-game-question')?.textContent || '').trim();
  return game?.dataset.runId ? `${kind}:${question}:${game.dataset.runId}` : null;
}

function chooseOnScreen(doc, optionId) {
  const key=embeddedRunKey(doc,'choices');
  if (!key) return;
  const game=currentSnapshot?.embeddedGame;
  if (!game || game.key!==key) {
    pendingHostChoice={key,optionId};
    return;
  }
  pendingHostChoice=null;
  if (game.tieBreak) {
    const view=doc.querySelector('.chronicles-game');
    if (view?.dataset.tieNotice!==game.key || view.dataset.phase!=='game_wait') return;
    if (game.tieBreak.leaders.some(leader=>leader.id===optionId))
      transport.hostAction('host_decide_embedded',{optionId});
  } else if (!game.resolvedOptionId) transport.vote({role:'host',optionId});
}

function updateIframeVoteBadges(snap) {
  const iframe = chroniclesEmbed?.querySelector('iframe');
  if (!iframe || !snap || !snap.embeddedGame || snap.embeddedGame.kind !== 'choices') return;
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    const game = doc.querySelector('.chronicles-game');
    if (game?.dataset.phase !== 'game_wait' || snap.embeddedGame.key !== embeddedRunKey(doc, 'choices')) return;
    const allVoted=Boolean(snap.voteSummary?.hostVote) && (snap.players||[]).filter(p=>p.online !== false)
      .every(p=>(snap.votedPlayerIds||[]).includes(p.id));
    const evaluationKey=`${snap.embeddedGame.key}:${snap.embeddedGame.attemptSig}`;
    if (allVoted && !snap.countdown?.active && !snap.embeddedGame.tieBreak && !snap.embeddedGame.resolvedOptionId &&
        lastEvaluatedEmbeddedKey!==evaluationKey) {
      lastEvaluatedEmbeddedKey=evaluationKey;
      transport.hostAction('evaluate_embedded').then(result=>{
        if (!result.ok || result.waiting) lastEvaluatedEmbeddedKey='';
      }).catch(()=>{lastEvaluatedEmbeddedKey='';});
    }
    const btns = getChoiceButtonsFromIframe(doc);
    const attemptSig = `open:${btns.filter(b => !b.disabled).map(b => b.dataset.option).join(',')}`;
    if (snap.embeddedGame.attemptSig !== attemptSig) return;
    const counts = snap.voteSummary?.counts || {};
    const tieLeaders = new Set((snap.embeddedGame.tieBreak?.leaders || []).map((l) => l.id));
    if (tieLeaders.size && game.dataset.tieNotice !== snap.embeddedGame.key) {
      game.dataset.tieNotice=snap.embeddedGame.key;
      doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-tie-state', {
        detail:{runId:game.dataset.runId,leaders:[...tieLeaders]},
      }));
      if (game.dataset.phase!=='game_wait') return;
    }
    const activeOptionIds = new Set((snap.embeddedGame.options || []).map((o) => o.id));

    btns.forEach((btn, idx) => {
      const parsed = readButtonOption(btn, idx);
      const existing = btn.querySelector('.plbx-live-vote-badge');
      if (btn.disabled && !activeOptionIds.has(parsed.id)) {
        if (existing) existing.remove();
        return;
      }

      const count = counts[parsed.id] || 0;
      const borderColor = tieLeaders.has(parsed.id) ? '#f59e0b' : '#00f5d4';
      const textColor = tieLeaders.has(parsed.id) ? '#fde68a' : '#00f5d4';
      const badgeText = `${snap.voteSummary?.hostVote === parsed.id ? '✓ Вы · ' : ''}👥 ${count}`;

      if (existing) {
        if (existing.textContent !== badgeText) existing.textContent = badgeText;
        existing.style.borderColor = borderColor;
        existing.style.color = textColor;
        return;
      }

      const badge = doc.createElement('span');
      badge.className = 'plbx-live-vote-badge';
      badge.textContent = badgeText;
      badge.style.cssText = [
        'margin-left:auto',
        'padding:2px 9px',
        'background:rgba(4,10,20,0.9)',
        'border:1px solid ' + borderColor,
        'color:' + textColor,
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

    // If a winner has been resolved by majority or host tie-break, click it in game.html once enabled!
    if (doc.querySelector('.chronicles-game')?.dataset.phase !== 'game_wait') return;
    const resolvedId = snap.embeddedGame.resolvedOptionId;
    const resolveKey = `${snap.embeddedGame.key}:${snap.embeddedGame.attemptSig || ''}:${resolvedId}`;
    if (resolvedId && lastClickedEmbeddedKey !== resolveKey) {
      const targetBtn = btns.find((btn, idx) => readButtonOption(btn, idx).id === resolvedId);
      if (targetBtn && !targetBtn.disabled) {
        lastClickedEmbeddedKey = resolveKey;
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

    // The tie announcement temporarily locks the buttons. Deactivating this
    // run would erase the tied votes before the host can choose a winner.
    const pending = currentSnapshot?.embeddedGame;
    if (isVisible && gameEl.dataset.phase === 'reaction' && pending?.tieBreak &&
        gameEl.dataset.tieNotice === pending.key && embeddedRunKey(doc,'choices') === pending.key) return;

    // A visible question during narration or other reactions is not an open vote.
    if (!isVisible || gameEl.dataset.phase !== 'game_wait') {
      // Issue #7: Do not clear players' active question while restoring film position after host reload.
      if ((typeof pendingRubric !== 'undefined' && pendingRubric !== null) ||
          (typeof pendingSceneJump !== 'undefined' && pendingSceneJump !== null) ||
          (typeof restoringFilmUntil !== 'undefined' && Date.now() < restoringFilmUntil)) {
        return;
      }
      if (lastEmbeddedSig !== 'inactive') {
        lastEmbeddedSig = 'inactive';
        transport.hostAction('sync_embedded_game', { payload: { active: false } });
      }
      return;
    }
    if (typeof restoringFilmUntil !== 'undefined' && restoringFilmUntil) restoringFilmUntil = 0;

    const question = (doc.querySelector('#chronicles-game-question')?.textContent || '').trim();
    const bgEl = doc.querySelector('img.chronicles-frame');
    const bgSrc = bgEl && !bgEl.hidden && bgEl.getAttribute('src');
    const image = bgSrc
      ? new URL(bgSrc, iframe.contentWindow.location.href).href
      : '../web_assets/images/ship_cistam.webp';

    const ctxEl = doc.querySelector('.chronicles-game-media img:not([hidden])');
    const ctxSrc = ctxEl && !ctxEl.hidden && ctxEl.getAttribute('src');
    const contextImage = ctxSrc
      ? new URL(ctxSrc, iframe.contentWindow.location.href).href
      : null;

    const show = gameEl.dataset.show || 'millionaire';
    const choicesEl = doc.querySelector('.chronicles-choices');
    const choicesVisible = Boolean(choicesEl && !choicesEl.hidden && doc.defaultView?.getComputedStyle(choicesEl).display !== 'none');
    const choiceBtns = getChoiceButtonsFromIframe(doc);
    const enabledBtns = choiceBtns.filter((b) => !b.disabled);
    const gameResult = gameEl.dataset.result || '';

    // While a reaction voiceover is playing (buttons locked + dataset.result set),
    // wait for it to finish before starting a new voting attempt.
    if (choicesVisible && enabledBtns.length === 0 && gameResult) {
      return;
    }

    const activeBtns = enabledBtns.length > 0 ? enabledBtns : choiceBtns;
    const options = activeBtns.map((btn, idx) => readButtonOption(btn, idx));
    const kind = choicesVisible ? 'choices' : 'input';
    const attemptSig = kind === 'choices'
      ? `${enabledBtns.length > 0 ? 'open' : 'intro'}:${options.map((o) => o.id).join(',')}`
      : 'input';
    const key = embeddedRunKey(doc, kind);
    if (!key) return;
    const sig = JSON.stringify({ key, show, image, contextImage, options, attemptSig });
    if (sig !== lastEmbeddedSig) {
      lastEmbeddedSig = sig;
      if (typeof rubricIndexFromEmbeddedGame === 'function' && typeof saveFilmPosition === 'function') {
        const inferredRubric = rubricIndexFromEmbeddedGame({ show });
        if (inferredRubric !== null) saveFilmPosition({ rubricIndex: inferredRubric });
      }
      transport.hostAction('sync_embedded_game', {
        payload: { active: true, key, kind, show, question, image, contextImage, options, attemptSig },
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
  sfxAudio.pause();
  sfxAudio.currentTime = 0;
  // Clear and hide stage overlay so Lobby controls can never overlap the embedded player
  stageCenter.innerHTML = '';
  stageBottom.innerHTML = '';
  if (stageLayer) stageLayer.classList.add('hidden');
  chroniclesEmbed.classList.remove('hidden');
  chroniclesEmbed.innerHTML = '';

  const iframe = document.createElement('iframe');
  iframe.title = 'Хроники Продакшен-Ковчега — Новогодний спецвыпуск';
  iframe.allow = 'fullscreen; autoplay; clipboard-write; display-capture';
  iframe.allowFullscreen = true;
  iframe.scrolling = 'no';
  iframe.src = `${CHRONICLES_EMBED_URL}&t=${Date.now()}`;

  // Issue #7: If host reloaded mid-show, restore the saved rubric/scene instead of resetting to opening.
  if (pendingRubric === null && pendingSceneJump === null && currentSnapshot?.phase === 'prologue') {
    const savedPos = loadFilmPosition(currentSnapshot.sessionId);
    const inferredRubric = rubricIndexFromEmbeddedGame(currentSnapshot.embeddedGame);
    if (inferredRubric !== null) {
      pendingRubric = inferredRubric;
      restoringFilmUntil = Date.now() + 12000;
    } else if (savedPos?.sceneId) {
      pendingSceneJump = savedPos.sceneId;
      restoringFilmUntil = Date.now() + 12000;
    } else if (typeof savedPos?.rubricIndex === 'number') {
      pendingRubric = savedPos.rubricIndex;
      restoringFilmUntil = Date.now() + 12000;
    }
  }

  // The viewer starts playback with its native button so browsers can
  // authorize audio from a real user gesture.
  iframe.addEventListener('load', () => {
    if (!chroniclesMounted || !iframe.isConnected) return;
    if (isMuted) syncIframeMute(true);

    const doc = iframe.contentDocument;
    doc?.addEventListener('chronicles-score', () => renderScore(currentSnapshot));
    renderScore(currentSnapshot);
    doc?.addEventListener('chronicles-pick-player', () => { transport.hostAction('pick_fair_player'); });
    doc?.addEventListener('click', (event) => {
      const btn = event.target?.closest?.('.chronicles-choices button');
      if (!btn || !event.isTrusted) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (doc.querySelector('.chronicles-game')?.dataset.phase === 'game_wait' && !btn.disabled)
        chooseOnScreen(doc,btn.dataset.option);
    }, true);
    doc?.addEventListener('keydown', (event) => {
      if (doc.querySelector('.chronicles-game')?.dataset.phase !== 'game_wait' ||
          !doc.querySelector('.chronicles-game[data-show="millionaire"]') && !doc.querySelector('.chronicles-choices:not([hidden])') ||
          !/^[a-d]$/i.test(event.key) || event.target?.matches?.('input,textarea')) return;
      const btn = getChoiceButtonsFromIframe(doc).find(b => b.dataset.option === event.key.toUpperCase());
      if (!btn || btn.disabled) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      chooseOnScreen(doc,btn.dataset.option);
    }, true);

    // Live bridge: detect interactive questions inside game.html and sync to all Player remotes
    if (chroniclesWatchTimer) clearInterval(chroniclesWatchTimer);
    lastEmbeddedSig = '';
    lastClickedEmbeddedKey = '';
    lastEvaluatedEmbeddedKey = '';
    chroniclesWatchTimer = setInterval(() => {
      if (!chroniclesMounted) {
        clearInterval(chroniclesWatchTimer);
        chroniclesWatchTimer = null;
        return;
      }
      applyRubricJump();
      applySceneJump();
      inspectEmbeddedChroniclesGame(iframe);
      if (pendingHostChoice) {
        const doc=iframe.contentDocument;
        const key=doc && embeddedRunKey(doc,'choices');
        if (key!==pendingHostChoice.key || doc?.querySelector('.chronicles-game')?.dataset.phase!=='game_wait') pendingHostChoice=null;
        else if (currentSnapshot?.embeddedGame?.key===key) chooseOnScreen(doc,pendingHostChoice.optionId);
      }
      if (currentSnapshot) {
        updateAdminBar(currentSnapshot);
        updateIframeVoteBadges(currentSnapshot);
        const doc=iframe.contentDocument;
        const picked=currentSnapshot.selectedPlayer;
        if (doc) doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-player-state', {
          detail: picked ? `#${picked.number} ${picked.name}` : ''
        }));
      }
    }, 300);
  });

  chroniclesEmbed.appendChild(iframe);
}

function unmountChroniclesPlayer() {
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
let playerListHtml = '';
playerListEl.addEventListener('click', (event) => {
  const { move, team, kick } = event.target.closest('button')?.dataset || {};
  if (move) transport.hostAction('move_to_team', { playerId: move, team: Number(team) });
  if (kick) transport.hostAction('kick_player', { playerId: kick });
});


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
      jumpToRubric(0);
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

function renderPlayers(snap) {
  const panel=document.getElementById('expertPanel');
  const game=snap.embeddedGame;
  const pole=game?.show==='pole_chudes';
  panel.hidden=game?.kind!=='input'||(!pole&&game.show!=='chgk');
  panel.querySelector('.sidebar-section-title').textContent=pole?'Версии игроков':'Версии знатоков';
  const list=document.getElementById('expertList');
  const suggestions=snap.suggestions||[];
  const signature=JSON.stringify([game?.key,suggestions,snap.proposals]);
  if(list.dataset.signature!==signature){
    list.dataset.signature=signature;
    list.textContent=suggestions.length?'':'Ждём ответы с пультов';
    const groups=pole ? [['Буквы',suggestions.filter(s=>[...s.text].length===1)],
      ['Слова',suggestions.filter(s=>[...s.text].length>1)]] : [['',suggestions]];
    for(const [label,items] of groups){
      if(label&&items.length){
        const heading=document.createElement('strong');
        heading.style.gridColumn='1 / -1';
        heading.textContent=label;
        list.append(heading);
      }
      for(const {text,count} of items){
      const item=document.createElement('button');
      item.type='button';
      item.title='Подставить в поле ответа без отправки';
      const badge=document.createElement('span');
      badge.textContent='👥 '+count;
      const author=snap.proposals?.find(p=>p.active&&p.text===text);
      const first=author&&snap.proposals.find(p=>p.text.toLowerCase().replace(/ё/g,'е')===text.toLowerCase().replace(/ё/g,'е'));
      item.append(text+(first?' · '+first.name:''),badge);
      item.onclick=()=>{
        const doc=chroniclesEmbed.querySelector('iframe')?.contentDocument;
        if(!doc||embeddedRunKey(doc,'input')!==game.key)return;
        const input=doc.querySelector('.chronicles-answerline input');
        if(!input||input.disabled)return;
        input.value=text;
        if(pole)input.dispatchEvent(new doc.defaultView.Event('input',{bubbles:true}));
        input.focus();
      };
      list.append(item);
      }
    }
  }
  const players = snap.players || [];
  const onlineCount = snap.onlineCount ?? players.filter((p) => p.online !== false).length;
  playersBadge.textContent = `Онлайн: ${onlineCount}` + (players.length !== onlineCount ? ` / ${players.length}` : '');
  renderScore(snap);

  const lobby = snap.phase === 'lobby';
  document.getElementById('teamControls').hidden = !lobby;
  document.querySelectorAll('[data-team-count]').forEach((btn) => {
    btn.setAttribute('aria-pressed', String(Number(btn.dataset.teamCount) === snap.teamCount));
  });

  const votedSet = new Set(snap.votedPlayerIds || []);
  const pickedId = snap.selectedPlayer ? snap.selectedPlayer.id : null;
  const playerRow = (p) => {
    const isVoted = votedSet.has(p.id);
    const isPicked = pickedId === p.id;
    const isOnline = p.online !== false;
    const next = (p.team + 1) % snap.teamCount;
    return `
      <div class="player-row ${isVoted ? 'voted' : ''} ${isPicked ? 'picked' : ''}" style="${isOnline ? '' : 'opacity:0.5;'}">
        <button class="move-btn" data-move="${p.id}" data-team="${next}" type="button" title="Перенести в команду «${TEAMS[next].name}»">
          <span class="live-dot ${isOnline ? '' : 'offline'}" style="width:8px; height:8px;"></span>
          <span class="mono" style="color:var(--cyan);">#${String(p.number).padStart(2, '0')}</span>
          <strong>${escapeHtml(p.name)}</strong>
          ${isPicked ? '<span class="mono" style="color:var(--amber);">★</span>' : ''}
          ${isVoted ? '<span class="mono" style="color:var(--green);">✓</span>' : ''}
        </button>
        <button class="kick-btn" data-kick="${p.id}" type="button" title="Удалить игрока">✕</button>
      </div>
    `;
  };
  const html = (players.length ? '' : '<div class="teams-empty">Пока никого нет. Отправьте ссылку участникам.</div>') +
    TEAMS.slice(0, snap.teamCount).map((team, index) => {
      const members = players.filter((p) => p.team === index);
      const online = members.filter((p) => p.online !== false).length;
      return `
        <section class="team-column" style="--team:${team.color}">
          <h3>${escapeHtml(team.name)} <span>${online}${online === members.length ? '' : ' / ' + members.length}</span></h3>
          <div class="player-list">${members.map(playerRow).join('')}</div>
        </section>
      `;
    }).join('');
  // Leave the rows alone while nothing changed, so that a click is never lost.
  if (html === playerListHtml) return;
  playerListHtml = html;
  playerListEl.innerHTML = html;
}

function renderStage(snap) {
  const phaseKey = `${snap.phase}:${snap.prologueStage}:${snap.roundIndex}:${snap.endingId || ''}`;
  const phaseChanged = phaseKey !== lastPhaseKey;
  lastPhaseKey = phaseKey;

  if (snap.phase !== 'prologue') {
    unmountChroniclesPlayer();
    if (prologueCtrl.active) stopProloguePlayback();
  }

  stageFrame.classList.toggle('is-embed', snap.phase === 'prologue');

  // Apply approved game show skin (millionaire / pole_chudes / chgk)
  if ((snap.phase === 'round_active' || snap.phase === 'round_tiebreak' || snap.phase === 'round_result') && snap.currentRound?.format) {
    stageFrame.setAttribute('data-show', snap.currentRound.format);
  } else {
    stageFrame.removeAttribute('data-show');
  }

  updateCountdownUI(snap);

  const stageHeader = document.querySelector('.stage-header');
  if (stageHeader) stageHeader.style.display = '';
  phaseBadge.style.display = '';

  if (snap.phase === 'lobby') {
    phaseBadge.textContent = 'ЛОББИ · ОЖИДАНИЕ ЭКИПАЖА';
    voteProgressBadge.style.display = 'none';
    setStageImage('../web_assets/images/ship_cistam.webp');

    stageCenter.innerHTML = `
      <img src="../web_assets/images/gui/series_title_logo.webp" alt="Сыгравший в ящик" class="lobby-title-logo">
      <div class="lobby-actions">
        <button class="btn btn-primary" id="lobbyStartShowBtn" type="button">
          ▶ НАЧАТЬ ИГРУ (Заставка + Пролог)
        </button>
        <button class="btn" id="lobbySkipToR1Btn" type="button">
          ⏭ Сразу к Рубрике I
        </button>
      </div>
    `;
    document.getElementById('lobbyStartShowBtn')?.addEventListener('click', () => {
      restartShow();
    });
    document.getElementById('lobbySkipToR1Btn')?.addEventListener('click', () => {
      jumpToRubric(0);
    });
    stageBottom.innerHTML = `
      <div class="lord-banner"><strong>ИИ-ЛОРД:</strong> ${escapeHtml(snap.lordSpeech)}</div>
    `;
    if (phaseChanged) clearNavigation();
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
    if (phaseChanged && snap.prologueStage==='experts') pendingRubric=ROUNDS.findIndex(r=>r.type==='chgk');
    // After a reload in the middle of a contest the film waits for its end.
    if (chroniclesMounted || !contestOnStage(snap)) mountChroniclesPlayer();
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
      if (stageHeader) stageHeader.style.display = 'none';
      phaseBadge.style.display = 'none';
      voteProgressBadge.style.display = 'none';
      const ps = snap.poleState;
      const cellsHtml = [...ps.word].map((ch) => {
        const open = ps.revealedLetters.includes(ch) || snap.phase === 'round_result';
        return `<div class="pole-cell ${open ? 'revealed' : ''}">${open ? ch : ''}</div>`;
      }).join('');

      stageCenter.innerHTML = `
        <div class="question-box" style="max-width:860px;">${escapeHtml(round.question)}</div>
        <div class="pole-board">${cellsHtml}</div>
        <div class="mono" style="font-size:13px; color:var(--amber);">
          Ошибок: ${ps.wrongLetters.length} / ${ps.maxMistakes}
          ${ps.wrongLetters.length ? ' · Промахи: ' + escapeHtml(ps.wrongLetters.join(', ')) : ''}
        </div>
      `;

      if (snap.phase === 'round_active') {
        stageBottom.innerHTML = '';
      } else {
        const nextLabel = snap.roundIndex + 1 < snap.totalRounds
          ? `▶ Следующая рубрика (${snap.roundIndex + 2} / ${snap.totalRounds})`
          : '🏁 Показать итоговую концовку';
        stageBottom.innerHTML = `
          <div style="display:flex; justify-content:center;">
            <button class="btn btn-primary" id="stageNextRoundBtn" type="button" style="padding:12px 26px; font-size:15px;">${nextLabel}</button>
          </div>
        `;
        document.getElementById('stageNextRoundBtn')?.addEventListener('click', () => {
          continueShow(snap);
        });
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

    const nextStageBtnHtml = isResult ? `
      <div style="display:flex; justify-content:center; margin-top:4px;">
        <button class="btn btn-primary" id="stageNextRoundBtn" type="button" style="padding:12px 26px; font-size:15px;">
          ${snap.roundIndex + 1 < snap.totalRounds ? `▶ Следующая рубрика (${snap.roundIndex + 2} / ${snap.totalRounds})` : '🏁 Показать итоговую концовку'}
        </button>
      </div>
    ` : '';

    stageBottom.innerHTML = `
      <div class="lord-banner ${isTie ? 'tie-alert' : ''}">
        <strong>${isTie ? '⚖️ РЕШАЮЩЕЕ СЛОВО ВЕДУЩЕГО:' : 'ИИ-ЛОРД:'}</strong> ${escapeHtml(snap.lordSpeech)}
      </div>
      <div class="options-grid">${optionsHtml}</div>
      ${nextStageBtnHtml}
    `;

    document.getElementById('stageNextRoundBtn')?.addEventListener('click', () => {
      continueShow(snap);
    });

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
  document.querySelector('.host-dock').style.display = snap.phase === 'prologue' ? 'none' : '';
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
        lbl.textContent = 'Решающее слово ведущего. Нажмите выделенный вариант на экране.';
        dockPrimary.appendChild(lbl);
      } else if (!eg.resolvedOptionId) {
        const waiting=document.createElement('span');
        waiting.className='mono';
        waiting.textContent=vs.hostVote?'Ждём остальные голоса':'Голос ведущего — нажмите вариант на экране';
        dockPrimary.appendChild(waiting);
      } else {
        const done = document.createElement('span');
        done.className = 'mono';
        done.style.color = 'var(--green)';
        done.textContent = `✅ Выбран вариант ${eg.resolvedOptionId} — отправлено в плеер.`;
        dockPrimary.appendChild(done);
      }
    } else if (eg && eg.kind === 'input' && eg.show!=='chgk') {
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
    }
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
      continueShow(snap);
    });
    return;
  }

  if (snap.phase === 'ending') {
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
  if (mode !== 'peer') document.getElementById('copyPlayLinkBtn').disabled = false;
  if(mode !== 'peer') modeBadgeText.textContent = mode === 'live'
    ? 'LIVE-СЕРВЕР АКТИВЕН (30–50+ игроков в реальном времени)'
    : 'ЛОКАЛЬНЫЙ ДЕМО-РЕЖИМ (синхронизация между вкладками браузера)';

  transport.subscribe((snap) => {
    currentSnapshot = snap;
    renderPlayers(snap);
    renderStage(snap);
    renderDock(snap);
    syncContest(snap);
    updateAdminBar(snap);
  });

  // Topbar actions
  document.getElementById('muteBtn').addEventListener('click', () => setMute(!isMuted));
  document.getElementById('copyPlayLinkBtn').addEventListener('click', async () => {
    const playUrl = new URL('play.html', window.location.href);
    if (transport.roomName) playUrl.searchParams.set('room',transport.roomName);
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
  if (transport.roomName) openPlayLink.href = 'play.html?room='+transport.roomName;
  if (transport.apiBase) {
    openPlayLink.href = `play.html?api=${encodeURIComponent(transport.apiBase)}`;
  }

  document.getElementById('jumpOpeningBtn').addEventListener('click', () => {
    restartShow();
  });
  document.getElementById('jumpPrologueBtn').addEventListener('click', () => {
    jumpToScene('NY-INTRO');
  });
  document.getElementById('jumpR1Btn').addEventListener('click', () => {
    jumpToRubric(0);
  });
  document.getElementById('jumpR2Btn').addEventListener('click', () => {
    jumpToRubric(1);
  });
  document.getElementById('jumpR3Btn').addEventListener('click', () => {
    jumpToRubric(2);
  });
  document.getElementById('resetKeepBtn').addEventListener('click', () => {
    transport.hostAction('reset_session', { keepPlayers: true });
  });
  document.getElementById('resetAllBtn').addEventListener('click', () => {
    transport.hostAction('reset_session', { keepPlayers: false });
  });

  // Toggleable bottom admin panel
  const adminToggle = document.getElementById('adminPanelToggle');
  const adminBar = document.getElementById('hostAdminBar');
  if (adminToggle && adminBar) {
    const saved = localStorage.getItem('plbx_host_admin_panel');
    const visible = saved !== '0';
    adminToggle.checked = visible;
    adminBar.hidden = !visible;
    adminToggle.addEventListener('change', () => {
      adminBar.hidden = !adminToggle.checked;
      try { localStorage.setItem('plbx_host_admin_panel', adminToggle.checked ? '1' : '0'); } catch {}
    });
  }
  document.querySelectorAll('[data-team-count]').forEach((btn) => {
    btn.addEventListener('click', () => transport.hostAction('set_team_count', { count: Number(btn.dataset.teamCount) }));
  });
  document.getElementById('shuffleTeamsBtn').addEventListener('click', () => transport.hostAction('shuffle_teams'));
  document.getElementById('teamTotalsBtn').addEventListener('click', showTotalsNow);
  contestBtn.addEventListener('click', () => { contestMenu.hidden = !contestMenu.hidden; updateContestButton(currentSnapshot); });
  contestMenu.addEventListener('click', (event) => {
    const kind = event.target.closest('button')?.dataset.contest;
    if (kind && canStageContest()) { contestMenu.hidden = true; loadContest(kind); }
  });
  document.getElementById('adminSolveBtn')?.addEventListener('click', adminGiveCorrectAnswer);
  scoreMinus.addEventListener('click', () => adjustScore(-1));
  scorePlus.addEventListener('click', () => adjustScore(1));

  // Physical keyboard letter input for Pole Chudes
  document.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.altKey || event.metaKey) return;
    if (event.target?.matches?.('input, textarea, select, [contenteditable]')) return;
    const snap = currentSnapshot;
    if (snap?.phase !== 'round_active' || snap.currentRound?.type !== 'pole_chudes') return;
    const ch = String(event.key || '').toUpperCase().replace('Ё', 'Е');
    if (!/^[А-Я]$/.test(ch)) return;
    event.preventDefault();
    transport.hostAction('pole_letter', { letter: ch });
  });
}

boot();

import {lines,recordDecision} from './shared/verdict.mjs?v=ny46';
window.addEventListener('ny-verdict',({detail})=>{
  const result=recordDecision(detail,currentSnapshot);
  const teams=recordTeams(detail,currentSnapshot);
  if(teams)transport.hostAction('save_team_result',teams);
  if(result)detail.show=async()=>{
    await presentVerdict(result,detail.muted);
    if(!teams)return;
    await presentScore(teams.score);
    if(rubricIndexFromEmbeddedGame(detail.round.game)===ROUNDS.length-1)await presentTotals();
  };
});
const HEADING_CSS='margin:0;color:#ff9058;text-transform:uppercase;letter-spacing:.13em;font:bold .96em monospace;text-shadow:0 0 18px #ff5e1aaa';
const ACTION_CSS='border:0;border-bottom:1px solid #78e2d788;background:transparent;color:#bcfff5;cursor:pointer;font:inherit;font-size:.68em;padding:.6em 1em';
function createCard(doc){
    const card=doc.createElement('dialog');
    card.className='lord-verdict';
    card.style.cssText='position:fixed;inset:0;margin:0;width:100%;height:100%;max-width:none;max-height:none;padding:0;border:0;background:#010309;color:white;text-align:center;overflow:hidden;font:clamp(15px,3.8vmin,44px)/1.4 "Share Tech Mono",monospace';
    const stars=doc.createElement('video');
    stars.src=doc.querySelector('.movie-opening video')?.src||new URL('assets/gemini_generated_video_42e28e3d-BbInPJLm.mp4',doc.baseURI).href;
    stars.muted=true;stars.loop=true;stars.playsInline=true;
    stars.style.cssText='position:absolute;inset:0;width:100%;height:100%;object-fit:cover;opacity:.76;pointer-events:none';
    const stage=doc.createElement('div');
    stage.style.cssText='position:relative;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100%;gap:3vh;background:radial-gradient(ellipse,#000a,transparent 85%)';
    card.append(stars,stage);
    function add(tag,text,css){
      const el=doc.createElement(tag);el.textContent=text;el.style.cssText=css;stage.append(el);return el;
    }
    return {card,stars,add};
}
// Without a duration the card waits for the host.
function presentTeamCard(title,fill,duration){
  return new Promise(resolve=>{
    const doc=chroniclesEmbed.querySelector('iframe')?.contentDocument;
    if(!doc)return resolve();
    const {card,stars,add}=createCard(doc);
    add('h2',title,HEADING_CSS);
    fill(add);
    const action=add('button','Продолжить',ACTION_CSS);
    const timer=duration&&setTimeout(done,duration);
    function done(){clearTimeout(timer);stars.pause();card.remove();resolve();}
    action.onclick=done;
    card.oncancel=e=>{e.preventDefault();done()};
    doc.body.append(card);card.showModal();
    void stars.play().catch(()=>{});
  });
}
function addTeamTable(add,columns,rows){
  const table=add('div','','display:grid;grid-template-columns:repeat('+columns.length+',auto);align-items:baseline;gap:.5em 1.6em;max-width:92%');
  const cell=(text,css)=>{
    const el=table.ownerDocument.createElement('span');el.textContent=text;el.style.cssText=css;table.append(el);
  };
  columns.forEach((text,i)=>cell(text,'color:#bcfff5aa;font-size:.6em;text-align:'+(i?'right':'left')));
  for(const {team,cells} of rows){
    cell(TEAMS[team].name,'text-align:left;font-weight:bold;color:'+TEAMS[team].color);
    cells.forEach((text,i)=>cell(text,'text-align:right;white-space:nowrap;color:'+(i===cells.length-1?TEAMS[team].color:'#58ffe8')));
  }
}
const teamShare=({correct,total})=>total?'верно '+correct+' из '+total:'нет игроков';
function presentScore(score){
  const totals=teamTotals(currentSnapshot.teamResults,score.length);
  return presentTeamCard('Счёт команд',add=>addTeamTable(add,['','этот вопрос','очки','всего'],
    score.map((t,team)=>({team,cells:[teamShare(t),'+'+t.points,String(totals[team])]}))),8000);
}
function presentTotals(){
  const {teamResults,teamCount}=currentSnapshot;
  const totals=teamTotals(teamResults,teamCount);
  const best=winners(teamResults,teamCount);
  const sum=(team,field)=>Object.values(teamResults).reduce((n,score)=>n+(score[team]?.[field]||0),0);
  return presentTeamCard('Итоги команд',add=>{
    add('div',best.length>1?'Ничья! Победили:':'Победили:','color:#bcfff5');
    const names=add('div','','font-size:2em;line-height:1.15;font-weight:bold;max-width:92%');
    best.forEach((team,i)=>{
      const name=names.ownerDocument.createElement('span');
      name.textContent=TEAMS[team].name;name.style.color=TEAMS[team].color;
      names.append(i?(i===best.length-1?' и ':', '):'',name);
    });
    addTeamTable(add,['','за всю игру','очки'],totals.map((_,team)=>team).sort((a,b)=>totals[b]-totals[a])
      .map(team=>({team,cells:[teamShare({correct:sum(team,'correct'),total:sum(team,'total')}),String(totals[team])]})));
  });
}
function presentVerdict({id,rows,title},muted){
  return new Promise(resolve=>{
    const doc=chroniclesEmbed.querySelector('iframe')?.contentDocument;
    if(!doc)return resolve();
    const {card,stars,add}=createCard(doc);
    const heading=add('h2','ИИ-ЛОРД',HEADING_CSS);
    const text=add('div',lines[id],'max-width:84%;max-height:59vh;overflow:auto;white-space:pre-line;overflow-wrap:anywhere;text-wrap:balance;color:#58ffe8;text-shadow:0 0 12px #00f5d477;padding:.3em');
    text.setAttribute('aria-live','polite');
    const action=add('button','К именам',ACTION_CSS);
    const audio=new Audio(new URL('../game-portal/assets/verdict/'+id+'.mp3',location.href).href);
    let timer,finished=false,revealed=false;
    const sync=setInterval(()=>{audio.muted=isMuted||muted();if(!card.isConnected)done()},150);
    function done(){
      if(finished)return;
      finished=true;clearTimeout(timer);clearInterval(sync);
      audio.pause();stars.pause();card.remove();resolve();
    }
    function reveal(){
      if(finished||revealed)return;
      revealed=true;clearTimeout(timer);audio.pause();
      heading.textContent=title;
      text.textContent=rows.join('\n');text.scrollTop=0;
      action.textContent='Продолжить';action.onclick=done;
      timer=setTimeout(done,Math.max(6500,rows.join('').length*80));
    }
    function play(){
      if(finished||revealed)return;
      clearTimeout(timer);
      action.textContent='К именам';action.onclick=reveal;
      timer=setTimeout(reveal,20000);
      audio.muted=isMuted||muted();
      audio.play().catch(error=>{
        if(finished||revealed)return;
        console.warn('Озвучка протокола',error);
        if(error.name==='NotAllowedError'){
          action.textContent='Включить озвучку';action.onclick=play;
        }else{clearTimeout(timer);timer=setTimeout(reveal,8000);}
      });
    }
    card.oncancel=e=>{e.preventDefault();revealed?done():reveal()};
    audio.onended=reveal;
    doc.body.append(card);card.showModal();
    void stars.play().catch(()=>{});
    play();
  });
}
