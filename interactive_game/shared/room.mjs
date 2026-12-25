import {connectRelay, claimTabId} from './relay.mjs?v=take1';
const relayUrl = 'wss://playbox-live-2027.yber-ulling-oncept.workers.dev';
import {createInitialState, registerPlayer, kickPlayer, KICKED, TAKEN_OVER, buildPublicSnapshot, submitVote, resolveEmbeddedWhenReady, voteKey} from './engine.mjs?v=seat1';

const PING_INTERVAL_MS = 3000;
const SEAT_WAIT_MS = 15000;
const ONLINE_FRESH_MS = 10000;
const LINK_DROP_MS = 35000;
const HOST_QUIET_MS = 7000;
const RETURN_MS = 10000;
const PUBLISH_THROTTLE_MS = 220;

export class BrowserRoom {
  constructor(transport, room) {
    this.transport = transport;
    this.host = !!document.querySelector('#modeBadgeText');

    this.badge = document.querySelector('#modeBadgeText');
    this.id = 'plbx-ny27-8139be-' + room;
    this.links = new Set();
    this.pending = new Map();
    this.seq = 0;
    this.lastOnlineSig = '';
    this.lastBroadcastAt = 0;
    this.broadcastTimer = null;
    this.lastControllerRosterSig = '';
    this.lastControllerPhaseSig = '';
    this.relayBroadcast = null;
    this.relay = null;
    this.heardAt = 0; // the last word from the relay, whoever it is about
    this.held = null; // players who were here when the host's own link broke
    this.linkDropMs = LINK_DROP_MS + (this.host ? 0 : Math.random()*6000); // remotes must not reconnect all at once
    this.rival = false; // another host tab runs the game: its save must not be overwritten
    this.restored = false; // the game comes from a tab that was closed
    this.contest = null; // host bridge while a contest runs (contests/live/link.mjs)
  }

  // link: 'online' | 'restoring' | 'waiting' (for the host to come back).
  // The host page shows the text; the remote draws the state itself (play.mjs).
  status(text, link = 'restoring') {
    if (this.host) {
      this.badge.textContent = text;
      document.getElementById('copyPlayLinkBtn').disabled = link !== 'online';
    } else if (this.linkState !== link) {
      this.linkState = link;
      this.transport.onLink?.(link);
    }
  }

  // Another host holds the room: the page offers «Вести отсюда».
  occupied(on) { if (this.host) this.transport.onOccupied?.(on); }

  start() {
    this.tab = claimTabId();
    this.status(this.host ? 'Подключаем комнату…' : 'Ожидаем ведущего…', this.host ? 'restoring' : 'waiting');
    if (this.host) {
      this.state = createInitialState();
      // sessionStorage: this tab was reloaded. localStorage: the tab was closed.
      const read = storage => { try { return JSON.parse(storage().getItem(this.id)); } catch { return null; } };
      const here = read(() => sessionStorage);
      const closed = here ? null : read(() => localStorage);
      if (here) this.state = here;
      else if (Array.isArray(closed?.players)) {
        this.state = {...this.state, ...closed};
        this.restored = closed.phase !== 'lobby' || closed.players.length > 0 || Boolean(closed.history?.length || closed.contest);
      }
      this.rival = true; // the first publish has nothing new to save
      this.publish();
      this.rival = false;
      this.transport.scheduleLocalCountdown(this.state);
    }
    const ready = new Promise(resolve => { this.ready = resolve; });
    if (this.host) this.ready(); // Lobby and playback never wait for the signalling service.
    if (this.transport.roomName === 'oscar-local') {
      import('./rehearsal.mjs').then(({rehearse})=>rehearse(this));
    } else if (relayUrl && !this.transport.roomName) this.relay = connectRelay(this,relayUrl);
    else this.connect();
    this.timer = setInterval(() => {
      const now = Date.now();
      for (const link of this.links) {
        if (now - link.lastSeen > this.linkDropMs) link.close();
        else if (link.open) link.send({type:'ping'});
      }
      if (this.host) {
        const online = this.online();
        const sig = [...online].sort().join(',');
        if (sig !== this.lastOnlineSig) {
          this.lastOnlineSig = sig;
          resolveEmbeddedWhenReady(this.state, online);
          this.publish();
        }
      }
    }, PING_INTERVAL_MS);
    if (!this.host) this.quietTimer = setInterval(() => {
      if (this.relay?.asking) return; // it may be this side that is cut off
      if (this.link?.open && Date.now() - this.link.lastSeen > HOST_QUIET_MS) this.status('Ожидаем ведущего…','waiting');
    }, 1000);
    addEventListener('pagehide', () => {
      this.stopped = true;
      clearInterval(this.timer);
      clearInterval(this.quietTimer);
      clearTimeout(this.retry);
      clearTimeout(this.broadcastTimer);
      this.peer?.destroy();
    });
    addEventListener('pageshow', event => { if (event.persisted) location.reload(); });
    return ready;
  }

  async connect() {
    if (this.stopped || this.link?.open || this.peer) return;
    let Peer;
    try { ({default:Peer} = await import('./peer.mjs')); }
    catch {
      if (!this.stopped && !this.link?.open) {
        this.status('Не загружен модуль интернет-связи. Повторяем…');
        this.retry = setTimeout(()=>this.connect(),5000);
      }
      return;
    }
    if (this.stopped || this.link?.open || this.peer) return;
    const peer = this.peer = new Peer(this.host ? this.id : crypto.randomUUID());
    let everOpened = false;
    const retry = (text, link) => {
      if (this.stopped || peer !== this.peer) return;
      clearTimeout(watchdog);
      this.peer = null;
      this.status(text, link);
      peer.destroy();
      this.retry = setTimeout(() => this.connect(), 3000 + Math.random()*1000);
    };
    const watchdog = setTimeout(() => {
      if (!peer.open && peer === this.peer && !this.links.size) retry('Нет связи. Повтор подключения…');
    },20000);
    peer.on('error', e => {
      if (peer !== this.peer || this.stopped) return;
      if (e.type === 'unavailable-id') this.rival = this.host && !everOpened;
      if (e.type === 'unavailable-id') return retry('Ведущий уже подключён. Закройте прежнюю вкладку ведущего.');
      if (!this.host && !this.link?.open) retry('Ожидаем ведущего…','waiting');
      else if (peer.destroyed) retry('Нет связи. Повтор подключения…');
    });
    peer.on('disconnected', () => {
      if (this.stopped || this.peer !== peer) return;
      if (!everOpened) return retry('Не удалось подключиться к PeerJS. Повторяем…');
      if (this.host) this.status('Нет связи с PeerJS. Повторное подключение…');
      const reconnect = () => {
        if (peer !== this.peer || this.stopped || !peer.disconnected) return;
        if (peer.destroyed) return retry('Переподключение…');
        try { peer.reconnect(); } catch {}
        setTimeout(reconnect, 5000);
      };
      setTimeout(reconnect, 2000);
    });
    peer.on('connection', link => {
      if (this.host) this.watch(link);
      else link.close();
    });
    peer.on('open', () => {
      if (this.stopped || this.peer !== peer) return;
      everOpened = true;
      clearTimeout(watchdog);
      if (this.host) {
        this.status('LIVE · Не закрывайте вкладку', 'online');
        this.ready();
      } else if (!this.link?.open) {
        const link = this.link = peer.connect(this.id, {reliable:true, serialization:'json'});
        this.watch(link, retry);
        setTimeout(() => {
          if (!link.open && link === this.link) retry('Нет связи с ведущим. Повтор подключения…','waiting');
        }, 16000);
      }
    });
  }

  watch(link, retry = text => this.status(text)) {
    link.on('open', () => {
      link.lastSeen = Date.now();
      this.links.add(link);
      if (this.host) {
        link.send({type:'state', snapshot:this.buildControllerSnapshot(buildPublicSnapshot(this.state,this.online()), true)});
      }
      else {
        // The relay opens a link even to a host who has just vanished:
        // "online" waits for the first word from the host (see 'data').
        this.status('Ожидаем ведущего…','waiting');
        if (this.identity) this.resume(link);
      }
    });
    const close = () => {
      if (!this.links.delete(link)) return;
      if (this.host) {
        if (link.playerId && !this.held) this.publish();
      } else if (this.link === link) {
        this.link = null;
        for (const finish of [...this.pending.values()]) finish({ok:false,code:'OFFLINE',error:'Связь прервана. Повторите попытку.'});
        retry('Переподключение…');
      }
    };
    link.on('close', close);
    link.on('error', () => { close(); link.close(); });
    link.on('data', msg => {
      if (!this.links.has(link) || !msg) return;
      link.lastSeen = Date.now();
      if (!this.host) {
        this.status('LIVE','online');
        this.ready();
      }
      if (msg.type === 'ping') return link.send({type:'pong'});
      if (!this.host) {
        if (msg.type === 'state') this.transport.emit(msg.snapshot);
        if (msg.type === 'kicked') this.transport.onResume?.(msg.result);
        if (msg.type === 'reply') this.pending.get(msg.id)?.(msg.result);
        if (msg.type === 'contest_task' || msg.type === 'contest_shared') this.transport.onContest?.(msg);
        return;
      }
      let result;
      if (msg.type === 'register' && typeof msg.name === 'string') {
        this.dropOldLink(link,msg.tab);
        const current = this.state.players.find(p=>p.id===link.playerId);
        const online = this.connected();
        if (current) online.delete(current.id);
        result = registerPlayer(this.state,current?.name ?? msg.name,current?.token ?? msg.token,[],online,msg.takeover === true);
        if (result.ok) {
          if (msg.takeover === true) this.vacate(result.player.id,link);
          link.playerId = result.player.id;
          result = {ok:true,player:result.player,token:result.token,
            vote:{key:voteKey(this.state),answer:this.state.votes[link.playerId] ?? null}};
          this.contest?.reconnect(link.playerId);
        }
      } else if (msg.type === 'vote' && link.playerId && msg.optionId?.contest) {
        // The relay lets only votes through, so contest actions travel inside one.
        // They never reach submitVote: no vote, no tally, no film snapshot.
        result = this.contest?.playerAction(link.playerId,msg.optionId.contest) ?? {ok:false,error:'not_in_phase'};
        this.save();
        return link.send({type:'reply',id:msg.id,result});
      } else if (msg.type === 'vote' && link.playerId) {
        result = submitVote(this.state,link.playerId,msg.optionId,msg.key);
        if (result.ok) resolveEmbeddedWhenReady(this.state,this.online());
      } else return;
      link.send({type:'reply',id:msg.id,result});
      if (result.ok) this.publish();
    });
  }

  // The same tab over a new connection: its old one is dead, though not silent
  // for long enough yet, and would keep the seat busy.
  dropOldLink(link, tab) {
    if (typeof tab !== 'string') return;
    link.tab = tab;
    for (const old of [...this.links]) if (old !== link && old.tab === tab) {
      old.playerId = null;
      old.close();
    }
  }

  // Everyone the game waits for. While the host is cut off, and until the
  // remotes have had time to come back, those who were here still count:
  // otherwise the question would close without them.
  online() {
    const online = this.connected();
    if (this.held && Date.now() > this.held.until) this.held = null;
    if (this.held) for (const id of this.held.ids) online.add(id);
    return online;
  }

  away() { this.held = {ids:this.online(), until:Infinity}; }
  returned() { if (this.held) this.held.until = Date.now() + RETURN_MS; }

  connected() {
    // With a relay, silence is counted up to its last word: when nothing at all
    // is heard, it is the host who is cut off, not the players.
    const now = this.heardAt || Date.now();
    return new Set(
      [...this.links]
        .filter(link => link.open && link.playerId && (now - (link.lastSeen || 0) <= ONLINE_FRESH_MS))
        .map(link => link.playerId)
    );
  }

  buildControllerSnapshot(snapshot, includeRoster = true) {
    const compact = {
      ...snapshot,
      suggestions: [],
      proposals: [],
      votedPlayerIds: [],
      voteSummary: null,
      teamResults: null,
    };
    if (!includeRoster) delete compact.players;
    return compact;
  }

  flushBroadcast(snapshot) {
    this.lastBroadcastAt = Date.now();
    if (this.broadcastTimer) {
      clearTimeout(this.broadcastTimer);
      this.broadcastTimer = null;
    }
    const rosterSig = (snapshot.players || []).map(p => `${p.id}:${p.number}:${p.name}:${p.team}:${p.online ? 1 : 0}:${p.correctVotes}`).join('|');
    const includeRoster = rosterSig !== this.lastControllerRosterSig;
    this.lastControllerRosterSig = rosterSig;
    const controllerSnapshot = this.buildControllerSnapshot(snapshot, includeRoster);
    this.sendAll({type:'state', snapshot:controllerSnapshot});
  }

  // A remote that is asleep or reloading now gets the same answer when it signs in again.
  kick(playerId) {
    const result = kickPlayer(this.state, playerId);
    if (!result.ok) return result;
    this.sendTo(playerId, {type:'kicked', result:KICKED});
    for (const link of this.links) if (link.playerId === playerId) link.playerId = null;
    this.held?.ids.delete(playerId);
    this.publish();
    return result;
  }

  // «Войти здесь»: the seat moves to `link`, its other remotes return to the login screen.
  vacate(playerId, link) {
    for (const old of this.links) if (old !== link && old.playerId === playerId) {
      if (old.open) old.send({type:'kicked', result:TAKEN_OVER});
      old.playerId = null;
    }
  }

  sendTo(playerId, msg) {
    for (const link of this.links) if (link.open && link.playerId === playerId) link.send(msg);
  }

  sendAll(msg) {
    if (this.relayBroadcast) this.relayBroadcast(msg);
    else for (const link of this.links) if (link.open) link.send(msg);
  }

  save() {
    const json = JSON.stringify(this.state);
    try { sessionStorage.setItem(this.id,json); } catch {}
    if (!this.rival) try { localStorage.setItem(this.id,json); } catch {}
  }

  publish() {
    this.save();
    const online = this.online();
    this.lastOnlineSig = [...online].sort().join(',');
    const snapshot = buildPublicSnapshot(this.state, online);
    this.transport.emit(snapshot);

    // Flush immediately on phase/question/result/tie/countdown changes; throttle rapid vote bursts (#8).
    const phaseSig = JSON.stringify([
      snapshot.sessionId,
      snapshot.phase,
      snapshot.speaker,
      snapshot.embeddedGame?.key,
      snapshot.embeddedGame?.attemptSig,
      snapshot.embeddedGame?.resolvedOptionId,
      Boolean(snapshot.embeddedGame?.tieBreak),
      snapshot.countdown?.active,
      snapshot.countdown?.endsAt,
      snapshot.selectedPlayer?.id,
      snapshot.contest && [snapshot.contest.key, snapshot.contest.phase, snapshot.contest.round, snapshot.contest.open, snapshot.contest.endsAt],
    ]);
    const urgent = phaseSig !== this.lastControllerPhaseSig;
    this.lastControllerPhaseSig = phaseSig;
    const elapsed = Date.now() - this.lastBroadcastAt;
    if (urgent || elapsed >= PUBLISH_THROTTLE_MS) {
      this.flushBroadcast(snapshot);
    } else if (!this.broadcastTimer) {
      this.broadcastTimer = setTimeout(() => {
        this.broadcastTimer = null;
        if (!this.stopped) this.flushBroadcast(buildPublicSnapshot(this.state, this.online()));
      }, PUBLISH_THROTTLE_MS - elapsed);
    }
    return snapshot;
  }

  async register(name,token,takeover = false) {
    const result = await this.request({type:'register',name,token,tab:this.tab,takeover});
    if (result.ok) this.identity = {name,token:result.token};
    return result;
  }

  // The link is back: take the same seat again. No reply is not a refusal, and
  // the seat may look busy until the host notices that the old link is dead.
  async resume(link) {
    const until = Date.now() + SEAT_WAIT_MS;
    while (this.link === link && this.identity) {
      const result = await this.register(this.identity.name,this.identity.token);
      if (this.link !== link) return;
      if (result.code === 'NAME_IN_USE' && Date.now() < until) await new Promise(resolve=>setTimeout(resolve,2000));
      else if (result.code !== 'OFFLINE') return this.transport.onResume?.(result);
    }
  }

  request(msg) {
    const error = {ok:false,code:'OFFLINE',error:'Нет связи с ведущим. Повторите попытку.'};
    if (!this.link?.open) return Promise.resolve(error);
    const id = ++this.seq;
    return new Promise(resolve => {
      const timer = setTimeout(() => finish(error),10000);
      const finish = result => {
        clearTimeout(timer);
        this.pending.delete(id);
        resolve(result);
      };
      this.pending.set(id,finish);
      this.link.send({...msg,id});
      this.relay?.check(); // is the connection alive at all
    });
  }
}
