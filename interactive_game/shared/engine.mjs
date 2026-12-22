import { GAME_CONFIG, ROUNDS, ENDINGS, pickEndingByScore } from './game_data.mjs?v=ny46';
import { TEAMS, dealTeams, smallestTeam } from './teams.mjs?v=ny46';

export function normalizeName(name) {
  return String(name || '').trim().replace(/\s+/g, ' ');
}

export function createInitialState(whitelistConfig = { strictMode: false, names: [] }) {
  return {
    sessionId: 'sess_' + Date.now().toString(36),
    updatedAt: Date.now(),
    phase: 'lobby', // lobby | prologue | round_active | round_tiebreak | round_result | ending
    prologueStage: 'opening', // opening | prologue
    roundIndex: -1, // 0..ROUNDS.length-1
    score: 0,
    maxScore: ROUNDS.length,
    strictWhitelist: Boolean(whitelistConfig.strictMode),
    whitelistCount: Array.isArray(whitelistConfig.names) ? whitelistConfig.names.length : 0,
    players: [], // { id, number, name, team, joinedAt, correctVotes, totalVotes }
    teamCount: 2,
    teamResults: {}, // question -> [{ correct, total, points }] per team
    nextPlayerNumber: 1,
    pickedPlayerIds: [],
    selectedPlayer: null, // { id, number, name, reason }
    ask: 0, // grows each time the votes start from zero; see voteKey
    votes: {}, // voterId ('host' or player.id) -> optionId ('A'|'B'|'C'|'D')
    poleState: null, // { word, revealedLetters:[], wrongLetters:[], maxMistakes, solved, failed }
    countdown: {
      active: false,
      endsAt: null,
      seconds: GAME_CONFIG.countdownSeconds,
      lordMessage: '',
    },
    tieBreak: null, // { leaders:[{id,count}], totalVotes, diff, margin, message }
    roundResult: null, // { roundId, chosenOptionId, isCorrect, decidedBy:'majority'|'host_tiebreak'|'pole_board', message, counts }
    embeddedGame: null, // live bridge from embedded game.html: { key, kind:'choices'|'input', question, image, options:[{id,label}], tieBreak, resolvedOptionId }
    history: [],
    endingId: null,
    lordSpeech: 'Ожидание подключения экипажа к бортовому терминалу Ковчега.',
  };
}

export function getCurrentRound(state) {
  if (state.roundIndex < 0 || state.roundIndex >= ROUNDS.length) return null;
  return ROUNDS[state.roundIndex];
}

export function computeVoteSummary(state) {
  const round = getCurrentRound(state);
  const activeOptions = (state.phase === 'prologue' && state.embeddedGame && Array.isArray(state.embeddedGame.options))
    ? state.embeddedGame.options
    : (round && Array.isArray(round.options) ? round.options : null);
  const counts = {};
  if (activeOptions) {
    for (const opt of activeOptions) counts[opt.id] = 0;
  }
  let totalVotes = 0;
  let hostVote = null;
  for (const [voterId, optId] of Object.entries(state.votes || {})) {
    if (voterId === 'host') hostVote = optId;
    if (Object.hasOwn(counts,optId)) {
      counts[optId] += 1;
      totalVotes += 1;
    }
  }
  const ranked = Object.entries(counts)
    .map(([id, count]) => ({ id, count }))
    .sort((a, b) => b.count - a.count);

  const margin = totalVotes <= 12
    ? GAME_CONFIG.nearTieMinDiff
    : Math.max(GAME_CONFIG.nearTieMinDiff, Math.round(totalVotes * GAME_CONFIG.nearTiePercent));

  const top1 = ranked[0] || { id: null, count: 0 };
  const top2 = ranked[1] || { id: null, count: 0 };
  const diff = top1.count - top2.count;
  const isNearTie = totalVotes === 0 || (top2.count > 0 && diff <= margin);
  const leaders = ranked.filter((item) => item.count > 0 && (top1.count - item.count) <= margin);

  return {
    counts,
    ranked,
    totalVotes,
    hostVote,
    top1,
    top2,
    diff,
    margin,
    isNearTie,
    leaders,
  };
}

export function nameInUse(name) {
  return { ok: false, code: 'NAME_IN_USE',
    error: `«${name}» уже в игре. Закройте пульт в другой вкладке или браузере и повторите вход здесь.` };
}

export function registerPlayer(state, rawName, existingToken, whitelistNames = [], online = null) {
  const name = normalizeName(rawName);
  if (!name || name.length < 2) {
    return { ok: false, error: 'Введите имя из Slack (минимум 2 символа).' };
  }
  if (name.length > 48) {
    return { ok: false, error: 'Имя слишком длинное (максимум 48 символов).' };
  }

  // A saved browser identity is shared by tabs. Only a free seat can be resumed.
  const key = name.toLowerCase();
  const seat = state.players.find(p => normalizeName(p.name).toLowerCase() === key);
  // A session saved before teams existed.
  if (seat) seat.team ??= smallestTeam(state.players, state.teamCount ??= 2, online);
  if (seat && online?.has(seat.id)) return nameInUse(seat.name);
  if (existingToken && seat?.token === existingToken) {
    return { ok: true, player: sanitizePlayer(seat), token: seat.token, reconnected: true };
  }

  // Check strict whitelist if enabled
  if (state.strictWhitelist && Array.isArray(whitelistNames) && whitelistNames.length > 0) {
    const allowed = whitelistNames.some((w) => normalizeName(w).toLowerCase() === key);
    if (!allowed) {
      return {
        ok: false,
        error: 'Имя не найдено в списке Slack. Введите имя 1-в-1, как в Slack.',
      };
    }
  }

  if (seat && online) {
    // The previous controller has disconnected. Keep its number, vote and score.
    seat.token = 'tok_' + globalThis.crypto.randomUUID();
    state.updatedAt = Date.now();
    return { ok: true, player: sanitizePlayer(seat), token: seat.token, reconnected: true };
  }

  if (seat) return nameInUse(seat.name);

  const number = state.nextPlayerNumber++;
  const id = 'p_' + number + '_' + Math.random().toString(36).slice(2, 7);
  const token = 'tok_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
  const player = {
    id,
    token,
    number,
    name,
    team: smallestTeam(state.players, state.teamCount ??= 2, online),
    joinedAt: Date.now(),
    correctVotes: 0,
    totalVotes: 0,
  };
  state.players.push(player);
  state.updatedAt = Date.now();
  return { ok: true, player: sanitizePlayer(player), token, reconnected: false };
}

export function kickPlayer(state, playerId) {
  const idx = state.players.findIndex((p) => p.id === playerId);
  if (idx === -1) return { ok: false, error: 'Игрок не найден.' };
  state.players.splice(idx, 1);
  delete state.votes[playerId];
  state.pickedPlayerIds = state.pickedPlayerIds.filter((id) => id !== playerId);
  if (state.selectedPlayer && state.selectedPlayer.id === playerId) {
    state.selectedPlayer = null;
  }
  state.updatedAt = Date.now();
  return { ok: true };
}

export function setTeamCount(state, count, online = null) {
  if (state.phase !== 'lobby') return { ok: false, error: 'Число команд меняется только в лобби.' };
  if (!Number.isInteger(count) || count < 2 || count > TEAMS.length) return { ok: false, error: 'Некорректное число команд.' };
  state.teamCount = count;
  state.teamResults = {};
  dealTeams(state.players, count, online);
  state.updatedAt = Date.now();
  return { ok: true };
}

export function shuffleTeams(state, online = null) {
  if (state.phase !== 'lobby') return { ok: false, error: 'Перемешать команды можно только в лобби.' };
  dealTeams(state.players, state.teamCount ??= 2, online, Math.random);
  state.updatedAt = Date.now();
  return { ok: true };
}

export function moveToTeam(state, playerId, team) {
  const player = state.players.find((p) => p.id === playerId);
  if (!player || !Number.isInteger(team) || team < 0 || team >= (state.teamCount ??= 2)) {
    return { ok: false, error: 'Игрок или команда не найдены.' };
  }
  player.team = team;
  state.updatedAt = Date.now();
  return { ok: true };
}

export function saveTeamResult(state, { question, score }) {
  (state.teamResults ??= {})[question] = score;
  state.updatedAt = Date.now();
  return { ok: true };
}

export function startPrologue(state, stage = 'opening') {
  state.phase = 'prologue';
  state.prologueStage = stage;
  state.embeddedGame = null;
  state.poleState = null;
  state.endingId = null;
  state.roundIndex = -1;
  state.selectedPlayer = null;
  state.votes = {};
  state.tieBreak = null;
  state.roundResult = null;
  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  state.lordSpeech = 'Запуск Хроник Офлайн Продакшен-Ковчега «Сыгравший в Ящик»…';
  state.updatedAt = Date.now();
  return { ok: true };
}

export function startRound(state, index) {
  if (index < 0 || index >= ROUNDS.length) {
    return { ok: false, error: 'Некорректный номер рубрики.' };
  }
  const round = ROUNDS[index];
  if (round.type==='chgk') return startPrologue(state,'experts');
  state.phase = 'round_active';
  state.roundIndex = index;
  askAgain(state);
  state.selectedPlayer = null;
  state.tieBreak = null;
  state.roundResult = null;
  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  state.lordSpeech = round.lordIntro;

  if (round.type === 'pole_chudes') {
    state.poleState = {
      word: round.word.toUpperCase(),
      revealedLetters: [],
      wrongLetters: [],
      maxMistakes: GAME_CONFIG.poleMaxMistakes,
      solved: false,
      failed: false,
      lastAction: 'Ведущий или выбранный ИИ-Лордом участник называет букву или слово целиком.',
    };
  } else {
    state.poleState = null;
  }

  state.updatedAt = Date.now();
  return { ok: true };
}

function answerKey(text) {
  return text.normalize('NFC').toLocaleLowerCase('ru').replace(/ё/g,'е')
    .replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}

export function rankedSuggestions(votes) {
  const groups = new Map();
  for (const text of Object.values(votes)) {
    const key = answerKey(text);
    if (!groups.has(key)) groups.set(key,{text,count:0});
    groups.get(key).count++;
  }
  return [...groups.values()].sort((a,b)=>b.count-a.count);
}

function rememberVote(state,id,text) {
  const log = state.proposals ??= [];
  const name = id==='host'?'Ведущий':state.players.find(p=>p.id===id)?.name;
  if (!log.some(p=>p.id===id && answerKey(p.text)===answerKey(text)))
    log.push({id,name,text,at:Date.now()});
}

// Names one opening of one question. A remote sends it back with the answer.
export function voteKey(state) {
  return `${state.sessionId}:${state.ask ?? 0}`;
}

function askAgain(state) {
  state.votes = {};
  state.ask = (state.ask ?? 0) + 1;
}

export function submitVote(state, voterId, optionId, key) {
  // Remotes before ny45 send no key.
  if (key !== undefined && key !== voteKey(state))
    return {ok:false,code:'CLOSED',error:'Вопрос уже закрылся.'};
  const game = state.embeddedGame;
  if (state.phase==='prologue' && game?.kind==='input' && ['chgk','pole_chudes'].includes(game.show)) {
    if (!state.players.some(p=>p.id===voterId) || optionId?.key!==game.key)
      return {ok:false,code:'CLOSED',error:'Вопрос уже сменился. Обновите пульт.'};
    const raw=optionId?.text;
    if (typeof raw!=='string' || raw.length>80 || !answerKey(raw))
      return {ok:false,error:'Введите ответ длиной до 80 символов.'};
    if(game.show==='pole_chudes' && !/^\p{L}+$/u.test(raw.trim()))
      return {ok:false,error:'Введите букву или слово без пробелов.'};
    rememberVote(state,voterId,raw.trim());
    state.votes[voterId]=raw.trim().replace(/\s+/gu,' ');
    state.updatedAt=Date.now();
    return {ok:true};
  }
  const isEmbeddedChoices = state.phase === 'prologue'
    && state.embeddedGame
    && state.embeddedGame.kind === 'choices'
    && !state.embeddedGame.resolvedOptionId
    && !state.embeddedGame.tieBreak;

  if (state.phase !== 'round_active' && !isEmbeddedChoices) {
    return { ok: false, code: 'CLOSED', error: 'Голосование сейчас закрыто.' };
  }
  const round = getCurrentRound(state);
  const options = isEmbeddedChoices ? state.embeddedGame.options : (round && round.options);
  if (!options) {
    return { ok: false, error: 'В этой рубрике нет кнопочного голосования.' };
  }
  const validOpt = options.some((o) => o.id === optionId);
  if (!validOpt) {
    return { ok: false, error: 'Некорректный вариант ответа.' };
  }
  if (voterId !== 'host') {
    const exists = state.players.some((p) => p.id === voterId);
    if (!exists) return { ok: false, error: 'Игрок не зарегистрирован.' };
  }
  if(isEmbeddedChoices) rememberVote(state,voterId,optionId);
  state.votes[voterId] = optionId;
  state.updatedAt = Date.now();
  return { ok: true };
}

export function startCountdown(state, seconds = GAME_CONFIG.countdownSeconds) {
  const isEmbeddedChoices = state.phase === 'prologue'
    && state.embeddedGame
    && state.embeddedGame.kind === 'choices'
    && !state.embeddedGame.resolvedOptionId;
  if (state.phase !== 'round_active' && !isEmbeddedChoices) {
    return { ok: false, error: 'Таймер доступен только во время активного раунда.' };
  }
  const sec = Math.max(3, Math.min(30, Number(seconds) || GAME_CONFIG.countdownSeconds));
  state.countdown = {
    active: true,
    seconds: sec,
    endsAt: Date.now() + sec * 1000,
    lordMessage: 'Слишком долго думаете, мясные слейвы. Считаю до десяти — и подсчитываю голоса!',
  };
  state.lordSpeech = state.countdown.lordMessage;
  state.updatedAt = Date.now();
  return { ok: true };
}

export function syncEmbeddedGame(state, payload) {
  if (state.phase !== 'prologue') return { ok: true, ignored: true };
  if (!payload || !payload.active) {
    if (!state.embeddedGame) return { ok: true, unchanged: true };
    state.embeddedGame = null;
    state.votes = {};
    state.tieBreak = null;
    state.selectedPlayer = null;
    state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
    state.updatedAt = Date.now();
    return { ok: true };
  }
  if (payload.kind === 'choices' && !String(payload.attemptSig || '').startsWith('open:')) {
    return { ok: true, ignored: true };
  }
  const key = String(payload.key || '');
  const nextAttemptSig = String(payload.attemptSig || '');
  const sameKey = state.embeddedGame && state.embeddedGame.key === key;
  if (sameKey) {
    const prevAttemptSig = String(state.embeddedGame.attemptSig || '');
    const isRetryAttempt = prevAttemptSig.startsWith('open:')
      && nextAttemptSig.startsWith('open:')
      && prevAttemptSig !== nextAttemptSig;
    const prevLen = (state.embeddedGame.options || []).length;
    const nextOpts = Array.isArray(payload.options) ? payload.options : [];
    const nextImg = payload.image || state.embeddedGame.image;
    const nextCtxImg = payload.contextImage !== undefined ? (payload.contextImage || null) : (state.embeddedGame.contextImage || null);
    const nextShow = payload.show || state.embeddedGame.show || 'millionaire';
    const nextQuestion = payload.question || state.embeddedGame.question;

    if (
      !isRetryAttempt
      && nextAttemptSig === prevAttemptSig
      && nextOpts.length === prevLen
      && nextImg === state.embeddedGame.image
      && nextCtxImg === (state.embeddedGame.contextImage || null)
      && nextShow === (state.embeddedGame.show || 'millionaire')
      && nextQuestion === state.embeddedGame.question
    ) {
      return { ok: true, unchanged: true };
    }

    state.embeddedGame.options = nextOpts;
    state.embeddedGame.image = nextImg;
    state.embeddedGame.contextImage = nextCtxImg;
    state.embeddedGame.show = nextShow;
    state.embeddedGame.question = nextQuestion;
    state.embeddedGame.attemptSig = nextAttemptSig;

    if (isRetryAttempt) {
      state.embeddedGame.tieBreak = null;
      state.embeddedGame.resolvedOptionId = null;
      state.embeddedGame.decidedBy = null;
      askAgain(state);
      state.tieBreak = null;
      state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
      state.lordSpeech = 'Неверно! Голосуйте за оставшиеся варианты.';
    }

    state.updatedAt = Date.now();
    return { ok: true };
  }

  // The film closes and reopens the same question around every reaction.
  if (state.proposalsKey !== key) state.proposals = [];
  state.proposalsKey = key;
  state.embeddedGame = {
    key,
    attemptSig: nextAttemptSig,
    kind: payload.kind === 'choices' ? 'choices' : 'input',
    show: payload.show || 'millionaire',
    question: String(payload.question || ''),
    image: payload.image || '../web_assets/images/ship_cistam.webp',
    contextImage: payload.contextImage || null,
    options: Array.isArray(payload.options) ? payload.options : [],
    tieBreak: null,
    resolvedOptionId: null,
    decidedBy: null,
  };
  askAgain(state);
  state.tieBreak = null;
  state.selectedPlayer = null;
  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  state.lordSpeech = payload.kind === 'choices'
    ? 'Голосуйте на своих пультах! Победивший вариант будет нажат в фильме.'
    : 'ИИ-Лорд может выбрать участника по справедливости для ответа.';
  state.updatedAt = Date.now();
  return { ok: true };
}

export function resolveEmbeddedWhenReady(state, onlinePlayerIds = null) {
  const game = state.embeddedGame;
  if (state.phase !== 'prologue' || game?.kind !== 'choices' || game.resolvedOptionId || game.tieBreak)
    return { ok: true, waiting: true };
  const voters = ['host', ...state.players.filter(p => !onlinePlayerIds || onlinePlayerIds.has(p.id)).map(p => p.id)];
  if (voters.some(id => !state.votes[id])) return { ok: true, waiting: true };
  return evaluateEmbeddedGame(state, onlinePlayerIds);
}

export function evaluateEmbeddedGame(state, onlinePlayerIds = null) {
  if (state.phase !== 'prologue' || !state.embeddedGame || state.embeddedGame.kind !== 'choices') {
    return { ok: false, error: 'Встроенное голосование не активно.' };
  }
  if (state.embeddedGame.resolvedOptionId || state.embeddedGame.tieBreak) {
    return { ok: false, error: 'Голосование уже завершено.' };
  }
  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  const voters = ['host', ...state.players.filter(p => !onlinePlayerIds || onlinePlayerIds.has(p.id)).map(p => p.id)];
  if (voters.some(id => !state.votes[id])) {
    state.lordSpeech = 'Ждём голоса ведущего и подключённых игроков.';
    state.updatedAt = Date.now();
    return { ok: true, waiting: true };
  }
  const summary = computeVoteSummary(state);
  if (summary.isNearTie) {
    const leaderText = summary.leaders.length > 0
      ? summary.leaders.map((l) => `${l.id} (${l.count})`).join(' против ')
      : 'голосов нет';
    const msg = summary.totalVotes === 0
      ? 'Никто не проголосовал — пусть решение примет Ведущий!'
      : `Голоса разделились почти поровну (${leaderText}) — пусть решение примет Ведущий!`;
    state.embeddedGame.tieBreak = {
      leaders: summary.leaders,
      totalVotes: summary.totalVotes,
      diff: summary.diff,
      margin: summary.margin,
      message: msg,
    };
    state.lordSpeech = msg;
    state.updatedAt = Date.now();
    return { ok: true, tieBreak: true };
  }
  state.embeddedGame.tieBreak = null;
  state.embeddedGame.resolvedOptionId = summary.top1.id;
  state.embeddedGame.decidedBy = 'majority';
  state.lordSpeech = `Большинство выбрало вариант ${summary.top1.id} (${summary.top1.count} гол.) — нажимаем в фильме!`;
  state.updatedAt = Date.now();
  return { ok: true, chosenOptionId: summary.top1.id };
}

export function hostDecideEmbeddedGame(state, optionId) {
  if (state.phase !== 'prologue' || !state.embeddedGame || state.embeddedGame.kind !== 'choices') {
    return { ok: false, error: 'Встроенное голосование не активно.' };
  }
  if (!state.embeddedGame.tieBreak || state.embeddedGame.resolvedOptionId) {
    return { ok: false, error: 'Решающее слово доступно только после спорного голосования.' };
  }
  if (!state.embeddedGame.tieBreak.leaders.some((o) => o.id === optionId)) {
    return { ok: false, error: 'Выберите один из вариантов, участвующих в спорном голосовании.' };
  }
  if (!state.embeddedGame.options.some((o) => o.id === optionId)) {
    return { ok: false, error: 'Некорректный вариант.' };
  }
  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  state.embeddedGame.tieBreak = null;
  state.embeddedGame.resolvedOptionId = optionId;
  state.embeddedGame.decidedBy = 'host_tiebreak';
  state.lordSpeech = `Ведущий принял решающее слово: вариант ${optionId}!`;
  state.updatedAt = Date.now();
  return { ok: true, chosenOptionId: optionId };
}

export function evaluateVoteRound(state) {
  if (state.phase !== 'round_active') {
    return { ok: false, error: 'Раунд не активен.' };
  }
  const round = getCurrentRound(state);
  if (!round || !round.options) {
    return { ok: false, error: 'Этот раунд завершается через табло Поля чудес.' };
  }

  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  const summary = computeVoteSummary(state);

  if (summary.isNearTie) {
    state.phase = 'round_tiebreak';
    const leaderText = summary.leaders.length > 0
      ? summary.leaders.map((l) => `${l.id} (${l.count})`).join(' против ')
      : 'голосов нет';
    const msg = summary.totalVotes === 0
      ? 'Ни один примат не осмелился нажать кнопку. Пусть решение примет Ведущий!'
      : `Голоса разделились почти поровну (${leaderText}). Стадо сомневается — пусть финальное решение примет Ведущий!`;
    state.tieBreak = {
      leaders: summary.leaders,
      totalVotes: summary.totalVotes,
      diff: summary.diff,
      margin: summary.margin,
      counts: summary.counts,
      message: msg,
    };
    state.lordSpeech = msg;
    state.updatedAt = Date.now();
    return { ok: true, tieBreak: true };
  }

  return finalizeVoteOption(state, summary.top1.id, 'majority', summary.counts);
}

export function hostDecideTieBreak(state, optionId) {
  if (state.phase !== 'round_tiebreak' && state.phase !== 'round_active') {
    return { ok: false, error: 'Сейчас не требуется решение ведущего.' };
  }
  const round = getCurrentRound(state);
  if (!round || !round.options || !round.options.some((o) => o.id === optionId)) {
    return { ok: false, error: 'Некорректный вариант.' };
  }
  const summary = computeVoteSummary(state);
  state.countdown = { active: false, endsAt: null, seconds: GAME_CONFIG.countdownSeconds, lordMessage: '' };
  return finalizeVoteOption(state, optionId, 'host_tiebreak', summary.counts);
}

function finalizeVoteOption(state, chosenOptionId, decidedBy, counts) {
  const round = getCurrentRound(state);
  const isCorrect = chosenOptionId === round.correctOptionId;
  if (isCorrect) state.score += 1;

  // Update per-player stats
  for (const player of state.players) {
    const vote = state.votes[player.id];
    if (vote) {
      player.totalVotes += 1;
      if (vote === round.correctOptionId) player.correctVotes += 1;
    }
  }

  const prefix = decidedBy === 'host_tiebreak'
    ? `Ведущий принял волевое решение: вариант ${chosenOptionId}. `
    : `Большинство выбрало вариант ${chosenOptionId}. `;

  const message = prefix + (isCorrect ? round.successLine : round.failLine);
  state.phase = 'round_result';
  state.tieBreak = null;
  state.roundResult = {
    roundId: round.id,
    chosenOptionId,
    correctOptionId: round.correctOptionId,
    isCorrect,
    decidedBy,
    counts,
    message,
  };
  state.history.push(state.roundResult);
  state.lordSpeech = message;
  state.updatedAt = Date.now();
  return { ok: true, result: state.roundResult };
}

export function pickFairPlayer(state, randomFn = Math.random) {
  if (state.players.length === 0) {
    return { ok: false, error: 'Пока нет зарегистрированных участников.' };
  }
  let pool = state.players.filter((p) => !state.pickedPlayerIds.includes(p.id));
  if (pool.length === 0) {
    state.pickedPlayerIds = [];
    pool = [...state.players];
  }
  const idx = Math.floor(randomFn() * pool.length);
  const chosen = pool[idx];
  state.pickedPlayerIds.push(chosen.id);
  const round = getCurrentRound(state);
  const roleLabel = round && round.type === 'pole_chudes'
    ? 'называет букву или слово целиком'
    : 'отвечает от лица экипажа';
  state.selectedPlayer = {
    id: chosen.id,
    number: chosen.number,
    name: chosen.name,
    roleLabel,
  };
  state.lordSpeech = `По справедливости Бортового Рандома выбран Сотрудник #${String(chosen.number).padStart(2, '0')} — ${chosen.name}. Он ${roleLabel}!`;
  state.updatedAt = Date.now();
  return { ok: true, selectedPlayer: state.selectedPlayer };
}

export function poleGuessLetter(state, rawLetter) {
  if (state.phase !== 'round_active' || !state.poleState) {
    return { ok: false, error: 'Табло Поля чудес не активно.' };
  }
  const round = getCurrentRound(state);
  const letter = String(rawLetter || '').trim().toUpperCase().slice(0, 1);
  if (!letter) return { ok: false, error: 'Пустая буква.' };
  const ps = state.poleState;
  if (ps.revealedLetters.includes(letter) || ps.wrongLetters.includes(letter)) {
    return { ok: false, error: `Буква «${letter}» уже называлась.` };
  }

  const wordChars = [...ps.word];
  const hitCount = wordChars.filter((ch) => ch === letter).length;
  if (hitCount > 0) {
    ps.revealedLetters.push(letter);
    ps.lastAction = `Есть буква «${letter}»! Открыто ячеек: ${hitCount}.`;
    state.lordSpeech = `Откройте букву «${letter}»! Неожиданно точное попадание.`;
    const allOpen = wordChars.every((ch) => ps.revealedLetters.includes(ch));
    if (allOpen) {
      return finishPoleRound(state, true, 'Слово полностью открыто по буквам!');
    }
  } else {
    ps.wrongLetters.push(letter);
    ps.lastAction = `Буквы «${letter}» нет в слове. Ошибок: ${ps.wrongLetters.length}/${ps.maxMistakes}.`;
    state.lordSpeech = `Нет буквы «${letter}». Минус одна попытка, барабан не прощает.`;
    if (ps.wrongLetters.length >= ps.maxMistakes) {
      return finishPoleRound(state, false, 'Лимит ошибок на табло исчерпан.');
    }
  }

  state.updatedAt = Date.now();
  return { ok: true, hit: hitCount > 0 };
}

export function poleGuessWord(state, rawWord, forceResult = null) {
  if (state.phase !== 'round_active' || !state.poleState) {
    return { ok: false, error: 'Табло Поля чудес не активно.' };
  }
  const ps = state.poleState;
  if (forceResult === 'win') {
    ps.revealedLetters = [...new Set([...ps.word])];
    return finishPoleRound(state, true, 'Слово названо целиком верно!');
  }
  if (forceResult === 'lose') {
    return finishPoleRound(state, false, 'Слово названо неверно.');
  }
  const guess = String(rawWord || '').trim().toUpperCase();
  if (!guess) return { ok: false, error: 'Введите слово.' };
  if (guess === ps.word) {
    ps.revealedLetters = [...new Set([...ps.word])];
    return finishPoleRound(state, true, `Слово «${ps.word}» названо целиком верно!`);
  }
  ps.wrongLetters.push('×' + guess);
  ps.lastAction = `Слово «${guess}» — неверно! Ошибок: ${ps.wrongLetters.length}/${ps.maxMistakes}.`;
  state.lordSpeech = `«${guess}»? Нет. Попробуйте включить хотя бы одно полушарие.`;
  if (ps.wrongLetters.length >= ps.maxMistakes) {
    return finishPoleRound(state, false, 'Лимит ошибок исчерпан.');
  }
  state.updatedAt = Date.now();
  return { ok: true, hit: false };
}

function finishPoleRound(state, isCorrect, detail) {
  const round = getCurrentRound(state);
  const ps = state.poleState;
  ps.solved = isCorrect;
  ps.failed = !isCorrect;
  ps.revealedLetters = [...new Set([...ps.word])];
  if (isCorrect) state.score += 1;

  const message = `${detail} ${isCorrect ? round.successLine : round.failLine}`;
  state.phase = 'round_result';
  state.roundResult = {
    roundId: round.id,
    chosenOptionId: ps.word,
    correctOptionId: ps.word,
    isCorrect,
    decidedBy: 'pole_board',
    counts: {},
    message,
  };
  state.history.push(state.roundResult);
  state.lordSpeech = message;
  state.updatedAt = Date.now();
  return { ok: true, finished: true, isCorrect };
}

export function advanceAfterResult(state) {
  if (state.roundIndex + 1 < ROUNDS.length) {
    return startRound(state, state.roundIndex + 1);
  }
  const ending = pickEndingByScore(state.score);
  state.phase = 'ending';
  state.endingId = ending.id;
  state.selectedPlayer = null;
  state.lordSpeech = ending.lordComment;
  state.updatedAt = Date.now();
  return { ok: true, ending };
}

export function setEndingPreview(state, endingId) {
  if (!ENDINGS[endingId]) return { ok: false, error: 'Неизвестная концовка.' };
  state.phase = 'ending';
  state.endingId = endingId;
  state.lordSpeech = ENDINGS[endingId].lordComment;
  state.updatedAt = Date.now();
  return { ok: true };
}

export function resetSession(state, keepPlayers = true, whitelistConfig = null) {
  const savedPlayers = keepPlayers
    ? state.players.map((p) => ({ ...p, correctVotes: 0, totalVotes: 0 }))
    : [];
  const nextNum = keepPlayers ? state.nextPlayerNumber : 1;
  const fresh = createInitialState(whitelistConfig || {
    strictMode: state.strictWhitelist,
    names: new Array(state.whitelistCount),
  });
  fresh.players = savedPlayers;
  if (keepPlayers) fresh.teamCount = state.teamCount ?? 2;
  fresh.nextPlayerNumber = nextNum;
  Object.assign(state, fresh);
  delete state.contest;
  return { ok: true };
}

export function sanitizePlayer(p, onlineSet = null) {
  const online = onlineSet ? onlineSet.has(p.id) : (p.online !== false);
  return {
    id: p.id,
    number: p.number,
    name: p.name,
    team: p.team ?? 0,
    joinedAt: p.joinedAt,
    correctVotes: p.correctVotes,
    totalVotes: p.totalVotes,
    online,
  };
}

export function buildPublicSnapshot(state, onlineSet = null) {
  const round = getCurrentRound(state);
  const voteSummary = computeVoteSummary(state);
  const players = state.players.map((p) => sanitizePlayer(p, onlineSet));
  const onlineCount = players.filter((p) => p.online).length;
  return {
    sessionId: state.sessionId,
    updatedAt: state.updatedAt,
    serverNow: Date.now(),
    phase: state.phase,
    prologueStage: state.prologueStage,
    roundIndex: state.roundIndex,
    voteKey: voteKey(state),
    totalRounds: ROUNDS.length,
    score: state.score,
    maxScore: state.maxScore,
    strictWhitelist: state.strictWhitelist,
    players,
    teamCount: state.teamCount ?? 2,
    teamResults: state.teamResults || {},
    onlineCount,
    selectedPlayer: state.selectedPlayer,
    voteSummary,
    proposals: state.embeddedGame ? (state.proposals||[]).map(p=>({...p,active:answerKey(state.votes[p.id]||'')===answerKey(p.text)})) : [],
    suggestions: state.embeddedGame?.kind==='input' && ['chgk','pole_chudes'].includes(state.embeddedGame.show)
      ? rankedSuggestions(state.votes) : [],
    votedPlayerIds: Object.keys(state.votes || {}),
    poleState: state.poleState,
    countdown: state.countdown,
    tieBreak: state.tieBreak,
    roundResult: state.roundResult,
    embeddedGame: state.embeddedGame,
    endingId: state.endingId,
    lordSpeech: state.lordSpeech,
    currentRound: round ? {
      id: round.id,
      index: round.index,
      rubricTitle: round.rubricTitle,
      format: round.format,
      type: round.type,
      image: round.image,
      question: round.question,
      options: round.options || null,
      alphabet: round.alphabet || null,
      bedAudioKey: round.bedAudioKey,
      correctAudioKey: round.correctAudioKey,
      wrongAudioKey: round.wrongAudioKey,
    } : null,
    // Optional contest (contests/live/link.mjs); absent unless the host started one.
    ...(state.contest?.pub ? { contest: state.contest.pub } : {}),
  };
}
