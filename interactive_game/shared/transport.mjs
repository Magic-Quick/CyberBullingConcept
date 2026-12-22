import {
  createInitialState,
  registerPlayer, normalizeName, nameInUse,
  kickPlayer,
  startPrologue,
  startRound,
  submitVote,
  startCountdown,
  evaluateVoteRound,
  hostDecideTieBreak,
  syncEmbeddedGame,
  evaluateEmbeddedGame,
  resolveEmbeddedWhenReady,
  hostDecideEmbeddedGame,
  pickFairPlayer,
  poleGuessLetter,
  poleGuessWord,
  advanceAfterResult,
  setEndingPreview,
  resetSession,
  setTeamCount,
  shuffleTeams,
  moveToTeam,
  saveTeamResult,
  buildPublicSnapshot,
} from './engine.mjs?v=ny44';

const LOCAL_STORAGE_KEY = 'plbx_live_game_local_state_v1';
const BC_CHANNEL_NAME = 'plbx_live_game_channel_v1';

/**
 * GitHub Pages uses a WebRTC room owned by the host tab. For other origins:
 * 1) Uses live Node.js SSE + REST API when available (same-origin or ?api=<url>).
 * 2) Falls back to BroadcastChannel + localStorage so Host & Player can be tested
 *    immediately in two tabs of the same browser.
 */
export class LiveGameTransport {
  constructor() {
    this.mode = 'detecting'; // 'live' | 'local'
    this.apiBase = '';
    this.listeners = new Set();
    this.eventSource = null;
    this.presencePlayerId = '';
    this.bc = null;
    this.localCountdownTimer = null;
    this.lastSnapshot = null;
  }

  setPresencePlayerId(playerId) {
    const next = String(playerId || '');
    if (this.presencePlayerId === next) return;
    this.presencePlayerId = next;
    if (this.room && !next) this.room.identity = null;
    if (!next) {
      this.identity = null;
      this.releaseSeat?.();
      this.releaseSeat = null;
    }
  }

  async init() {
    const params = new URLSearchParams(window.location.search);
    const customApi = params.get('api') || localStorage.getItem('plbx_live_api_override') || '';
    const candidateBase = customApi ? customApi.replace(/\/+$/, '') : '';

    if(location.hostname==='magic-quick.github.io' || params.has('room')){
      const {BrowserRoom} = await import('./room.mjs?v=ny44');
      // Explicit invitation URLs still work for ongoing games.
      this.roomName = params.get('room')?.match(/^[a-zA-Z0-9-]{1,48}$/)?.[0];
      if (this.roomName === 'main') this.roomName = undefined;
      this.room = new BrowserRoom(this,this.roomName || 'playbox-live-2027');
      this.mode = 'peer';
      await this.room.start();
      return this.mode;
    }
    const isLive = await this.probeServer(candidateBase);
    if (isLive) {
      this.mode = 'live';
      this.apiBase = candidateBase;
      this.connectSse();
      const snap = await this.fetchJson('/api/state');
      this.emit(snap);
      return this.mode;
    }

    this.mode = 'local';
    this.initLocalFallback();
    return this.mode;
  }

  async probeServer(base) {
    try {
      const controller = new AbortController();
      const t = setTimeout(() => controller.abort(), 6500);
      const resp = await fetch(`${base}/api/health`, {
        signal: controller.signal,
        cache: 'no-store',
      });
      clearTimeout(t);
      if (!resp.ok) return false;
      const data = await resp.json();
      return Boolean(data && data.ok);
    } catch {
      return false;
    }
  }

  connectSse() {
    if (this.sseRetryTimer) {
      clearTimeout(this.sseRetryTimer);
      this.sseRetryTimer = null;
    }
    if (this.eventSource) this.eventSource.close();
    const stream = this.eventSource = new EventSource(`${this.apiBase}/api/events`);
    stream.onopen = () => this.onLink?.('online');
    stream.onerror = () => {
      this.connectionId = null;
      this.onLink?.('restoring');
      // Issue #9: Reconnect if browser closed EventSource permanently (readyState === CLOSED).
      if (stream === this.eventSource && stream.readyState === EventSource.CLOSED) {
        stream.close();
        if (!this.sseRetryTimer) {
          this.sseRetryTimer = setTimeout(() => {
            this.sseRetryTimer = null;
            this.connectSse();
          }, 2000);
        }
      }
    };
    stream.addEventListener('controller', async ev => {
      this.connectionId = ev.data;
      if (!this.identity) return;
      const { name, token } = this.identity;
      try {
        const result = await this.register(name, token);
        if (ev.data === this.connectionId) this.onResume?.(result);
      } catch {
        if (ev.data === this.connectionId) this.onResume?.({ok:false,error:'Связь прервана. Повторите вход.'});
      }
    });
    this.eventSource.onmessage = (ev) => {
      try {
        const snap = JSON.parse(ev.data);
        this.emit(snap);
      } catch {}
    };
  }

  initLocalFallback() {
    if (typeof BroadcastChannel !== 'undefined') {
      this.bc = new BroadcastChannel(BC_CHANNEL_NAME);
      this.bc.onmessage = (ev) => {
        if (ev.data && ev.data.type === 'snapshot') {
          this.emit(ev.data.snapshot);
        }
      };
    }
    window.addEventListener('storage', (ev) => {
      if (ev.key === LOCAL_STORAGE_KEY && ev.newValue) {
        try {
          const st = JSON.parse(ev.newValue);
          this.emit(buildPublicSnapshot(st));
        } catch {}
      }
    });
    const st = this.loadLocalState();
    this.emit(buildPublicSnapshot(st));
  }

  loadLocalState() {
    if(this.room) return this.room.state;
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    const fresh = createInitialState();
    this.saveLocalState(fresh);
    return fresh;
  }

  saveLocalState(st) {
    if(this.room) return this.room.publish();
    try {
      localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify(st));
    } catch {}
    const snap = buildPublicSnapshot(st);
    if (this.bc) {
      this.bc.postMessage({ type: 'snapshot', snapshot: snap });
    }
    this.emit(snap);
    return snap;
  }

  scheduleLocalCountdown(st) {
    if (this.localCountdownTimer) {
      clearTimeout(this.localCountdownTimer);
      this.localCountdownTimer = null;
    }
    if (!st.countdown.active || !st.countdown.endsAt) return;
    const delay = Math.max(50, st.countdown.endsAt - Date.now());
    this.localCountdownTimer = setTimeout(() => {
      const latest = this.loadLocalState();
      if (latest.countdown.active) {
        if (latest.phase === 'round_active') {
          evaluateVoteRound(latest);
          this.saveLocalState(latest);
        } else if (latest.phase === 'prologue' && latest.embeddedGame && latest.embeddedGame.kind === 'choices') {
          evaluateEmbeddedGame(latest,this.room?.online());
          this.saveLocalState(latest);
        }
      }
    }, delay);
  }

  subscribe(fn) {
    this.listeners.add(fn);
    if (this.lastSnapshot) fn(this.lastSnapshot);
    return () => this.listeners.delete(fn);
  }

  emit(snapshot) {
    // Issue #8: Merge cached players roster when compact vote snapshots omit unchanged players.
    let merged = snapshot;
    if (snapshot && !Array.isArray(snapshot.players) && this.lastSnapshot &&
        this.lastSnapshot.sessionId === snapshot.sessionId && Array.isArray(this.lastSnapshot.players)) {
      merged = { ...snapshot, players: this.lastSnapshot.players };
    }
    this.lastSnapshot = merged;
    for (const fn of this.listeners) fn(merged);
  }

  async fetchJson(path, options = {}) {
    const resp = await fetch(`${this.apiBase}${path}`, {
      headers: options.body ? { 'Content-Type': 'application/json' } : {},
      cache:'no-store',signal:AbortSignal.timeout(8000),
      ...options,
    });
    const data = await resp.json();
    if (!resp.ok && data.ok !== false) {
      return { ok: false, error: data.error || `HTTP ${resp.status}` };
    }
    return data;
  }

  async register(name, token) {
    if(this.room) return this.room.register(name,token);
    if (this.mode === 'live') {
      // EventSource may still be opening during automatic sign-in.
      for (let i=0; !this.connectionId && i<100; i++) await new Promise(resolve=>setTimeout(resolve,50));
      if (!this.connectionId) return {ok:false,error:'Нет связи с игровым сервером. Обновите страницу.'};
      const result = await this.fetchJson('/api/register', {
        method: 'POST',
        body: JSON.stringify({ name, token, connectionId:this.connectionId }),
      });
      if (result.ok) this.identity = { name: result.player.name, token: result.token };
      return result;
    }
    const join = online => {
      const st = this.loadLocalState();
      const res = registerPlayer(st, name, token, [], online);
      if (res.ok) this.saveLocalState(st);
      return res;
    };
    if (!navigator.locks) return join(null);
    const key = 'plbx-seat:' + normalizeName(name).toLowerCase();
    return new Promise((resolve,reject) => {
      navigator.locks.request(key, {ifAvailable:true}, lock => {
        if (!lock) return resolve(nameInUse(name));
        const result = join(new Set());
        resolve(result);
        if (result.ok) return new Promise(release => { this.releaseSeat = release; });
      }).catch(reject);
    });
  }

  async vote({ role, playerId, optionId, key }) {
    if(this.room && !this.room.host) return this.room.request({type:'vote',optionId,key});
    if (this.mode === 'live') {
      if (role !== 'host' && !this.connectionId) return {ok:false,code:'OFFLINE',error:'Нет связи с игровым сервером.'};
      return this.fetchJson('/api/vote', {
        method: 'POST',
        body: JSON.stringify({ role, playerId, optionId, connectionId:this.connectionId }),
      });
    }
    const st = this.loadLocalState();
    const voterId = role === 'host' ? 'host' : playerId;
    const res = submitVote(st, voterId, optionId, key);
    if (res.ok) { resolveEmbeddedWhenReady(st,this.room?.online()); this.saveLocalState(st); }
    return res;
  }

  async hostAction(action, payload = {}) {
    if (this.mode === 'live') {
      return this.fetchJson('/api/host/action', {
        method: 'POST',
        body: JSON.stringify({ action, ...payload }),
      });
    }
    const st = this.loadLocalState();
    let res = { ok: false, error: 'Неизвестная команда.' };
    if (action === 'start_prologue') res = startPrologue(st, payload.stage || 'opening');
    else if (action === 'start_round') res = startRound(st, Number(payload.roundIndex ?? 0));
    else if (action === 'start_countdown') {
      res = startCountdown(st, payload.seconds);
      if (res.ok) this.scheduleLocalCountdown(st);
    }
    else if (action === 'evaluate_round') res = evaluateVoteRound(st);
    else if (action === 'host_decide') res = hostDecideTieBreak(st, payload.optionId);
    else if (action === 'sync_embedded_game') {
      res = syncEmbeddedGame(st, payload.payload);
      if (res.unchanged || res.ignored) return res;
    }
    else if (action === 'evaluate_embedded') res = evaluateEmbeddedGame(st,this.room?.online());
    else if (action === 'host_decide_embedded') res = hostDecideEmbeddedGame(st, payload.optionId);
    else if (action === 'pick_fair_player') res = pickFairPlayer(st);
    else if (action === 'pole_letter') res = poleGuessLetter(st, payload.letter);
    else if (action === 'pole_word') res = poleGuessWord(st, payload.word, payload.forceResult || null);
    else if (action === 'next_step') res = advanceAfterResult(st);
    else if (action === 'preview_ending') res = setEndingPreview(st, payload.endingId);
    else if (action === 'kick_player') res = kickPlayer(st, payload.playerId);
    else if (action === 'set_team_count') res = setTeamCount(st, payload.count, this.room?.online());
    else if (action === 'shuffle_teams') res = shuffleTeams(st, this.room?.online());
    else if (action === 'move_to_team') res = moveToTeam(st, payload.playerId, payload.team);
    else if (action === 'save_team_result') res = saveTeamResult(st, payload);
    else if (action === 'reset_session') res = resetSession(st, payload.keepPlayers !== false);
    if (res.ok) this.saveLocalState(st);
    return res;
  }
}
