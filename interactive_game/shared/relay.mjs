class RelayLink {
  constructor(socket,id,remove){
    this.socket=socket;
    this.id=id;
    this.remove=remove;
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
      if(this.id==='host')this.socket.close();
      else this.socket.send(JSON.stringify({type:'drop',to:this.id}));
    }
  }
}

export function connectRelay(room,base){
  const socket=new WebSocket(base+(room.host?'/host':'/play'));
  const links=new Map();
  let last=Date.now();
  function attach(id){
    if(links.has(id))return;
    const link=new RelayLink(socket,id,()=>links.delete(id));
    links.set(id,link);
    if(!room.host)room.link=link;
    room.watch(link,text=>room.status(text));
    link.handlers.get('open')();
  }
  socket.onmessage=event=>{
    last=Date.now();
    const msg=JSON.parse(event.data);
    if(msg.type==='ready'){
      if(room.host){
        room.relayBroadcast = msg.broadcast
          ? (data => { if(socket.readyState===1) socket.send(JSON.stringify({type:'data',to:'*',data})); })
          : null;
        room.status('LIVE · Игра открыта для участников',true);
      } else attach('host');
    }else if(msg.type==='waiting'){
      links.get('host')?.close(false);
      room.status('Ожидаем ведущего…');
    }else if(msg.type==='join')attach(msg.id);
    else if(msg.type==='leave')links.get(msg.id)?.close(false);
    else if(msg.type==='data')links.get(msg.id||'host')?.handlers.get('data')?.(msg.data);
  };
  const timer=setInterval(()=>{
    if(Date.now()-last>45000) socket.close();
    else if(socket.readyState===1)socket.send('{"type":"heartbeat"}');
  },15000);
  const close=()=>socket.close();
  addEventListener('pagehide',close);
  socket.onclose=event=>{
    clearInterval(timer);
    removeEventListener('pagehide',close);
    if(room.host)room.relayBroadcast=null;
    for(const link of links.values())link.close(false);
    if(room.stopped)return;
    room.status(event.code===4001?'Ведущий уже подключён. Закройте прежнюю вкладку ведущего.':'Восстанавливаем связь…');
    room.retry=setTimeout(()=>{if(!room.stopped)connectRelay(room,base);},3000+Math.random()*1500);
  };
}
