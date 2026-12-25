// The WebSocket to cloud/worker.mjs, for the host and for the remotes.
//
// A dead network closes nothing: the socket just goes silent. So silence is
// checked with a heartbeat, which the server answers at once. No answer means
// this side is cut off, and the socket is replaced without waiting for the
// browser to give up on it. An answer means the server is there and only the
// other side is quiet; a new socket would not help, so none is opened.

const TICK_MS = 500;
const QUIET_MS = 5000;               // the host pings every 3 s
const IDLE_QUIET_MS = 15000;         // a remote without a host has nobody to hear
const DOUBT_MS = 2000;               // the remote says so before the socket is given up
const ANSWER_MS = 3500;
const WAKE_ANSWER_MS = 2500;         // the screen is on again, the player is looking
const ANSWER_MAX_MS = 14000;
const CONNECT_MS = 8000;
const STABLE_MS = 60000;
const TAB_KEY = 'plbx_live_tab_v1';

// Tells this tab's own dead connection from another tab. It is in sessionStorage
// only between two loads of the page: "Duplicate tab" copies sessionStorage, and
// a copy of a living tab must not get its id.
export function claimTabId() {
  let id = null;
  try { id = sessionStorage.getItem(TAB_KEY); sessionStorage.removeItem(TAB_KEY); } catch {}
  id ||= crypto.randomUUID();
  addEventListener('pagehide', () => { try { sessionStorage.setItem(TAB_KEY, id); } catch {} });
  return id;
}

class RelayLink {
  constructor(socket,id,remove,hangUp){
    this.socket=socket;
    this.id=id;
    this.remove=remove;
    this.hangUp=hangUp;
    this.open=true;
    this.handlers=new Map();
  }
  on(event,fn){this.handlers.set(event,fn);}
  send(data){
    if(this.open && this.socket.readyState===1)
      this.socket.send(JSON.stringify({type:'data',to:this.id,data}));
  }
  close(notify=true){
    if(!this.open)return;
    this.open=false;
    this.remove();
    this.handlers.get('close')?.();
    if(notify && this.socket.readyState===1){
      if(this.id==='host')this.hangUp();
      else this.socket.send(JSON.stringify({type:'drop',to:this.id}));
    }
  }
}

export function connectRelay(room,base){
  // v=2: this page may take the room from a forgotten older one. The server before ny45 ignores the query.
  const url=base+(room.host?'/host?v=2&tab='+encodeURIComponent(room.tab):'/play');
  const links=new Map();
  let socket=null;
  let startedAt=0;
  let heardAt=0;
  let probe=null;                    // { at, limit } while a heartbeat has no answer
  let patience=ANSWER_MS;            // grows when connections die one after another
  let failures=0;                    // attempts in a row that never reached the room
  let wokeAt=-Infinity;
  let retry=null;
  let replaced=false;
  let wasLive=false;
  let taking=false;                  // «Вести отсюда» is pressed, the room is not ours yet

  function open(){
    clearTimeout(retry);
    retry=null;
    probe=null;
    startedAt=heardAt=Date.now();
    const current=socket=new WebSocket(taking?url+'&take=1':url);
    current.onmessage=event=>{
      if(current!==socket)return;
      heardAt=room.heardAt=Date.now();
      probe=null;
      if(heardAt-startedAt>STABLE_MS)patience=ANSWER_MS;
      receive(JSON.parse(event.data));
    };
    current.onclose=event=>{ if(current===socket)lost(event.code); };
  }

  function attach(id){
    links.get(id)?.close(false);
    const link=new RelayLink(socket,id,()=>links.delete(id),abandon);
    links.set(id,link);
    if(!room.host)room.link=link;
    room.watch(link);
    link.handlers.get('open')();
  }

  function receive(msg){
    if(msg.type==='ready'){
      failures=0;
      if(room.host){
        const current=socket;
        room.relayBroadcast=msg.broadcast
          ? (data=>{ if(current.readyState===1)current.send(JSON.stringify({type:'data',to:'*',data})); })
          : null;
        wasLive=true;
        taking=false;
        room.occupied(false);
        if(room.rival){ room.rival=false; room.transport.onTakeover?.(); }
        room.returned();
        room.status('LIVE · Игра открыта для участников','online');
      }else attach('host');
    }else if(msg.type==='waiting'){
      failures=0;
      links.get('host')?.close(false);
      room.status('Ожидаем ведущего…','waiting');
    }else if(msg.type==='join')attach(msg.id);
    else if(msg.type==='leave')links.get(msg.id)?.close(false);
    else if(msg.type==='data')links.get(msg.id||'host')?.handlers.get('data')?.(msg.data);
  }

  // code: the close code, or 0 when this side gave up on a silent socket.
  function lost(code){
    const early=heardAt===startedAt;
    socket=null;
    probe=null;
    if(room.host){
      room.relayBroadcast=null;
      room.away();
    }
    for(const link of [...links.values()])link.close(false);
    if(room.stopped)return;
    if(code===4003){
      // Another tab with this tab's id. Coming back would throw it out in turn.
      replaced=room.rival=true;
      taking=false;
      room.occupied(true);
      room.status('Игра открыта в другой вкладке или на другом устройстве.','waiting');
      return;
    }
    if(code===4001 && !wasLive)room.rival=true;
    if(code===4001){ taking=false; room.occupied(true); }
    room.status(code!==4001?'Восстанавливаем связь…'
      :wasLive?'Восстанавливаем связь… Сервер ещё держит прежнее соединение, не закрывайте страницу.'
      :'Ведущий уже подключён в другой вкладке или на другом устройстве.','restoring');
    retry=setTimeout(open,pause(code,early));
  }

  function pause(code,early){
    if(code===4001)return 3000+Math.random()*1500;
    if(early)return Math.min(4000,1000*2**failures++)+Math.random()*1000;
    if(!code || room.host || Date.now()-wokeAt<3000)return 0;
    return Math.random()*1500;       // the server has dropped everyone, not just this phone
  }

  function abandon(){
    const dead=socket;
    if(!dead)return;
    lost(0);
    dead.close();
  }

  function check(limit=patience){
    if(socket?.readyState!==1)return;
    if(probe)probe.limit=Math.min(probe.limit,limit);
    else{
      probe={at:Date.now(),limit};
      socket.send('{"type":"heartbeat"}');
    }
  }

  function tick(){
    if(!socket)return;
    const now=Date.now();
    if(socket.readyState!==1){
      if(now-startedAt>CONNECT_MS)abandon();
    }else if(probe){
      if(!room.host && now-probe.at>DOUBT_MS)room.status('Восстанавливаем связь…','restoring');
      if(now-probe.at<=probe.limit)return;
      // After a long pause of the page the answer may be waiting in the queue.
      const asked=probe;
      setTimeout(()=>{
        if(probe!==asked)return;
        patience=Math.min(patience*2,ANSWER_MAX_MS);
        abandon();
      },50);
    }else if(now-heardAt>(room.host||links.size?QUIET_MS:IDLE_QUIET_MS))check();
  }

  // Only by the host's own hand: tabs must never take the room from each other in turn.
  function takeOver(){
    taking=true;
    replaced=false;
    room.occupied(false);
    room.status('Забираем комнату…','restoring');
    const waiting=socket;
    socket=null;
    waiting?.close();
    open();
  }

  // The screen is on again, the tab is in front, or the device has a network.
  function wake(){
    if(room.stopped || replaced)return;
    wokeAt=Date.now();
    if(!socket)open();
    else if(socket.readyState===1)check(Math.min(patience,WAKE_ANSWER_MS));
    else if(wokeAt-startedAt>2000)abandon();
  }
  addEventListener('online',wake);
  document.addEventListener('visibilitychange',()=>{ if(document.visibilityState==='visible')wake(); });

  const timer=setInterval(tick,TICK_MS);
  addEventListener('pagehide',()=>{
    clearInterval(timer);
    clearTimeout(retry);
    socket?.close();
  });
  open();
  return { check, takeOver, get socket(){return socket;}, get asking(){return !!probe;} };
}
