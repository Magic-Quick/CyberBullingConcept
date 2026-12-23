import { recordPoll, portrait, awardText, hasAward } from './shared/oscar-polls.mjs?v=oscar81';
import { LiveGameTransport } from './shared/transport.mjs?v=tolya1';
import { TEAMS, NO_TEAMS, recordTeams, teamTotals, winners } from './shared/teams.mjs?v=ny51';
import { showHistory } from './shared/history.mjs?v=replay1';
import { groupsReady } from './shared/engine.mjs?v=tolya1';
import { drawGroups } from './shared/groups_card.mjs?v=oscar116';

import { createPixelCue, pixelCue } from './shared/oscar-pixel.mjs';
import { tolyaOnStage } from './shared/oscar-speaker.mjs';
const shouldStartPixel = createPixelCue();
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
  const score = Number(value ?? 0);
  const total = scoredQuestions();
  scoreBadge.textContent = `Очки: ${score} / ${total}`;
  scoreMinus.disabled = value == null || score <= 0;
  scorePlus.disabled = value == null || score >= total;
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
const CHRONICLES_EMBED_URL = '../repo/dist-new-year/index.html?v=oscar127';
const FILM_QUESTIONS_URL = '../repo/dist-new-year/questions.json?v=oscar81';
// The test page (split_test.html) must not touch the save of the real game.
const TEST = new URLSearchParams(location.search).get('room') === 'oscar-local' ? '_test' : '';
const POLLS_KEY = 'plbx_oscar_votes_2027' + TEST;
let pollSession, polls = {};
function syncPortrait(doc, reset = false) {
  const session = currentSnapshot?.sessionId;
  if (reset || session !== pollSession) {
    pollSession = session;
    polls = reset ? {} : loadFilm(POLLS_KEY, session)?.polls ?? {};
  }
  saveFilm(POLLS_KEY, {polls});
  if (doc) doc.documentElement.dataset.oscarPortrait = JSON.stringify(portrait(polls));
}
const HOST_FILM_POS_KEY = 'plbx_host_film_pos_v1' + TEST;
const HOST_FILM_SCORE_KEY = 'plbx_host_film_score_v1' + TEST;
let chroniclesMounted = false;
let questionList = []; // the film's questions in playing order: [{ id, show }]
let pendingQuestion = null; // id of the film's question to open
let pendingScore = null;
let pendingSceneJump = null;
let pendingAutoStart = false;
let restoringFilmUntil = 0;

// The film knows its questions; until it is on the stage, the list from its build serves.
function filmList() {
  const markers = chroniclesEmbed.querySelector('iframe')?.contentDocument?.querySelectorAll('.chronicles-stops .game-marker');
  return markers?.length ? [...markers].map((m) => ({ id: m.dataset.gameId, groups: 'groups' in m.dataset })) : questionList;
}
const filmQuestions = () => filmList().map((q) => q.id);
// «Лорд делит на группы» gives no points.
const scoredQuestions = () => filmList().filter((q) => !q.groups).length;

function saveFilm(key, data) {
  try {
    const sid = currentSnapshot?.sessionId || '';
    const json = JSON.stringify({ ...data, sessionId: sid, savedAt: Date.now() });
    sessionStorage.setItem(key, json);
    if (!transport.room?.rival) localStorage.setItem(key, json); // outlives the tab
  } catch {}
}
const saveFilmPosition = (pos) => saveFilm(HOST_FILM_POS_KEY, pos);

function loadFilm(key, sessionId) {
  for (const storage of ['sessionStorage', 'localStorage']) {
    try {
      const parsed = JSON.parse(window[storage].getItem(key));
      if (parsed && !(sessionId && parsed.sessionId && parsed.sessionId !== sessionId)) return parsed;
    } catch {}
  }
  return null;
}

// The film tells its exact place; it is saved as soon as it changes.
let pendingProgress = null;
let lastProgress = '';
function saveFilmProgress() {
  if (awaitingResume || pendingProgress || pendingScore || pendingQuestion !== null || pendingSceneJump !== null) return;
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  if (!doc?.defaultView) return;
  const detail = {};
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-read-progress', { detail }));
  const sig = JSON.stringify([currentSnapshot?.sessionId, detail.progress]);
  if (!detail.progress || sig === lastProgress) return;
  lastProgress = sig;
  saveFilmPosition({ progress: detail.progress });
}

function applySavedProgress() {
  if (!pendingProgress || pendingScore) return;
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  if (!doc?.querySelector('.chronicles-game')) return; // Player still loading.
  const detail = pendingProgress;
  pendingProgress = null;
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-restore-progress', { detail }));
}

// The game of a closed tab may be left from a rehearsal, so the host chooses.
let awaitingResume = false;
function offerResume(snap) {
  if (!transport.room?.restored) return;
  awaitingResume = true;
  const saved = loadFilm(HOST_FILM_SCORE_KEY, snap.sessionId);
  const score = saved ? Math.max(0, saved.solved.length + saved.extra) : 0;
  const dialog = document.createElement('dialog');
  dialog.className = 'host-dialog is-short';
  dialog.addEventListener('cancel', (event) => event.preventDefault());
  const add = (tag, textContent, props = {}) => dialog.appendChild(Object.assign(document.createElement(tag), { textContent, ...props }));
  add('h2', 'Найдена сохранённая игра');
  const when = new Date(snap.updatedAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  add('p', `${when} · Очки: ${score} · Игроков: ${snap.players.length}`);
  const close = () => {
    awaitingResume = false;
    dialog.remove();
    renderSnapshot(currentSnapshot);
  };
  add('button', 'Продолжить игру', { type: 'button', title: 'Вернуться на то же место с очками и игроками', className: 'btn btn-primary', onclick: close });
  add('button', 'Начать заново', { type: 'button', title: 'Стереть очки, группы и победителей', className: 'btn', async onclick() {
    if (!confirm('Начать заново? Сохранённые очки, группы и победители будут удалены.')) return;
    clearFilmPosition();
    await transport.hostAction('reset_session', { keepPlayers: true, connectedOnly: true });
    close();
  } });
  document.body.append(dialog);
  dialog.showModal();
}

function renderSnapshot(snap) {
  renderPlayers(snap);
  renderStage(snap);
  renderDock(snap);
  if (!awaitingResume) syncContest(snap);
  updateAdminBar(snap);
}

function clearFilmPosition() {
  pendingScore = pendingProgress = null;
  lastProgress = '';
  for (const key of [HOST_FILM_POS_KEY, HOST_FILM_SCORE_KEY]) try {
    sessionStorage.removeItem(key);
    localStorage.removeItem(key);
  } catch {}
}

function clearNavigation() {
  pendingProgress = null;
  pendingSceneJump = null;
  pendingQuestion = null;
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
  syncPortrait(null, true);
  unmountChroniclesPlayer();
  transport.hostAction('start_prologue', { stage: 'opening' });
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
  if (snap?.phase !== 'prologue') return;
  const doc = chroniclesEmbed?.querySelector('iframe')?.contentDocument;
  if (!doc) return;
  pendingHostChoice = null;
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-solve-game'));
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
const currentFilm = () => chroniclesEmbed.querySelector('iframe')?.contentWindow?.__chroniclesApp;
function pixelCommentary(snap) {
  return snap?.contest?.phase === 'collect' && transport.room?.state?.contest?.autoPixel &&
    pixelCue(currentFilm()) === 'commentary';
}
const contestOnStage = (snap) => Boolean(snap?.contest && !snap.contest.bg && !pixelCommentary(snap));
let contest = null;
let contestLoading = false;
let resumeFilm = null;

function canStageContest() {
  if (currentSnapshot?.phase === 'lobby') return true;
  return currentSnapshot?.phase === 'prologue' && betweenQuestions() && pendingQuestion === null && pendingSceneJump === null &&
    Boolean(chroniclesEmbed.querySelector('iframe').contentDocument.querySelector('.chronicles-game'));
}

async function loadContest(kind, autoPixel = false) {
  if (contest || contestLoading) return;
  contestLoading = true;
  try {
    const { openContest } = await import('./contests/live/host.mjs?v=px4');
    contest = await openContest({
      room: transport.room, kind, teams: TEAMS, autoPixel,
      isFree: () => canStageContest() && (!autoPixel || Boolean(pixelCue(currentFilm()))),
      onPixelAward: playAwardApplause, stageRoot: contestStage, controlsRoot: document.getElementById('contestControls'),
    });
    (contestBtn.querySelector('.btn-label') || contestBtn).textContent = 'Конкурсы';
    if (kind) focusFilm();
  } catch (error) {
    console.error('Contest', error);
    (contestBtn.querySelector('.btn-label') || contestBtn).textContent = 'Конкурс не загрузился, повторите';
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
  solveBtn.disabled = snap.phase !== 'prologue' || contestOnStage(snap) || Boolean(groupsQuestion());
}

function jumpToQuestion(id) {
  clearNavigation();
  pendingQuestion = id;
  saveFilmPosition({ questionId: id });
  if (currentSnapshot?.phase !== 'prologue') {
    transport.hostAction('start_prologue', { stage: 'prologue' });
  } else {
    applyQuestionJump();
  }
}

function applyQuestionJump() {
  if (pendingQuestion === null) return;
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  const markers = [...(doc?.querySelectorAll('.chronicles-stops .game-marker') || [])];
  if (!markers.length) return; // The player may still be loading.
  const marker = markers.find((m) => m.dataset.gameId === pendingQuestion);
  pendingQuestion = null;
  if (!marker) return;
  pendingHostChoice = null;
  marker.click();
}

// The film starts with no points after the host page was reloaded.
function applySavedScore() {
  if (!pendingScore) return;
  const doc = chroniclesEmbed.querySelector('iframe')?.contentDocument;
  if (!doc?.querySelector('.chronicles-game')) return; // Player still loading.
  const detail = pendingScore;
  pendingScore = null;
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-restore-score', { detail }));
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
  const label = btn.querySelector?.('.chronicles-option-text');
  if (label && btn.dataset.option) return { id: btn.dataset.option, label: label.textContent.trim() };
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

// The film's view while its question is «Лорд делит на группы».
function groupsQuestion() {
  const view = chroniclesEmbed.querySelector('iframe')?.contentDocument?.querySelector('.chronicles-game[data-groups]');
  return view && !view.hidden ? view : null;
}

// Before the count the screen shows how many have voted, never for what.
function updateGroupsVote(snap, doc, view) {
  const { embeddedGame: game, countdown } = snap;
  if (game.resolvedOptionId) return;
  for (const btn of doc.querySelectorAll('.chronicles-choices button')) btn.classList.toggle('chosen', snap.voteSummary?.hostVote === btn.dataset.option);
  const online = snap.players.filter((p) => p.online !== false);
  const left = countdown?.active ? Math.max(0, Math.ceil((countdown.endsAt - Date.now()) / 1000)) : null;
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-vote-state', { detail: {
    runId: view.dataset.runId, closing: left !== null,
    text: `Проголосовали: ${online.filter((p) => snap.votedPlayerIds.includes(p.id)).length} из ${online.length}` + (left !== null ? ` · Осталось ${left} с` : snap.voteSummary?.hostVote ? '' : ' · Ведущий, выберите свою группу'),
  } }));
}

function updateIframeVoteBadges(snap) {
  const iframe = chroniclesEmbed?.querySelector('iframe');
  if (!iframe || !snap || !snap.embeddedGame || snap.embeddedGame.kind !== 'choices') return;
  try {
    const doc = iframe.contentDocument;
    if (!doc) return;
    const game = doc.querySelector('.chronicles-game');
    if (game?.dataset.phase !== 'game_wait' || snap.embeddedGame.key !== embeddedRunKey(doc, 'choices')) return;
    if (snap.embeddedGame.groups) return updateGroupsVote(snap, doc, game);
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
      if ((typeof pendingQuestion !== 'undefined' && pendingQuestion !== null) ||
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

    const show = gameEl.dataset.mechanic || gameEl.dataset.show || 'millionaire';
    const gameId = gameEl.dataset.gameId;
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
      if (typeof saveFilmPosition === 'function') saveFilmPosition({ questionId: gameId });
      transport.hostAction('sync_embedded_game', {
        payload: { active: true, key, gameId, kind, show, question, image, contextImage, options, attemptSig, ...(gameEl.dataset.show==='lord' && { lord: true }), ...('groups' in gameEl.dataset && { groups: true }) },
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

// The remotes show Tolya for as long as the film does.
function syncSpeaker(doc) {
  if (awaitingResume || currentSnapshot?.phase !== 'prologue') return;
  const on = tolyaOnStage(doc) && !contestOnStage(currentSnapshot);
  // After a reload the film needs a moment to return to its place.
  if (on === Boolean(currentSnapshot.speaker) || !on && Date.now() < restoringFilmUntil) return;
  transport.hostAction('set_speaker', { on });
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
  iframe.title = 'Новогодний Оскар Playbox';
  iframe.allow = 'fullscreen; autoplay; clipboard-write; display-capture';
  iframe.allowFullscreen = true;
  iframe.scrolling = 'no';
  iframe.src = `${CHRONICLES_EMBED_URL}&t=${Date.now()}`;

  // Issue #7: If host reloaded mid-show, restore the saved question or scene instead of resetting to opening.
  if (currentSnapshot?.phase === 'prologue') pendingScore = loadFilm(HOST_FILM_SCORE_KEY, currentSnapshot.sessionId);
  if (pendingQuestion === null && pendingSceneJump === null && currentSnapshot?.phase === 'prologue') {
    const savedPos = loadFilm(HOST_FILM_POS_KEY, currentSnapshot.sessionId);
    const openId = currentSnapshot.groups?.gameId || currentSnapshot.embeddedGame?.gameId;
    const questionId = openId || savedPos?.questionId;
    if (openId) {
      pendingQuestion = questionId;
      restoringFilmUntil = Date.now() + 12000;
    } else if (savedPos?.progress) {
      pendingProgress = savedPos.progress;
      restoringFilmUntil = Date.now() + 12000;
    } else if (savedPos?.sceneId) {
      pendingSceneJump = savedPos.sceneId;
      restoringFilmUntil = Date.now() + 12000;
    } else if (questionId) {
      pendingQuestion = questionId;
      restoringFilmUntil = Date.now() + 12000;
    }
  }

  // The viewer starts playback with its native button so browsers can
  // authorize audio from a real user gesture.
  iframe.addEventListener('load', () => {
    if (!chroniclesMounted || !iframe.isConnected) return;
    if (isMuted) syncIframeMute(true);

    const doc = iframe.contentDocument;
    syncPortrait(doc);
    doc?.addEventListener('oscar-drawing', () => {
      if (!transport.room || awaitingResume || !canStageContest()) return;
      if (currentSnapshot.contest) syncContest(currentSnapshot);
      else void loadContest('pixel', true);
    });
    doc?.addEventListener('oscar-restart', () => syncPortrait(doc, true));
    doc?.addEventListener('chronicles-score', () => {
      if (!pendingScore) saveFilm(HOST_FILM_SCORE_KEY, JSON.parse(doc.documentElement.dataset.scoreState));
      renderScore(currentSnapshot);
    });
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
      if (pendingAutoStart) {
        const startBtn = iframe.contentDocument?.querySelector('.chronicles-overlay.intro-sleigh .primary:not(:disabled)');
        if (startBtn) {
          pendingAutoStart = false;
          startBtn.click();
        }
      }
      applySavedScore();
      applySavedProgress();
      applyQuestionJump();
      applySceneJump();
      inspectEmbeddedChroniclesGame(iframe);
      syncSpeaker(iframe.contentDocument);
      if (pendingHostChoice) {
        const doc=iframe.contentDocument;
        const key=doc && embeddedRunKey(doc,'choices');
        if (key!==pendingHostChoice.key || doc?.querySelector('.chronicles-game')?.dataset.phase!=='game_wait') pendingHostChoice=null;
        else if (currentSnapshot?.embeddedGame?.key===key) chooseOnScreen(doc,pendingHostChoice.optionId);
      }
      if (currentSnapshot) {
        updateAdminBar(currentSnapshot);
        updateIframeVoteBadges(currentSnapshot);
        syncGroups(iframe.contentDocument);
        if (transport.room && !awaitingResume && currentSnapshot.phase === 'prologue') {
          const film = currentFilm();
          if (shouldStartPixel(film, contest || contestLoading || currentSnapshot.contest,
            pixelCue(film) && canStageContest())) loadContest('pixel', true);
          // Keep the commentary audible until the drawing stage takes over.
          if (contest && !resumeFilm && contestOnStage(currentSnapshot)) syncContest(currentSnapshot);
        }
        saveFilmProgress();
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
  document.getElementById('muteBtn').textContent = muted ? 'Звук: ВЫКЛ' : 'Звук: ВКЛ';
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

function playAwardApplause() {
  playSfx(new URL('../media/interactive/new_year_2027/sfx/blue_light_applause_short.mp3', import.meta.url).href, 0.55);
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
      jumpToQuestion(filmQuestions()[0]);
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
      if (manifest && sfxAudio.getAttribute('src') === manifest.showAssets.countdown) sfxAudio.pause();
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
  const alone = snap.teamCount === NO_TEAMS;
  document.getElementById('teamControls').hidden = true;
  if (lobby && !alone) queueMicrotask(() => transport.hostAction('set_team_count', {count:NO_TEAMS}));
  document.getElementById('shuffleTeamsBtn').hidden = alone;
  document.getElementById('teamsHint').hidden = alone;
  document.getElementById('teamTotalsBtn').textContent = alone ? '🏆 Общий счёт' : '🏆 Итоги команд';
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
    const [open, close] = alone ? ['<div class="move-btn">', '</div>']
      : [`<button class="move-btn" data-move="${p.id}" data-team="${next}" type="button" title="Перенести в команду «${TEAMS[next].name}»">`, '</button>'];
    return `
      <div class="player-row ${isVoted ? 'voted' : ''} ${isPicked ? 'picked' : ''}" style="${isOnline ? '' : 'opacity:0.5;'}">
        ${open}
          <span class="live-dot ${isOnline ? '' : 'offline'}" style="width:8px; height:8px;"></span>
          <span class="mono" style="color:var(--cyan);">#${String(p.number).padStart(2, '0')}</span>
          <strong>${escapeHtml(p.name)}</strong>
          ${isPicked ? '<span class="mono" style="color:var(--amber);">★</span>' : ''}
          ${isVoted ? '<span class="mono" style="color:var(--green);">✓</span>' : ''}
        ${close}
        <button class="kick-btn" data-kick="${p.id}" type="button" title="Удалить игрока">✕</button>
      </div>
    `;
  };
  const html = (players.length ? '' : '<div class="teams-empty">Пока никого нет. Отправьте ссылку участникам.</div>') +
    (alone ? [{ name: 'Все вместе', color: 'var(--muted)' }] : TEAMS.slice(0, snap.teamCount)).map((team, index) => {
      if (alone && !players.length) return '';
      const members = players.filter((p) => p.team === index);
      const online = members.filter((p) => p.online !== false).length;
      return `
        <section class="team-column${alone ? ' is-everyone' : ''}" style="--team:${team.color}">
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
  const phaseKey = `${snap.phase}:${snap.prologueStage}`;
  const phaseChanged = phaseKey !== lastPhaseKey;
  lastPhaseKey = phaseKey;

  if (snap.phase !== 'prologue') {
    unmountChroniclesPlayer();
    if (prologueCtrl.active) stopProloguePlayback();
  }

  stageFrame.classList.toggle('is-embed', snap.phase === 'prologue');
  stageFrame.classList.toggle('is-lobby-sleigh', snap.phase === 'lobby');

  // Pause the film's background track before starting the countdown sound.
  if (snap.phase === 'prologue' && snap.embeddedGame?.groups) updateIframeVoteBadges(snap);
  updateCountdownUI(snap);

  const stageHeader = document.querySelector('.stage-header');
  if (stageHeader) stageHeader.style.display = snap.phase === 'lobby' ? 'none' : '';
  phaseBadge.style.display = snap.phase === 'lobby' ? 'none' : '';

  if (snap.phase === 'lobby') {
    voteProgressBadge.style.display = 'none';
    setStageImage('');
    stageBottom.innerHTML = '';

    // Mount once so player joins/updates never flicker or restart the looping video.
    if (!document.getElementById('lobbyStartShowBtn')) {
      stageCenter.innerHTML = `
        <div class="intro-splash lobby-sleigh-splash">
          <video
            class="intro-splash-video"
            id="lobbySleighVideo"
            src="shared/theme-newyear/intro-sleigh-loop.mp4?v=ny83"
            poster="shared/theme-newyear/intro-sleigh-poster.jpg?v=ny83"
            autoplay
            loop
            muted
            playsinline
            preload="auto"
          ></video>
          <button class="btn btn-primary intro-splash-continue" id="lobbyStartShowBtn" type="button" title="Начать церемонию для всех участников">Начать</button>
        </div>
      `;
      document.getElementById('lobbyStartShowBtn')?.addEventListener('click', () => {
        pendingAutoStart = true;
        restartShow();
      });
    }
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
    // After a reload in the middle of a contest the film waits for its end.
    if (!awaitingResume && (chroniclesMounted || !contestOnStage(snap))) mountChroniclesPlayer();
    if (!snap.embeddedGame?.groups) updateIframeVoteBadges(snap);
    return;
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
}

const SHOW_NAMES = { millionaire: 'Миллионер', pole_chudes: 'Поле чудес', chgk: 'ЧГК' };
function renderQuestionJumps() {
  document.getElementById('jumpQuestions').replaceChildren(...questionList.map(({ id, show, groups, lordFormat }, i) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'btn btn-sm';
    btn.id = `jumpR${i + 1}Btn`;
    btn.textContent = `${i + 1}. ${groups ? 'Группы' : lordFormat || SHOW_NAMES[show]}`;
    btn.addEventListener('click', () => jumpToQuestion(id));
    return btn;
  }));
}

// ---------- «Лорд делит на группы» ----------
// The count is over (snap.groups): the card shows who is with whom, and the film
// speaks about the groups in turn. The state outlives a reload of this page, so
// the talk goes on from the group it stopped at.
let groupsCard = null;
function syncGroups(doc) {
  if (groupsCard || !doc || pendingQuestion !== null || pendingSceneJump !== null) return; // the film may still be loading
  if (!doc.defaultView.__chroniclesApp) return; // the card takes the lord's picture and the pause from it
  const view = doc.querySelector('.chronicles-game');
  const game = currentSnapshot.embeddedGame;
  if (game?.groups && !game.resolvedOptionId && view?.dataset.phase === 'game_wait' && game.key === embeddedRunKey(doc, 'choices') &&
      groupsReady(currentSnapshot)) transport.hostAction('evaluate_embedded');
  const { groups } = currentSnapshot;
  if (!groups) return;
  if (view?.dataset.gameId === groups.gameId && ['game_intro', 'game_wait'].includes(view.dataset.phase)) void presentGroups(doc, view, groups);
  else if (Date.now() >= restoringFilmUntil) transport.hostAction('end_groups'); // the host has gone to another place of the film
}

async function presentGroups(doc, view, { gameId, options, members, late, current, shown }) {
  const names = new Map([['host', 'Ведущий'], ...currentSnapshot.players.map((p) => [p.id, p.name])]);
  const list = options.map((o) => ({ ...o, names: members[o.id].map((id) => names.get(id)).filter(Boolean) }));
  const order = list.filter((g) => g.names.length).map((g) => g.id);
  const parts = createCard(doc);
  const { card, stars } = parts;
  const film = doc.defaultView.__chroniclesApp;
  const drawing = drawGroups(parts, { groups: list, lordUrl: film.pictureUrl('image:ny.oscar_lord_medium') });
  const result = recordPoll(polls, { gameId, members, options });
  syncPortrait(doc);
  // Keep the host controls outside the audience's film iframe.
  const buttons = document.createElement('div');
  buttons.className = 'dock-group';
  buttons.id = 'groupPlaybackControls';
  document.getElementById('hostAdminBar').prepend(buttons);
  const button = (text, title, onclick) => Object.assign(buttons.appendChild(document.createElement('button')),
    { type:'button', textContent:text, title, onclick, className:'btn btn-sm' });
  if (late) {
    const count=document.createElement('span');
    count.textContent='Не успели выбрать: '+late;
    buttons.append(count);
  }
  const nextBtn = button('Следующая группа', 'Перейти дальше, не дослушивая Лорда', () => talk.next());
  const finishBtn = button('Закончить рубрику', 'Пропустить оставшиеся группы и вернуться к фильму', finish);

  const captions = doc.querySelector('.chronicles-captions');
  const subtitles = new MutationObserver(() => drawing.say(captions.textContent));
  let finished = false, timer, release;
  function finish() {
    if (finished) return;
    finished = true;
    release?.();
    talk.next(true);
  }
  function close() {
    clearInterval(watchdog);
    clearTimeout(timer);
    release?.();
    subtitles.disconnect();
    drawing.close();
    buttons.remove();
    stars.pause();
    card.remove();
    groupsCard = null;
    transport.hostAction('end_groups');
  }
  const runId = view.dataset.runId;
  // The host has gone to another scene, restarted the show or left it.
  const watchdog = setInterval(() => {
    if (!card.isConnected || view.dataset.runId !== runId || !['reaction', 'game_done'].includes(view.dataset.phase)) return close();
    drawing.pause(!film.isPlaying);
  }, 200);
  const talk = {
    runId,
    ids: current ? order.slice(order.indexOf(current)) : order,
    onGroup(id) {
      if (order.at(-1) === id) nextBtn.textContent = 'К итогу';
      return drawing.show(id);
    },
    onLine(id, nickname) {
      drawing.name(id, nickname);
      transport.hostAction('show_group', { id, nickname });
    },
    rest: () => drawing.rest(),
    async onEnd() {
      subtitles.disconnect();
      drawing.summary(awardText(gameId, result));
      if (!finished && hasAward(gameId, result)) playAwardApplause();
      if (!finished) {
        nextBtn.remove();
        finishBtn.textContent = 'Продолжить';
        finishBtn.title = 'Закрыть итоги и вернуться к фильму';
        await new Promise((resolve) => { release = resolve; timer = setTimeout(resolve, Math.max(8000, drawing.remaining())); });
      }
      finished = true;
      if (!groupsCard) return;
      close();
      if (gameId === filmQuestions().at(-1) && Object.keys(currentSnapshot.teamResults).length) await presentTotals();
    },
  };
  groupsCard = card;
  card.oncancel = (e) => { e.preventDefault(); finish(); };
  doc.body.append(card);
  card.showModal();
  void stars.play().catch(() => {});
  subtitles.observe(captions, { childList: true, characterData: true, subtree: true });
  for (const [id, nickname] of Object.entries(shown)) drawing.name(id, nickname);
  doc.dispatchEvent(new doc.defaultView.CustomEvent('chronicles-groups', { detail: talk }));
  if (!talk.next) { clearInterval(watchdog); drawing.close(); subtitles.disconnect(); card.remove(); groupsCard = null; } // the film was not ready, the next tick tries again
}
window.addEventListener('ny-close-vote', () => transport.hostAction('start_countdown'));

async function boot() {
  try {
    const resp = await fetch('data/prologue_manifest.json');
    manifest = await resp.json();
  } catch (err) {
    console.error('Failed to load prologue_manifest.json', err);
  }

  try {
    questionList = await (await fetch(FILM_QUESTIONS_URL, { cache: 'no-cache' })).json();
  } catch (err) {
    console.error('Failed to load the film questions', err);
  }
  renderQuestionJumps();

  const mode = await transport.init();
  if (mode !== 'peer') document.getElementById('copyPlayLinkBtn').disabled = false;
  if(mode !== 'peer') modeBadgeText.textContent = mode === 'live'
    ? 'LIVE-СЕРВЕР АКТИВЕН (30–50+ игроков в реальном времени)'
    : 'ЛОКАЛЬНЫЙ ДЕМО-РЕЖИМ (синхронизация между вкладками браузера)';

  if (transport.lastSnapshot) offerResume(transport.lastSnapshot);
  // The tab that ran the game was closed while this one waited: take its latest save.
  transport.onTakeover = () => {
    awaitingResume = true;
    for (const key of [transport.room.id, HOST_FILM_POS_KEY, HOST_FILM_SCORE_KEY, POLLS_KEY]) sessionStorage.removeItem(key);
    location.reload();
  };
  window.addEventListener('pagehide', saveFilmProgress);
  window.addEventListener('beforeunload', (event) => {
    if (awaitingResume || transport.room?.rival || !currentSnapshot || currentSnapshot.phase === 'lobby') return;
    event.preventDefault();
    event.returnValue = '';
  });
  const historyBtn = document.getElementById('historyBtn');
  historyBtn.hidden = !transport.room;
  historyBtn.addEventListener('click', () => showHistory(transport.room.state.history || []));
  transport.subscribe((snap) => {
    currentSnapshot = snap;
    renderSnapshot(snap);
  });

  // Topbar actions
  document.getElementById('muteBtn').addEventListener('click', () => setMute(!isMuted));
  document.getElementById('copyPlayLinkBtn').addEventListener('click', async () => {
    const playUrl = new URL('play.html', window.location.href);
    if (new URLSearchParams(location.search).get('room') === 'main') playUrl.searchParams.set('room','main');
    if (transport.roomName) playUrl.searchParams.set('room',transport.roomName);
    if (transport.apiBase) playUrl.searchParams.set('api', transport.apiBase);
    try {
      await navigator.clipboard.writeText(playUrl.href);
      const btn = document.getElementById('copyPlayLinkBtn');
      const label = btn.querySelector('.btn-label') || btn;
      const prev = label.textContent;
      label.textContent = 'Ссылка скопирована';
      setTimeout(() => { label.textContent = prev; }, 1800);
    } catch {
      window.prompt('Скопируйте ссылку для участников:', playUrl.href);
    }
  });

  const openPlayLink = document.getElementById('openPlayerTabLink');
  if (new URLSearchParams(location.search).get('room') === 'main') openPlayLink.href = 'play.html?room=main';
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

}

boot();

import {lines,recordDecision} from './shared/verdict.mjs?v=ny51';
window.addEventListener('ny-verdict',({detail})=>{
  const result=recordDecision(detail,currentSnapshot);
  const teams=recordTeams(detail,currentSnapshot);
  if(teams)transport.hostAction('save_team_result',teams);
  if(result)detail.show=async()=>{
    await presentVerdict(result,detail.muted);
    if(!teams)return;
    await presentScore(teams.score);
    if(detail.round.game.id===filmQuestions().at(-1))await presentTotals();
  };
});
// «Дать правильный ответ»: the film has answered itself, without the lord's verdict.
window.addEventListener('ny-solved',({detail})=>{
  const teams=currentSnapshot?.embeddedGame&&recordTeams(detail,currentSnapshot);
  if(teams)transport.hostAction('save_team_result',teams);
});
const HEADING_CSS='margin:0;color:#ff9058;text-transform:uppercase;letter-spacing:.13em;font:bold .96em monospace;text-shadow:0 0 18px #ff5e1aaa';
const ACTION_CSS='border:1.5px solid rgba(255,218,140,.72);border-radius:40px;background:linear-gradient(175deg,#ffba18,#ff6200);color:#ffffff;cursor:pointer;font-family:system-ui,-apple-system,Segoe UI,Arial,sans-serif;font-weight:600;font-size:.66em;padding:.55em 1.5em;box-shadow:inset 0 1px 2px rgba(255,255,255,.5),0 6px 24px rgba(255,116,0,.45);text-shadow:0 1px 2px rgba(0,0,0,.28)';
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
    return {card,stars,stage,add};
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
const teamSum=(team,field)=>Object.values(currentSnapshot.teamResults).reduce((n,score)=>n+(score[team]?.[field]||0),0);
// Without teams the company has one score: the questions of the film answered right.
const commonScore=()=>(chroniclesEmbed.querySelector('iframe')?.contentDocument?.documentElement.dataset.teamScore??0)+' из '+scoredQuestions();
const BIG_CSS='font-size:2em;line-height:1.15;font-weight:bold;max-width:92%;color:#58ffe8';
function presentScore(score){
  if(score.length===NO_TEAMS)return presentTeamCard('Итог вопроса',add=>{
    add('div','Верно ответили '+score[0].correct+' из '+score[0].total,BIG_CSS);
    add('div','Общий счёт: '+commonScore(),'color:#bcfff5');
  },8000);
  const totals=teamTotals(currentSnapshot.teamResults,score.length);
  return presentTeamCard('Счёт команд',add=>addTeamTable(add,['','этот вопрос','очки','всего'],
    score.map((t,team)=>({team,cells:[teamShare(t),'+'+t.points,String(totals[team])]}))),8000);
}
function presentTotals(){
  const {teamResults,teamCount}=currentSnapshot;
  if(teamCount===NO_TEAMS)return presentTeamCard('Общий счёт',add=>{
    add('div',commonScore(),BIG_CSS);
    add('div','Верных ответов за всю игру: '+teamSum(0,'correct')+' из '+teamSum(0,'total'),'color:#bcfff5');
  });
  const totals=teamTotals(teamResults,teamCount);
  const best=winners(teamResults,teamCount);
  return presentTeamCard('Итоги команд',add=>{
    add('div',best.length>1?'Ничья! Победили:':'Победили:','color:#bcfff5');
    const names=add('div','','font-size:2em;line-height:1.15;font-weight:bold;max-width:92%');
    best.forEach((team,i)=>{
      const name=names.ownerDocument.createElement('span');
      name.textContent=TEAMS[team].name;name.style.color=TEAMS[team].color;
      names.append(i?(i===best.length-1?' и ':', '):'',name);
    });
    addTeamTable(add,['','за всю игру','очки'],totals.map((_,team)=>team).sort((a,b)=>totals[b]-totals[a])
      .map(team=>({team,cells:[teamShare({correct:teamSum(team,'correct'),total:teamSum(team,'total')}),String(totals[team])]})));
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
