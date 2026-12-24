// Remote-side contest state. Screens subscribe with onChange and update in
// place; they never rebuild themselves on every snapshot (issue #6).
//
//   request(msg) → Promise<reply>   the room's request/reply channel
//   onChange(view)                  view = { pub, me, shared, pending }
//
// Votes are shown at once (optimistic) and rolled back if the host refuses.
// Pixel drafts are throttled, and the latest one is always sent right before
// the buzzer and again after a reconnect, so a drawing is never lost.

export function createRemoteClient({
  request, onChange = () => {}, clock = Date.now, timers = globalThis,
  draftEveryMs = 2000, buzzerLeadMs = 400,
}) {
  const s = { pub: null, me: {}, shared: {}, pending: 0 };
  const own = new Set();          // ids of this player's entries, to mark them in the finale
  const listeners = new Set();
  let pubKey = '';
  let draft = null;
  let lastSentDraft = null;
  let draftSentAt = -Infinity;
  let draftTimer = null;
  let draftInFlight = false;
  let buzzerTimer = null;
  let buzzerFor = null;

  const snapshot = () => ({ pub: s.pub, me: s.me, shared: s.shared, pending: s.pending, own });
  const remember = mine => { for (const e of mine || []) own.add(e.id); };
  const emit = () => {
    const v = snapshot();
    onChange(v);
    for (const fn of listeners) fn(v);
  };

  async function send(action) {
    s.pending += 1;
    let res;
    try {
      res = await request({ type: 'contest', action });
    } catch {
      res = { ok: false, error: 'offline' };
    }
    s.pending -= 1;
    if (res?.ok && res.progress) {
      const p = res.progress;
      if (p.mine !== undefined) { s.me = { ...s.me, mine: p.mine }; remember(p.mine); }
      if (s.me.task && p.rated !== undefined) s.me = { ...s.me, task: { ...s.me.task, rated: p.rated } };
      if (s.me.task && p.voted !== undefined) s.me = { ...s.me, task: { ...s.me.task, voted: p.voted } };
      if (p.finalVote !== undefined) s.me = { ...s.me, finalVote: p.finalVote };
    }
    return res || { ok: false, error: 'offline' };
  }

  function armBuzzer() {
    const pub = s.pub;
    const target = pub?.phase === 'collect' && pub.endsAt ? pub.endsAt : null;
    if (target === buzzerFor) return;
    if (buzzerTimer) timers.clearTimeout(buzzerTimer);
    buzzerTimer = null;
    buzzerFor = target;
    if (target) {
      buzzerTimer = timers.setTimeout(() => { buzzerTimer = null; sendDraft(true); },
        Math.max(0, target - buzzerLeadMs - clock()));
    }
  }

  async function sendDraft(force = false) {
    if (draftTimer) { timers.clearTimeout(draftTimer); draftTimer = null; }
    if (!draft || draft === lastSentDraft || (draftInFlight && !force)) return;
    const value = draft;
    draftInFlight = true;
    draftSentAt = clock();
    const res = await send({ type: 'submit', payload: { px: value } });
    draftInFlight = false;
    if (res.ok) lastSentDraft = value;
    emit();
    if (draft !== lastSentDraft) scheduleDraft();
  }

  function scheduleDraft() {
    if (draftTimer || !draft) return;
    const wait = Math.max(0, draftSentAt + draftEveryMs - clock());
    draftTimer = timers.setTimeout(() => { draftTimer = null; sendDraft(); }, wait);
  }

  async function optimistic(apply, rollback, action) {
    apply();
    emit();
    const res = await send(action);
    if (!res.ok) rollback();
    emit();
    return res;
  }

  return {
    view: snapshot,

    subscribe(fn) {
      listeners.add(fn);
      fn(snapshot());
      return () => listeners.delete(fn);
    },

    // The contest part of every game snapshot (snap.contest).
    setPublic(pub) {
      const key = JSON.stringify(pub ?? null);
      if (key === pubKey) return;
      pubKey = key;
      s.pub = pub ?? null;
      if (s.pub?.phase !== 'collect') draft = null;
      armBuzzer();
      emit();
    },

    receive(msg) {
      if (msg?.type === 'contest_task') { s.me = msg.view || {}; remember(s.me.mine); }
      else if (msg?.type === 'contest_shared') s.shared = msg.view || {};
      else return false;
      emit();
      return true;
    },

    submit(payload) {
      return send({ type: 'submit', payload }).then(res => { emit(); return res; });
    },

    // Pixel: call on every stroke; only a throttled stream reaches the host.
    draft(px) {
      draft = px;
      if (clock() - draftSentAt >= draftEveryMs && !draftInFlight) sendDraft();
      else scheduleDraft();
    },

    rate(entryId, score) {
      const before = s.me.task?.rated?.[entryId];
      return optimistic(
        () => { s.me = { ...s.me, task: { ...s.me.task, rated: { ...(s.me.task?.rated || {}), [entryId]: score } } }; },
        () => {
          const rated = { ...(s.me.task?.rated || {}) };
          if (before === undefined) delete rated[entryId]; else rated[entryId] = before;
          s.me = { ...s.me, task: { ...s.me.task, rated } };
        },
        { type: 'rate', entryId, score });
    },

    duel(winnerId) {
      const before = s.me.task?.voted ?? null;
      return optimistic(
        () => { s.me = { ...s.me, task: { ...s.me.task, voted: winnerId } }; },
        () => { s.me = { ...s.me, task: { ...s.me.task, voted: before } }; },
        { type: 'duel', winnerId });
    },

    guess(topic) {
      const before = s.me.task?.voted ?? null;
      return optimistic(
        () => { s.me = { ...s.me, task: { ...s.me.task, voted: topic } }; },
        () => { s.me = { ...s.me, task: { ...s.me.task, voted: before } }; },
        { type: 'guess', topic });
    },

    finalVote(entryId) {
      const before = s.me.finalVote ?? null;
      return optimistic(
        () => { s.me = { ...s.me, finalVote: entryId }; },
        () => { s.me = { ...s.me, finalVote: before }; },
        { type: 'final_vote', entryId });
    },

    // After the link comes back: the host resends the task; we resend the draft.
    reconnected() {
      if (s.pub?.phase === 'collect' && draft) {
        lastSentDraft = null;
        sendDraft(true);
      }
    },

    dispose() {
      if (draftTimer) timers.clearTimeout(draftTimer);
      if (buzzerTimer) timers.clearTimeout(buzzerTimer);
    },
  };
}
