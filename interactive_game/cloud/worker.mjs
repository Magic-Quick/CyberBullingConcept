import { DurableObject } from 'cloudflare:workers';

export default {
  fetch(request, env) {
    const url = new URL(request.url);
    if (request.headers.get('Origin') !== 'https://magic-quick.github.io') return new Response('Forbidden',{status:403});
    if (request.headers.get('Upgrade') !== 'websocket' || !['/host','/play'].includes(url.pathname))
      return new Response('WebSocket required',{status:426});
    return env.GAME.getByName('playbox-2027').fetch(request);
  }
};

// The host owns the game state. Only the authenticated socket of each connection
// can address its peer. Never forward a controller-supplied sender id.
export class GameRoom extends DurableObject {
  host() { return this.ctx.getWebSockets('host').find(s=>s.readyState===1 && !s.deserializeAttachment()?.replaced); }
  send(s,data) { if(s?.readyState===1) s.send(JSON.stringify(data)); }
  fetch(request) {
    const url=new URL(request.url);
    const host=url.pathname==='/host';
    // The host's tab names itself (shared/relay.mjs); older pages do not.
    const tab=host && url.searchParams.get('tab')?.slice(0,64) || null;
    // Pages before 24.12.2026 do not say this. One of them, forgotten in some browser, held the room for two days.
    const current=host && url.searchParams.get('v')==='2';
    // «Вести отсюда»: the host has confirmed taking the room from whoever holds it.
    const take=host && url.searchParams.get('take')==='1';
    const [client,socket]=Object.values(new WebSocketPair());
    const response=new Response(null,{status:101,webSocket:client});
    const present=host && this.host();
    const holder=present && present.deserializeAttachment();
    if(present && (take || tab && holder.tab===tab || current && !holder.current)){
      // The same tab over a new network: its old connection is dead, but may
      // take minutes to look so. Or a forgotten old page, or a tab the host has left
      // on another device: 4003 stops it for good.
      // Remotes sign in again, as after any host break.
      present.serializeAttachment({...holder,replaced:true});
      present.close(4003,'Replaced');
      for(const player of this.ctx.getWebSockets('player'))this.send(player,{type:'waiting'});
    }else if(present){
      socket.accept();
      socket.close(4001,'Host already present');
      return response;
    }
    const id=host?'host':crypto.randomUUID();
    this.ctx.acceptWebSocket(socket,[host?'host':'player', 'id:'+id]);
    socket.serializeAttachment(host?{id,tab,current}:{id});
    if(host){
      this.send(socket,{type:'ready',broadcast:true});
      for(const player of this.ctx.getWebSockets('player')) this.join(socket,player);
    } else if(this.host()) this.join(this.host(),socket);
    else this.send(socket,{type:'waiting'});
    return response;
  }
  join(host,player){
    this.send(host,{type:'join',id:player.deserializeAttachment().id});
    this.send(player,{type:'ready'});
  }
  webSocketMessage(socket,raw){
    if(typeof raw!=='string'||raw.length>262144) return socket.close(1009,'Message too large');
    let msg;
    try{msg=JSON.parse(raw);}catch{return;}
    if(msg?.type==='heartbeat')return this.send(socket,{type:'alive'});
    const {id}=socket.deserializeAttachment();
    if(id==='host'){
      if(this.host()!==socket || typeof msg?.to!=='string')return;
      if(msg.to==='*' && msg.type==='data'){
        const serialized=JSON.stringify({type:'data',id:'host',data:msg.data});
        for(const player of this.ctx.getWebSockets('player')) if(player.readyState===1) player.send(serialized);
        return;
      }
      if(msg.to.length!==36)return;
      const target=this.ctx.getWebSockets('id:'+msg.to)[0];
      if(msg.type==='drop')target?.close(4002,'Reconnect');
      else this.send(target,{type:'data',data:msg.data});
    }else if(['register','vote','ping','pong'].includes(msg?.data?.type)&&raw.length<4096){
      this.send(this.host(),{type:'data',id,data:msg.data});
    }
  }
  webSocketClose(socket){
    const {id}=socket.deserializeAttachment();
    if(id==='host'){
      if(!this.host())for(const player of this.ctx.getWebSockets('player'))this.send(player,{type:'waiting'});
    }else this.send(this.host(),{type:'leave',id});
  }
  webSocketError(socket){socket.close(1011,'Reconnect');this.webSocketClose(socket);}
}
