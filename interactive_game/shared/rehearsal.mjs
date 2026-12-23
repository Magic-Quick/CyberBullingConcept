// Same-browser rehearsal only. Use BrowserRoom's normal vote and contest protocol.
export function rehearse(room) {
  const channel = new BroadcastChannel(room.id);
  const self = room.host ? 'host' : crypto.randomUUID();
  const links = new Map();
  function connect(id) {
    const events = new Map();
    const link = {
      open: true,
      on: (type, fn) => events.set(type, fn),
      send: data => channel.postMessage({ from: self, to: id, data }),
      receive: data => events.get('data')(data),
      close() {
        if (!link.open) return;
        link.open = false;
        links.delete(id);
        events.get('close')();
      },
    };
    links.set(id, link);
    if (!room.host) room.link = link;
    room.watch(link);
    events.get('open')();
    return link;
  }
  channel.onmessage = ({ data: { from, to, data } }) => {
    if (to !== self || room.host === (from === 'host')) return;
    if (data.type === 'bye') return links.get(from)?.close();
    if (data.type === 'hello') {
      if (!room.host) links.get(from)?.close();
      if (!links.has(from)) connect(from);
      return;
    }
    (links.get(from) || connect(from)).receive(data);
  };
  if (room.host) room.status('Репетиция · пульты в этом браузере', 'online');
  const greet = () => channel.postMessage({from:self, to:'host', data:{type:'hello'}});
  if (!room.host) greet();
  const timer = setInterval(()=>{
    if (!room.host && !room.link?.open) greet();
  }, 1000);
  addEventListener('pagehide',()=>{
    clearInterval(timer);
    for (const link of links.values()) link.send({type:'bye'});
    channel.close();
  }, {once:true});
}
