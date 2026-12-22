// The player's answer to the current question, without any DOM.
//
//   status   sending → accepted      the host has confirmed the answer
//            waiting                 no link: the answer is kept and sent again
//            closed                  the question closed before the answer arrived
//            rejected                the host refused it; `error` says why
//
// Sending the same answer twice is safe: the host keeps one answer per player
// and checks the question key, so a late answer never reaches the next question.

const RETRY_MS = 2000;
const NOTICE_MS = 20000;
const LATE = 'Вопрос закрылся, пока не было связи. Ваш ответ мог не дойти.';

const textOf = answer => String(answer?.text ?? answer ?? '').trim().replace(/\s+/gu, ' ');

// The question on the player's screen: { key, sendKey, text, open }, or null.
export function questionOf(snap) {
  const game = snap?.phase === 'prologue' ? snap.embeddedGame : null;
  const round = snap?.phase?.startsWith('round_') && snap.currentRound?.options ? snap.currentRound : null;
  if (!game && !round) return null;
  return {
    // Hosts before ny45 send no voteKey.
    key: snap.voteKey ?? JSON.stringify([snap.sessionId, game?.key ?? round.id, game?.attemptSig]),
    sendKey: snap.voteKey,
    text: game?.kind === 'input',
    open: game ? !game.resolvedOptionId && !game.tieBreak : snap.phase === 'round_active',
  };
}

export function ballotText({ answer, status, error }) {
  if (!status) return '';
  const what = answer?.text === undefined ? `вариант ${answer}` : `«${answer.text}»`;
  return {
    sending: `Отправляем ваш ответ: ${what}…`,
    waiting: `Нет связи. Ваш ответ — ${what}, отправим его сами, как только связь вернётся.`,
    accepted: `Ваш ${answer?.text === undefined ? 'голос' : 'ответ'} засчитан: ${what}`,
    closed: 'Вопрос уже закрылся, ваш ответ не засчитан.',
    rejected: error,
  }[status];
}

// send(answer, key) → Promise<{ ok, code?, error? }>; code 'OFFLINE' or a
// rejected promise means "no reply", anything else is the host's decision.
export function createBallot({ send, onChange = () => {}, timers = globalThis }) {
  let question = null;
  let mine = null;              // { answer, status, error }
  let notice = '';
  let online = true;
  let turn = 0;                 // only the latest attempt may change the status
  let retry = null;
  let noticeTimer = null;

  const pending = () => mine?.status === 'sending' || mine?.status === 'waiting';

  function setNotice(text) {
    notice = text;
    timers.clearTimeout(noticeTimer);
    if (text) noticeTimer = timers.setTimeout(() => { notice = ''; onChange(); }, NOTICE_MS);
  }

  function drop() {
    turn += 1;
    timers.clearTimeout(retry);
    mine = null;
  }

  async function attempt() {
    timers.clearTimeout(retry);
    const now = ++turn;
    let result;
    try { result = await send(mine.answer, question.sendKey); }
    catch { result = { ok: false, code: 'OFFLINE' }; }
    if (now !== turn) return;
    if (result.ok) mine.status = 'accepted';
    else if (result.code === 'OFFLINE') {
      mine.status = 'waiting';
      retry = timers.setTimeout(attempt, RETRY_MS);
    } else if (result.code === 'CLOSED') mine.status = 'closed';
    else Object.assign(mine, { status: 'rejected', error: result.error });
    onChange();
  }

  return {
    view: () => ({ answer: mine?.answer ?? null, status: mine?.status ?? null, error: mine?.error, notice }),

    choose(answer) {
      if (!question) return Promise.resolve();
      setNotice('');
      mine = { answer, status: online ? 'sending' : 'waiting' };
      const sent = attempt();
      onChange();
      return sent;
    },

    // Every game snapshot, before the screen is drawn. Never calls onChange.
    sync(snap) {
      const next = questionOf(snap);
      if (next?.key !== question?.key) {
        if (pending()) setNotice(LATE);
        drop();
      }
      question = next;
      if (question && !question.open && mine?.status === 'waiting') {
        turn += 1;
        timers.clearTimeout(retry);
        mine.status = 'closed';
      }
    },

    // The badge changed: true while the host can be heard.
    link(on) {
      online = on;
      if (!on && mine?.status === 'sending') {
        mine.status = 'waiting';
        onChange();
      } else if (on && mine?.status === 'waiting') attempt();
    },

    // Signed in again. known = { key, answer } is what the host has for this
    // player; undefined from hosts that do not tell.
    connected(known) {
      online = true;
      if (!question || (known && known.key !== question.sendKey)) return;
      if (known?.answer != null && (!mine || textOf(mine.answer) === textOf(known.answer))) {
        turn += 1;
        timers.clearTimeout(retry);
        mine = { answer: mine?.answer ?? (question.text ? { text: known.answer } : known.answer), status: 'accepted' };
        onChange();
      } else if (question.open && (pending() || (known && mine?.status === 'accepted'))) {
        mine.status = 'sending';
        attempt();
        onChange();
      }
    },

    reset() { drop(); setNotice(''); question = null; },
  };
}
