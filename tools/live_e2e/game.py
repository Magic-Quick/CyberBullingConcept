"""Одна игра конкурса рисунков от входа до победителя. Запускает run.py."""
import asyncio, json, random, sys, time, uuid
from playwright.async_api import async_playwright
import websockets
NAME, PORT, BOTS, FILM = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]), sys.argv[4]=='film'
SP=sys.argv[6]+'/'
BASE='http://127.0.0.1:'+sys.argv[5]+'/interactive_game/'; REAL='wss://playbox-live-2027.yber-ulling-oncept.workers.dev'
rnd=random.Random(7); T0=time.time(); fails=[]
def log(*a): print(f'[{NAME} {time.time()-T0:5.1f}s]',*a,flush=True)
def check(ok,what): log('OK  ' if ok else 'FAIL',what); (ok or fails.append(what))
painted=lambda px:sum(c!='0' for c in px)
duels=[]; finals={}; offline=[]
STATE="()=>{const s=JSON.parse(sessionStorage.getItem('plbx-ny27-8139be-playbox-live-2027')||'null');return s&&{players:s.players.map(p=>({id:p.id,name:p.name})),contest:s.contest}}"

GEO="""()=>{const st=document.getElementById('contestStage'); const L=[...st.querySelectorAll('.show-card,.show-rest>div,.show-gold,.stage-card')].filter(e=>e.offsetParent!==null||e.getClientRects().length);
return L.map(e=>{const full=e.getBoundingClientRect(); let l=full.left,t=full.top,r=full.right,b=full.bottom;
 for(const c of e.querySelectorAll('*')){const q=c.getBoundingClientRect(); l=Math.min(l,q.left);t=Math.min(t,q.top);r=Math.max(r,q.right);b=Math.max(b,q.bottom);}
 let L=l,T=t,R=r,B=b; for(let p=e.parentElement;p;p=p.parentElement){const s=getComputedStyle(p); if(s.overflow!=='visible'||p===st){const q=p.getBoundingClientRect(); L=Math.max(L,q.left);T=Math.max(T,q.top);R=Math.min(R,q.right);B=Math.min(B,q.bottom);}}
 const vis=Math.max(0,R-L)*Math.max(0,B-T)/((r-l)*(b-t)); const cv=e.querySelector('canvas').getBoundingClientRect(); return {vis:Math.round(vis*100),side:Math.round(cv.width),h:Math.round(cv.height),text:e.innerText.replace(/\\s+/g,' ').trim()}})}"""
PHONE='''()=>{const s=document.querySelector('#contestView .screen').getBoundingClientRect(); return [...document.querySelectorAll('#contestView [data-id]')].map(b=>{const r=b.getBoundingClientRect(),e=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
 return [r.left>=s.left-1&&r.right<=s.right+1&&r.top>=s.top-1&&r.bottom<=s.bottom+1&&r.top>=0&&r.bottom<=innerHeight&&(b.contains(e)||b.disabled),Math.round(r.width)]})}'''
async def geo(host,n,what):
    for w,hh in ((1600,900),(1280,720),(1920,1080)):
        await host.set_viewport_size({'width':w,'height':hh}); await asyncio.sleep(.35)
        g=await host.evaluate(GEO); check(len(g)==n and all(x['vis']>=99 for x in g),f'{what} {w}x{hh}: видно целиком {sum(x["vis"]>=99 for x in g)} из {n}: '+', '.join(f"{x['side']}x{x['h']}px «{x['text']}» {x['vis']}%" for x in g))
    await host.set_viewport_size({'width':1600,'height':900}); await asyncio.sleep(.3)

class Bot:
    def __init__(s,i): s.i=i; s.name=f'Тест {i:02d}'; s.n=0; s.wait={}; s.task=None; s.fin=None; s.key=None; s.did=set(); s.id=None; s.dead=False; s.neg={}
    async def ask(s,m):
        s.n+=1; f=s.wait[s.n]=asyncio.get_running_loop().create_future()
        await s.ws.send(json.dumps({'type':'data','to':'host','data':{**m,'id':s.n}})); return await asyncio.wait_for(f,8)
    act=lambda s,a:s.ask({'type':'vote','optionId':{'contest':a}})
    async def run(s):
        try:
            async with websockets.connect(f'ws://127.0.0.1:{PORT}/play') as s.ws:
                async for raw in s.ws:
                    m=json.loads(raw)
                    if m['type']=='ready': asyncio.create_task(s.reg())
                    d=m.get('data') or {}
                    t=d.get('type')
                    if t=='ping': await s.ws.send(json.dumps({'type':'data','to':'host','data':{'type':'pong'}}))
                    elif t=='reply' and d['id'] in s.wait: s.wait.pop(d['id']).set_result(d['result'])
                    elif t=='contest_task': s.task=d['view']
                    elif t=='contest_shared': s.fin=d['view']
                    elif t=='state': asyncio.create_task(s.step(d['snapshot'].get('contest')))
        except Exception as e:
            if not s.dead: log('бот',s.name,repr(e))
    async def reg(s): r=await s.ask({'type':'register','name':s.name,'tab':str(uuid.uuid4())}); s.id=r.get('player',{}).get('id'); 
    async def step(s,c):
        if not c or not s.id: return
        k=(c['phase'],c.get('round'))
        if k in s.did: return
        if c['phase']=='collect':
            s.did.add(k)
            if s.i==1: return                                   # не рисует
            n=3 if s.i==2 else 6+(s.i*7)%38                     # №2 закрасил всего 3 клетки
            await asyncio.sleep(rnd.uniform(1,16)); cells=['0']*64
            for j in rnd.sample(range(64),n): cells[j]=rnd.choice('123456789ABCDEF')
            r=await s.act({'type':'submit','payload':{'px':''.join(cells)}}); 
            if not r['ok']: fails.append('submit '+str(r))
        elif c['phase']=='review' and s.task and s.task.get('task',{}).get('round')==c['round'] and len(s.task['task']['pair'])==2:
            s.did.add(k); pair=s.task['task']['pair']; await asyncio.sleep(rnd.uniform(.4,2.5))
            if s.i==5 and c['round']==4: s.dead=True; offline.append(s.name); await s.ws.close(); return
            if s.i==6: return                                   # не голосует в парах
            a=max(pair,key=lambda e:painted(e['px'])); 
            if rnd.random()<.15: a=rnd.choice(pair)
            r=await s.act({'type':'duel','winnerId':a['id']})
            if r['ok']: duels.append((c['round'],s.id,a['id']))
            if s.i==7 and 'twice' not in s.neg:
                s.neg['twice']=(await s.act({'type':'duel','winnerId':a['id']})).get('error')
                
        elif c['phase']=='finale' and c.get('open') and s.fin and s.fin.get('finalists'):
            s.did.add(k); await asyncio.sleep(rnd.uniform(.5,5))
            f=s.fin['finalists']; r={'ok':False}
            for e in sorted(f,key=lambda e:-painted(e['px'])*(1+rnd.uniform(-.25,.25))):
                r=await s.act({'type':'final_vote','entryId':e['id']})
                if r['ok']: finals[s.id]=e['id']; break
                s.neg['own']=r.get('error')

async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(args=['--mute-audio','--autoplay-policy=no-user-gesture-required'])
    errs=[]
    async def page(url,vp,tag,store=None):
        c=await b.new_context(viewport=vp,has_touch=tag!='ведущий'); 
        async def room(route):
            r=await route.fetch(); t=await r.text(); assert REAL in t
            await route.fulfill(response=r,body=t.replace(REAL,f'ws://127.0.0.1:{PORT}'))
        await c.route('**/shared/room.mjs*',room); await c.route_web_socket(REAL+'/**',lambda ws:ws.close())
        g=await c.new_page(); g.on('pageerror',lambda e:errs.append(f'{tag}: {e}')); 
        g.on('console',lambda m:errs.append(f'{tag}: {m.text[:200]}') if m.type=='error' else None)
        await g.goto(url); return g
    host=await page(BASE+'host.html?room=main',{'width':1600,'height':900},'ведущий')
    await host.wait_for_function("document.querySelector('#modeBadgeText').textContent.includes('LIVE')",timeout=30000)
    if await host.evaluate("()=>!document.getElementById('muteBtn').textContent.includes('ВЫКЛ')"): await host.evaluate("document.getElementById('muteBtn').click()")
    names=['Аня Тест','Борис Тест','Вера Тест','Гена Тест']; rows=[2,7,4,3]; phones=[]
    SIZES=dict(zip(names,((390,844),(360,640),(820,1180),(1280,720))))
    async def join(n):
        g=await page(BASE+'play.html?room=main',{'width':SIZES[n][0],'height':SIZES[n][1]},n); await g.fill('#slackNameInput',n)
        await g.click('#startGameBtn:enabled',timeout=20000); await g.wait_for_selector('#registerView',state='hidden',timeout=15000); return g
    phones=await asyncio.gather(*(join(n) for n in names)); bots=[Bot(i) for i in range(1,BOTS+1)]; tasks=[asyncio.create_task(x.run()) for x in bots]
    for _ in range(60):
        st=await host.evaluate(STATE)
        if st and len(st['players'])==4+BOTS: break
        await asyncio.sleep(.25)
    ids={x['name']:x['id'] for x in st['players']}; check(len(ids)==4+BOTS,f'вошли {len(ids)} игроков из {4+BOTS}')
    if FILM:
        await host.evaluate("()=>{const t=document.getElementById('adminPanelToggle'); if(!t.checked)t.click()}")
        btns=await host.evaluate("()=>[...document.querySelectorAll('#hostAdminBar button')].map(b=>b.textContent.trim()).filter(Boolean)"); log('кнопки админа',btns[:14])
        await host.evaluate("document.getElementById('jumpPrologueBtn').click()")
        await host.wait_for_function("document.querySelector('#chroniclesEmbed iframe')?.contentDocument?.querySelector('.chronicles-game')||[...document.querySelectorAll('iframe')].some(f=>f.contentDocument?.querySelector('.chronicles-game'))",timeout=60000)
        await asyncio.sleep(4)
        await host.evaluate("()=>{const d=[...document.querySelectorAll('iframe')].find(f=>f.contentDocument?.querySelector('.chronicles-game')).contentDocument; d.dispatchEvent(new d.defaultView.CustomEvent('chronicles-jump-scene',{detail:{sceneId:'NY-PERSONAL-8'}}))}")
    else:
        await host.evaluate("()=>{const t=document.getElementById('adminPanelToggle'); if(!t.checked)t.click()}")
        await host.click('#contestBtn'); await host.click('[data-contest=pixel]'); await host.click('#contestControls [data-action=open]',timeout=10000)
    manual=not FILM
    if FILM:   # конкурс стартует сам на рассказе Лорда, либо фильм встаёт на «Продолжить» и ждёт ведущего
        FP="()=>{const s=JSON.parse(sessionStorage.getItem('plbx-ny27-8139be-playbox-live-2027')); const d=[...document.querySelectorAll('iframe')].find(f=>f.contentDocument?.querySelector('.chronicles-game')).contentDocument; return s.contest?'auto':d.querySelector('.chronicles-game').dataset.phase==='host'?'host':''}"
        for _ in range(240):
            how=await host.evaluate(FP)
            if how: break
            await asyncio.sleep(.25)
        manual=how!='auto'; log('старт из фильма:','сам' if not manual else 'кнопкой ведущего на паузе')
        if manual: await host.click('#contestBtn'); await host.click('[data-contest=pixel]'); await host.click('#contestControls [data-action=open]',timeout=10000)
    try: await host.wait_for_function("()=>JSON.parse(sessionStorage.getItem('plbx-ny27-8139be-playbox-live-2027')).contest?.data.phase==='collect'",timeout=45000)
    except Exception:
        await host.screenshot(path=SP+f'{NAME}_stuck.png'); log('конкурс не начался'); raise
    log('рисование началось')
    async def draw(g,n):
        e=g.locator('.pixel-editor'); await e.wait_for(timeout=15000); await g.click('[data-color="4"]'); r=await e.bounding_box(); u=r['width']/8
        for y in range(n):
            await g.mouse.move(r['x']+u/2,r['y']+u*(y+.5)); await g.mouse.down(); await g.mouse.move(r['x']+u*7.5,r['y']+u*(y+.5),steps=4); await g.mouse.up()
    await asyncio.gather(*(draw(g,n) for g,n in zip(phones,rows))); await asyncio.sleep(4)
    if manual: await asyncio.sleep(18 if BOTS else 0); await host.click('#contestControls [data-action=next]')
    await phones[1].screenshot(path=SP+f'{NAME}_1_phone.png'); await host.screenshot(path=SP+f'{NAME}_1_host.png')
    seen={}; shot=set(); tstart={}; skip=False; votedf=set(); reloaded=False; last=None; dataAll={}
    end=time.time()+170
    while time.time()<end:
        st=await host.evaluate(STATE); c=st['contest'] and st['contest']['data']
        if not c: break
        last=c; ph=c['phase']; r=c.get('review'); k=(ph,r['round'] if ph=='review' else 0)
        px={e['id']:e['payload']['px'] for e in c['entries']}
        if k not in tstart: tstart[k]=time.time(); log('этап',ph,f"{k[1]}/{r['rounds']}" if ph=='review' else '')
        if ph=='review':
            for x,t in r['tasks'].items(): seen[(k[1],x)]=t
        if ph in('review','finale'):
            if FILM and k==('review',3) and not reloaded:
                reloaded=True; asyncio.create_task(phones[3].reload()); log('Гена перезагрузил пульт')
            async def vote(i,g):
                try:
                    if ph=='review' and (k[1],ids[names[i]]) in dataAll: return
                    if ph=='finale' and i in votedf: return
                    if ph=='review' and i==3 and k[1]==2: return     # Гена пропускает раунд 2
                    s='#contestView [data-id]'
                    L=await g.evaluate("s=>[...document.querySelectorAll(s)].map(b=>({id:b.dataset.id,off:b.disabled,p:b.classList.contains('is-picked')}))",s)
                    if ph=='review' and sorted(x['id'] for x in L)!=sorted(r['tasks'].get(ids[names[i]],['-'])): return
                    L2=[x for x in L if not x['off']]
                    if not L2: return
                    if i==0 and k not in shot: shot.add(k); await g.screenshot(path=SP+f'{NAME}_{ph}{k[1]}_phone.png')
                    w=max(L2,key=lambda x:painted(px[x['id']]))['id']; await g.click(f'#contestView [data-id="{w}"]',timeout=1500)
                    if ph=='review': dataAll[(k[1],ids[names[i]])]=w
                    else: votedf.add(i); finals[ids[names[i]]]=w; dataAll[('own',i)]=[x['id'] for x in L if x['off']]; dataAll[('cards',i)]=len(L)
                except Exception as e: log('пульт',names[i],k,str(e)[:120])
            if ph=='finale' and 'hf' not in shot:
                await asyncio.sleep(max(0,2.8-(time.time()-tstart[k]))); shot.add('hf'); await geo(host,len(c['finalists']),'финал'); await host.screenshot(path=SP+f'{NAME}_finale_host.png')
                for i,g in enumerate(phones):
                    q=await g.evaluate(PHONE); check(len(q)==len(c['finalists']) and all(x[0] for x in q),f'финал на пульте {SIZES[names[i]]}: видно и нажимается {sum(x[0] for x in q)} из {len(c["finalists"])}, сторона {min(x[1] for x in q) if q else 0}px')
            await asyncio.gather(*(vote(i,g) for i,g in enumerate(phones)))
            if ph=='review' and k[1]==1 and 'h' not in shot: shot.add('h'); await host.screenshot(path=SP+f'{NAME}_review_host.png')
        if FILM and 'stage' not in shot and not await host.evaluate("document.getElementById('contestStage').classList.contains('hidden')"): shot.add('stage'); log('холст вышел на большой экран, этап',ph); await asyncio.sleep(0)
        if ph=='reveal': break
        await asyncio.sleep(.12)
    c=last; r=c['review']; owner={e['id']:e['authorId'] for e in c['entries']}; nm={v:n for n,v in ids.items()}
    await asyncio.sleep(3); await geo(host,len(c['results']),'итог'); await host.screenshot(path=SP+f'{NAME}_reveal_host.png'); await phones[0].screenshot(path=SP+f'{NAME}_reveal_phone.png')
    ks=list(tstart); log('длительность',{f'{a[0]}{a[1] or ""}':round(tstart[ks[i+1]]-tstart[a],1) for i,a in enumerate(ks[:-1])})
    check(c['phase']=='reveal','дошли до итога')
    n=4+BOTS; exp=3 if n<=10 else 4 if n<=20 else 5 if n<=30 else 6 if n<=50 else 7
    check(r['rounds']==exp and len([1 for a in tstart if a[0]=='review'])==exp,f"раундов {r['rounds']}, ожидалось {exp}")
    check(all(owner[e]!=x for (_,x),t in seen.items() for e in t),'никому не дали свою работу')
    pairs=[(x,tuple(sorted(t))) for (_,x),t in seen.items()]; rep=len(pairs)-len(set(pairs)); log('повторов пары у одного игрока:',rep)
    live=[e['id'] for e in c['entries'] if not e['out']]; sh=[r['shows'].get(e,0) for e in live]; check(max(sh)-min(sh)<=2,f'показов на работу: {min(sh)}–{max(sh)}, работ {len(live)} из {len(c["entries"])}')
    wins={}
    for _,_,w in duels: wins[w]=wins.get(w,0)+1
    for q,w in dataAll.items():
        if q[0] not in('own','cards'): wins[w]=wins.get(w,0)+1
    diff={e:(wins.get(e,0),r['wins'].get(e,0)) for e in set(wins)|set(r['wins']) if wins.get(e,0)!=r['wins'].get(e,0)}
    check(not diff,f'голоса в парах сошлись: {sum(wins.values())} отдано, {sum(r["wins"].values())} учтено {diff or ""}')
    fe=min(len(live),10,max(6,-(-n//10))); check(len(c['finalists'])==fe,f'финалистов {len(c["finalists"])}, ожидалось {fe}')
    top=sorted(live,key=lambda e:(-r['elo'][e],-r['wins'].get(e,0),int(e[1:])))[:fe]; check(top==c['finalists'],'в финале лучшие по рейтингу')
    check(c['finalVotes']==finals,f'голоса финала сошлись: {len(finals)} отдано, {len(c["finalVotes"])} учтено')
    cnt={}
    for e in finals.values(): cnt[e]=cnt.get(e,0)+1
    log('финал:',[(nm[owner[e]],painted(px[e]),'клеток, рейтинг',round(r['elo'][e]),'голосов',cnt.get(e,0)) for e in c['finalists']])
    best=max(cnt.values(),default=0); check(cnt.get(c['winner']['id'])==best,f"победитель {c['winner']['authorName']}, голосов {c['winner']['votes']}")
    b0=max(live,key=lambda e:painted(px[e])); log('объективно лучшая работа:',nm[owner[b0]],painted(px[b0])); 
    for i,x in enumerate(names):
        m=[e for e in live if owner[e]==ids[x]]; check(len(m)==1 and painted(px[m[0]])==rows[i]*8,f'рисунок {x} дошёл без потерь'); 
        f=[e for e in c['finalists'] if owner[e]==ids[x]]; check(dataAll.get(('own',i))==f,f'{x}: своя работа в финале закрыта ({len(f)}), карточек {dataAll.get(("cards",i))}')
    if BOTS: log('запреты:',{x.name:x.neg for x in bots if x.neg},'ушёл:',offline)
    txt=await asyncio.gather(*(g.inner_text('#contestView') for g in phones)); check(all(c['winner']['authorName'] in t for t in txt),'победитель показан на всех пультах')
    # продолжаем игру
    await host.evaluate("document.querySelector('#contestControls [data-action=finish]').click()"); await asyncio.sleep(2)
    st=await host.evaluate(STATE); check(not st['contest'],'конкурс закрыт, игра продолжается')
    if FILM: 
        s=await host.evaluate("()=>{const d=[...document.querySelectorAll('iframe')].find(f=>f.contentDocument?.querySelector('.chronicles-game')).contentDocument; return document.getElementById('contestStage').classList.contains('hidden')+' '+d.querySelector('.chronicles-game').dataset.phase}"); log('фильм после конкурса:',s); await host.screenshot(path=SP+f'{NAME}_after_host.png')
    log('ошибки страниц:',sorted(set(errs))[:8]); log('ИТОГ:','ВСЁ ПРОШЛО' if not fails else f'ПРОБЛЕМЫ {fails}')
    for t in tasks: t.cancel()
    await b.close()
asyncio.run(main())
sys.exit(1 if fails else 0)
