import {connectRelay} from './relay.mjs?v=ny37';
const relayUrl = 'wss://playbox-live-2027.yber-ulling-oncept.workers.dev';
import {createInitialState, registerPlayer, buildPublicSnapshot, submitVote, resolveEmbeddedWhenReady} from './engine.mjs?v=ny37';

export class BrowserRoom {
  constructor(transport, room) {
    this.transport = transport;
    this.host = !!document.querySelector('#modeBadgeText');

    this.badge = document.querySelector('#modeBadgeText,#connBadge');
    this.button = document.querySelector('#registerForm button');
    this.id = 'plbx-ny27-8139be-' + room;
    this.links = new Set();
    this.pending = new Map();
    this.seq = 0;
  }

  status(text, ready = false) {
    this.badge.textContent = text;
    if (this.host) {
      document.getElementById('copyPlayLinkBtn').disabled = !ready;
    }
    if (this.button) {
      this.button.disabled = !ready;
      this.badge.className = 'badge ' + (ready ? 'badge-green' : 'badge-amber');
    }
  }

  start() {
    this.status(this.host ? 'Подключаем комнату…' : 'Ожидаем ведущего…');
    if (this.host) {
      this.state = createInitialState();
      try {
        this.state = JSON.parse(sessionStorage.getItem(this.id)) || this.state;
      } catch {}
      this.publish();
      this.transport.scheduleLocalCountdown(this.state);
    }
    const ready = new Promise(resolve => { this.ready = resolve; });
    if (this.host) this.ready(); // Lobby and playback never wait for the signalling service.
    if (relayUrl && !this.transport.roomName) connectRelay(this,relayUrl);
    else this.connect();
    this.timer = setInterval(() => {
      for (const link of this.links) {
        if (Date.now() - link.lastSeen > 35000) link.close();
        else if (link.open) link.send({type:'ping'});
      }
    }, 8000);
    addEventListener('pagehide', () => {
      this.stopped = true;
      clearInterval(this.timer);
      clearTimeout(this.retry);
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
    const retry = (text) => {
      if (this.stopped || peer !== this.peer) return;
      clearTimeout(watchdog);
      this.peer = null;
      this.status(text);
      peer.destroy();
      this.retry = setTimeout(() => this.connect(), 3000 + Math.random()*1000);
    };
    const watchdog = setTimeout(() => {
      if (!peer.open && peer === this.peer && !this.links.size) retry('Нет связи. Повтор подключения…');
    },20000);
    peer.on('error', e => {
      if (peer !== this.peer || this.stopped) return;
      if (e.type === 'unavailable-id') return retry('Ведущий уже подключён. Закройте прежнюю вкладку ведущего.');
      if (!this.host && !this.link?.open) retry('Ожидаем ведущего…');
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
        this.status('LIVE · Не закрывайте вкладку', true);
        this.ready();
      } else if (!this.link?.open) {
        const link = this.link = peer.connect(this.id, {reliable:true, serialization:'json'});
        this.watch(link, retry);
        setTimeout(() => {
          if (!link.open && link === this.link) retry('Нет связи с ведущим. Повтор подключения…');
        }, 16000);
      }
    });
  }

  watch(link, retry) {
    link.on('open', () => {
      link.lastSeen = Date.now();
      this.links.add(link);
      if (this.host) link.send({type:'state', snapshot:{...buildPublicSnapshot(this.state,this.online()),suggestions:[],proposals:[]}});
      else {
        this.status('LIVE', true);
        if (this.identity) this.register(this.identity.name,this.identity.token).then(result=>this.transport.onResume?.(result));
        this.ready();
      }
    });
    const close = () => {
      if (!this.links.delete(link)) return;
      if (this.host) {
        if (link.playerId) this.publish();
      } else if (this.link === link) {
        this.link = null;
        for (const finish of [...this.pending.values()]) finish({ok:false,error:'Связь прервана'});
        retry('Переподключение…');
      }
    };
    link.on('close', close);
    link.on('error', () => { close(); link.close(); });
    link.on('data', msg => {
      if (!this.links.has(link) || !msg) return;
      link.lastSeen = Date.now();
      if (msg.type === 'ping') return link.send({type:'pong'});
      if (!this.host) {
        if (msg.type === 'state') this.transport.emit(msg.snapshot);
        if (msg.type === 'reply') this.pending.get(msg.id)?.(msg.result);
        return;
      }
      let result;
      if (msg.type === 'register' && typeof msg.name === 'string') {
        const current = this.state.players.find(p=>p.id===link.playerId);
        const online = this.online();
        if (current) online.delete(current.id);
        result = registerPlayer(this.state,current?.name ?? msg.name,current?.token ?? msg.token,[],online);
        if (result.ok) {
          link.playerId = result.player.id;
          result = {ok:true,player:result.player,token:result.token};
        }
      } else if (msg.type === 'vote' && link.playerId) {
        result = submitVote(this.state,link.playerId,msg.optionId);
        if (result.ok) resolveEmbeddedWhenReady(this.state,this.online());
      } else return;
      link.send({type:'reply',id:msg.id,result});
      if (result.ok) this.publish();
    });
  }

  online() {
    return new Set([...this.links].map(link => link.playerId).filter(Boolean));
  }

  publish() {
    try { sessionStorage.setItem(this.id,JSON.stringify(this.state)); } catch {}
    const snapshot = buildPublicSnapshot(this.state,this.online());
    const controllerSnapshot={...snapshot,suggestions:[],proposals:[]};
    for (const link of this.links) if (link.open) link.send({type:'state',snapshot:controllerSnapshot});
    this.transport.emit(snapshot);
    return snapshot;
  }

  async register(name,token) {
    const result = await this.request({type:'register',name,token});
    if (result.ok) this.identity = {name,token:result.token};
    return result;
  }

  request(msg) {
    const error = {ok:false,error:'Нет связи с ведущим. Повторите попытку.'};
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
    });
  }
}
