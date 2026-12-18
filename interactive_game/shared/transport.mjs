import {
  createInitialState,
  registerPlayer,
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
  buildPublicSnapshot,
} from './engine.mjs';

const LOCAL_STORAGE_KEY = 'plbx_live_game_local_state_v1';
const BC_CHANNEL_NAME = 'plbx_live_game_channel_v1';

/**
 * Dual-transport client:
 * 1) Uses live Node.js SSE + REST API when available (same-origin or ?api=<url>).
 * 2) Falls back to BroadcastChannel + localStorage so Host & Player can be tested
 *    immediately in two tabs of the same browser even on static GitHub Pages.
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
    if (this.mode === 'live') {
      this.connectSse();
    }
  }

  async init() {
    const params = new URLSearchParams(window.location.search);
    const customApi = params.get('api') || localStorage.getItem('plbx_live_api_override') || '';
    const candidateBase = customApi ? customApi.replace(/\/+$/, '') : '';

    if(location.hostname==='magic-quick.github.io'){
      this.apiBase='https://0df9be29b4c0c2.app.lhr.life';
      this.mode='live';
      this.pages=true;
      const badge=document.querySelector('#modeBadgeText,#connBadge');
      const form=document.querySelector('#registerForm button');
      if(form)form.disabled=true;
      const retry=()=>new Promise(resolve=>setTimeout(resolve,1500));
      while(!await this.probeServer(this.apiBase)){
        badge.textContent='Нет связи с сервером. Повтор подключения…';
        await retry();
      }
      if(document.getElementById('modeBadgeText')){
        const key='host:'+this.apiBase;
        let code=sessionStorage.getItem(key);
        while(true){
          if(!code)code=prompt('Введите код ведущего');
          if(!code){location.replace('../game-portal/');return new Promise(()=>{});}
          const result=await this.fetchJson('/api/health',{method:'POST',body:JSON.stringify({hostCode:code.trim()})}).catch(()=>null);
          if(result?.ok)break;
          if(!result){await retry();continue;}
          code=null;alert('Неверный код ведущего');
        }
        this.hostCode=code.trim();
        sessionStorage.setItem(key,this.hostCode);
      }
      let previous='';
      const poll=async()=>{
        let snap;
        try{
          const q=this.presencePlayerId?'?playerId='+encodeURIComponent(this.presencePlayerId):'';
          snap=await this.fetchJson('/api/state'+q);
          if(!snap.sessionId)throw Error();
          badge.textContent='LIVE';
          if(form)form.disabled=false;
        }catch{
          badge.textContent='Нет связи. Переподключение…';
          if(form)form.disabled=true;
          return false;
        }
        const signature=JSON.stringify({...snap,serverNow:0});
        if(previous!==signature){this.emit(snap);previous=signature;}
        return true;
      };
      while(!await poll())await retry();
      this.connectSse();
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

    if (this.eventSource) this.eventSource.close();
    const qs = this.presencePlayerId
      ? `?playerId=${encodeURIComponent(this.presencePlayerId)}`
      : '';
    this.eventSource = new EventSource(`${this.apiBase}/api/events${qs}`);
    if(this.pages){
      const badge=document.querySelector('#modeBadgeText,#connBadge');
      this.eventSource.onerror=()=>{badge.textContent='Переподключение…';};
      this.eventSource.onopen=()=>{badge.textContent='LIVE';};
    }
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
    try {
      const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
      if (raw) return JSON.parse(raw);
    } catch {}
    const fresh = createInitialState();
    this.saveLocalState(fresh);
    return fresh;
  }

  saveLocalState(st) {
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
          evaluateEmbeddedGame(latest);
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
    this.lastSnapshot = snapshot;
    for (const fn of this.listeners) fn(snapshot);
  }

  async fetchJson(path, options = {}) {
    if(this.pages && options.body && this.hostCode)
      options={...options,body:JSON.stringify({...JSON.parse(options.body),hostCode:this.hostCode})};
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
    if (this.mode === 'live') {
      return this.fetchJson('/api/register', {
        method: 'POST',
        body: JSON.stringify({ name, token }),
      });
    }
    const st = this.loadLocalState();
    const res = registerPlayer(st, name, token, []);
    if (res.ok) this.saveLocalState(st);
    return res;
  }

  async vote({ role, playerId, optionId }) {
    if (this.mode === 'live') {
      return this.fetchJson('/api/vote', {
        method: 'POST',
        body: JSON.stringify({ role, playerId, optionId }),
      });
    }
    const st = this.loadLocalState();
    const voterId = role === 'host' ? 'host' : playerId;
    const res = submitVote(st, voterId, optionId);
    if (res.ok) { resolveEmbeddedWhenReady(st); this.saveLocalState(st); }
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
    else if (action === 'evaluate_embedded') res = evaluateEmbeddedGame(st);
    else if (action === 'host_decide_embedded') res = hostDecideEmbeddedGame(st, payload.optionId);
    else if (action === 'pick_fair_player') res = pickFairPlayer(st);
    else if (action === 'pole_letter') res = poleGuessLetter(st, payload.letter);
    else if (action === 'pole_word') res = poleGuessWord(st, payload.word, payload.forceResult || null);
    else if (action === 'next_step') res = advanceAfterResult(st);
    else if (action === 'preview_ending') res = setEndingPreview(st, payload.endingId);
    else if (action === 'kick_player') res = kickPlayer(st, payload.playerId);
    else if (action === 'reset_session') res = resetSession(st, payload.keepPlayers !== false);
    if (res.ok) this.saveLocalState(st);
    return res;
  }
}
