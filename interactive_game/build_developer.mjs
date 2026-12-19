import fs from 'node:fs';
import {lines as verdicts} from './shared/verdict.mjs';
const originals={
 'lord-arena':'interactive/new_year_2027/video/lord_arena_beating_gorin_v2.mp4',
 r1:'interactive/new_year_2027/video/r1_boxie_vault_v1.mp4',
 r2:'visual/generated/NewYear2027/r2_mamusin_cuckold_claude_raw.mp4',
 r3:'visual/generated/NewYear2027/r3_gosuslugi_devours_claude_raw.mp4',
 end1:'visual/generated/NewYear2027/end1_good_vr_corporate_party_raw.mp4',
 end2:'visual/generated/NewYear2027/end2_neutral_toxie_last_supper_raw.mp4',
 end3:'visual/generated/NewYear2027/end3_bad_reindeer_coders_sleigh_raw.mp4',
};
const videos=new URL('../game-portal/assets/originals/',import.meta.url);
fs.mkdirSync(videos,{recursive:true});
function video(prefix){
 const file=prefix+'.mp4';
 fs.copyFileSync(new URL('../media/'+originals[prefix],import.meta.url),new URL(file,videos));
 return '<video controls playsinline preload="none" aria-label="Иллюстрация сцены" src="assets/originals/'+file+'"></video>';
}
const shots=new URL('../media/slack_screenshots/new_year_2027/',import.meta.url);
const destination=new URL('../game-portal/assets/context/',import.meta.url);
fs.mkdirSync(destination,{recursive:true});
function shot(name,label){
 const file=name+'.png',base=file.split('/').pop();
 fs.copyFileSync(new URL(file,shots),new URL(base,destination));
 const src='assets/context/'+base;
 return '<figure><a href="'+src+'" target="_blank" rel="noopener"><img loading="lazy" src="'+src+'" alt="'+label+'"></a><figcaption>'+label+'</figcaption></figure>';
}
const arena=['01_fighting_menu_leaderboard','02_fighting_intro_lord','03_fighting_boxie_oneshot','04_fighting_lord_kick_counter','05_fighting_close_combat','06_fighting_counter_burst'];
const intro=shot('01_intro_fun_fighting','Анонс файтинга в канале #fun')+
 '<div class="arena">'+arena.map((name,i)=>shot('fighting/'+name,['Меню и рейтинг','Выход Лорда','Атака Бокси','Ответный удар','Ближний бой','Контратака'][i])).join('')+'</div>';
const rounds=['02_r1_mascot_credits','03_r2_kukloding','04_r3_gosuslugi'];
const captions=['Выбор имени для маскота и расход кредитов','Как называется наблюдение за работой Клода','Письма от Anthropic и уведомления Госуслуг'];
function reports(i){
 const ids=[i*3,i*3+1,i*3+2,...(i===0?[9]:[])];
 return '<h3>Протокол ИИ-Лорда</h3>'+ids.map((id,k)=>'<aside><b>'+['Победа','Поражение','Верный ответ не выбрали','Ведущий выбрал менее популярный неверный ответ'][k]+'</b><p>'+escape(verdicts[id])+'</p></aside>').join('');
}
const source = fs.readFileSync(new URL('../repo/src/chronicles/new-year-project.md',import.meta.url),'utf8');
const {stops,utterances} = JSON.parse(source.split('```chronicles-config')[1].split('```')[0]);
const escape = s => s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
const remaining = new Map([...source.matchAll(/\[ГОЛОС ЛОРДА ([^\]]+)\]([\s\S]*?)\[КОНЕЦ РЕПЛИКИ\]/g)].map(m=>[m[1],m[2].trim()]));
if(remaining.size!==utterances.length) throw Error('Проверьте количество реплик');
const group = prefix => [...remaining.keys()].filter(id=>id.startsWith(prefix));
function lines(ids) {
  return ids.map(id=>{
    const text=remaining.get(id);
    if(!text) throw Error('Нет уникальной реплики '+id);
    remaining.delete(id);
    return '<p>'+escape(text)+'</p>'+(id==='INTRO.04'?intro:id==='END.NEUTRAL.02'?shot('05_end2_toxie_card','Знакомство с Токси'):'');
  }).join('');
}
const titles=['Пролог','Кто хочет стать миллионером?','Поле чудес','Что? Где? Когда?','Финалы'];
const rules=[
 ['Каждый выбирает A, B, C или D. Итог появится после голосования ведущего и всех подключённых игроков.',
 'Ведущий тоже голосует и видит счётчики. Побеждает вариант с наибольшим числом голосов. При близком счёте ведущий выбирает из лидеров после реплики Лорда.',
 'До 12 голосов включительно близким считается отрыв до одного голоса. Дальше порог равен 10% голосов с округлением до целого. После одного решения начинается история.'],
 ['На пульте видны вопрос и подсказка. Выбранный игрок называет букву или слово вслух.',
 'Ведущий нажимает «Выбрать участника». Получив ответ, вводит одну русскую букву в клетку или заполняет слово целиком. Если буква есть в другом месте, она откроется там без штрафа.',
 'Отсутствующая буква и неверное слово стоят по одной попытке. Повтор буквы, пустой, неполный или некорректный ввод попытку не отнимают. Четвёртая ошибка завершает игру.'],
 ['У каждого одна версия. Её можно менять до решения ведущего. Одинаковые ответы собираются вместе.',
 'Ведущий видит число голосов рядом с каждой версией. Нажатие переносит текст в поле. Можно исправить его или ввести свой вариант и отдельно подтвердить.',
 'Засчитывается один содержательный ответ. Регистр не важен, «ё» равна «е», знаки препинания заменяются пробелами. При промахе Лорд раскрывает ответ.']
];
const labels=i=>({correct:'Верный ответ',near_tie:i===1?'Запасная реплика · голосования нет':'Голоса разделились',exhausted:'Лимит ошибок',letter_correct:'Буква на месте',letter_misplaced:'Буква в другой клетке',letter_wrong:'Такой буквы нет',word_wrong:'Слово не угадано',repeat:'Повтор',empty:'Пустой ввод',invalid:'Недопустимый символ',too_long:'Слишком длинное слово',reveal:'Неверный ответ'});
function section(i,content) {
 return `<details id="s${i}" open><summary>${titles[i]}</summary><article>${content}</article></details>`;
}
let body=section(0,'<h3>В предыдущих сериях</h3>'+lines(group('RECAP.'))+'<h3>Вступление</h3>'+lines(group('INTRO.'))+video('lord-arena'));
stops.forEach(({game:g},i)=>{
 const prefix='R'+(i+1)+'.';
 let html='<section data-mode="rules"><h3>Правила раунда</h3><aside>'+rules[i].map((s,k)=>'<p><b>'+['Пульт','Ведущий','Правила'][k]+'</b> · '+s+'</p>').join('')+'</aside>';
 const introIds=g.introIds.filter(id=>/ВХОД|КОНТЕКСТ/.test(id));
 html+='</section><section data-mode="story"><h3>Подводка</h3>'+lines(introIds)+'</section>';
 html+='<section data-mode="questions"><h3>Вопрос</h3>'+lines(g.introIds.filter(id=>!introIds.includes(id)))+shot(rounds[i]+'_blurred','Фрагмент переписки на экране игроков');
 html+='</section><section data-mode="extra">';
 const reactions={...g.reactions};
 if(g.options) {
   for(const o of g.options){
     const key=o.correct?'correct':'wrong.'+o.id;
     html+='<h3>'+o.id+' · '+escape(o.text)+(o.correct?' ✓ Верно':'')+'</h3>'+lines(reactions[key]);
     delete reactions[key];
   }
 } else html+='<aside><b>Ответ</b> · '+[g.answer,...g.acceptedAnswers??[]].map(escape).join(' / ')+'</aside>';
 for(const [key,ids] of Object.entries(reactions)){
   if(ids.length) html+='<h3>'+labels(i)[key]+(ids.length>1?' · варианты':'')+'</h3>'+lines(ids);
 }
 html+=reports(i)+'</section><section data-mode="story"><h3>История после игры</h3>'+lines([prefix+'ИСТОРИЯ'])+shot(rounds[i]+'_clean',captions[i])+
   (i===0?shot('02b_r1_mascot_finale_clean','Продолжение обсуждения имени и сайта Playbox'):'')+video('r'+(i+1))+'</section>';
 const extra=group(prefix);
 if(extra.length) html+='<section data-mode="extra"><h3>Архив · в текущей игре не звучит</h3>'+extra.map(id=>'<small>'+escape(id)+'</small>'+lines([id])).join('')+'</section>';
 body+=section(i+1,html);
});
body+=section(4,[['GOOD','3 победы'],['NEUTRAL','1–2 победы'],['BAD','0 побед']].map(([key,title],i)=>'<h3>'+title+'</h3>'+lines(group('END.'+key+'.'))+video('end'+(i+1))).join(''));
if(remaining.size) throw Error([...remaining.keys()].join(','));
fs.writeFileSync(new URL('../game-portal/developer.html',import.meta.url),`<!doctype html>
<html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Разработчик · Новый год 2027</title>
<style>
*{box-sizing:border-box}body{margin:auto;max-width:820px;padding:32px 5vw 90px;background:#0b141b;color:#e5ecee;font:17px/1.55 system-ui}
@media(min-width:900px){body{padding-inline:28px}}
a,b,h3,small{color:#ebc58a}h1{font: bold clamp(32px,6vw,52px)/1.1 Georgia;margin-bottom:12px}
nav{display:flex;flex-wrap:wrap;gap:8px;margin:26px 0}nav a,button{background:#192d39;border:1px solid #365361;color:#bce6ed;padding:7px 12px;border-radius:8px;text-decoration:none;font:15px system-ui}
button,summary{cursor:pointer}details{border-top:1px solid #365361;margin-top:16px}summary{font-size:22px;font-weight:bold;padding:16px 0}
aside{background:#132530;padding:12px 18px;border-left:3px solid #82cbd6;margin:18px 0}p{margin:8px 0 14px;white-space:pre-line}h3{margin:26px 0 6px;font-size:17px}a:hover,summary:hover,button:hover{color:white}
video{width:100%;display:block;margin:16px auto}video{aspect-ratio:16/9;background:#03070a;border-radius:8px}
figure{margin:18px 0}figure a,figure img{display:block;width:100%;border-radius:8px;cursor:zoom-in}
figure a:focus-visible,figure a:hover{outline:2px solid #82cbd6;outline-offset:3px}
figcaption{font-size:14px;color:#b5cdd5;margin-top:6px}
.arena{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,210px),1fr));gap:16px}
.arena figure{margin:0}

[hidden]{display:none!important}
#toc{scroll-margin-top:12px}
h2{font: bold 26px Georgia;margin:24px 0 12px}
.modes{position:sticky;top:0;background:#0b141bf5;padding:10px 0;z-index:2;display:flex;gap:5px;border-bottom:1px solid #365361}
.modes a{flex:1;text-align:center;padding:10px 0;color:#bce6ed;text-decoration:none;font-weight:600;border-radius:7px;background:#192d39}
.modes a[aria-current]{background:#92dfdb;color:#092129}
.modes a:hover{outline:1px solid #92dfdb}
details{scroll-margin-top:80px}
nav{margin:14px 0}
.topbar{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:12px;margin-bottom:10px}
.universes-btn{display:inline-flex;align-items:center;gap:6px;padding:8px 14px;border-radius:8px;background:#192d39;border:1px solid #92dfdb;color:#92dfdb;text-decoration:none;font:600 15px system-ui}
.universes-btn:hover{background:#92dfdb;color:#092129}
@media(max-width:520px){.modes a{font-size:14px}summary{font-size:19px}}
</style>
<main><div class="topbar"><a href="./index.html">← К выбору роли</a><a class="universes-btn" href="../universe_explorer/index.html">🌌 Вселенные →</a></div>
<h1>Сценарий выпуска</h1>
<h2 id="toc">Оглавление</h2>
<div class="modes" role="navigation" aria-label="Что вычитать">
<a href="#all">Всё</a><a href="#rules">Правила</a><a href="#story">Сюжет</a><a href="#questions">Вопросы</a>
</div>
<nav aria-label="Перейти к разделу"></nav>
<button type="button">Свернуть всё</button>
<details id="general" open><summary>Общие правила</summary><aside><b>Кто попадает в протокол</b><p>Первым автором считается тот, чей ответ первым получил ведущий. Смена голоса сохраняет авторство. Поддержка фиксируется в момент принятия ответа. Предложения с пультов сами по себе не расходуют попытки.</p>
<p>При победе Лорд отмечает авторов принятых версий и их сторонников. В «Поле чудес» учитываются и открытые буквы. При поражении в протокол попадают только принятые ошибки. Если верная версия уже звучала, Лорд показывает её автора и сколько секунд оставалось до решения.</p></aside>
<p>Ведущий запускает просмотр на общем экране. Участники входят под своими именами с телефонов. После пролога идут три игры. За каждую победу команда получает одно очко.</p>
</details>
${body}</main>
<script>
const blocks=[...document.querySelectorAll('details')],button=document.querySelector('button');
const modes=[...document.querySelectorAll('.modes a')],nav=document.querySelector('nav');
const visible=()=>blocks.filter(d=>!d.hidden);
const sync=()=>button.textContent=visible().some(d=>d.open)?'Свернуть всё':'Раскрыть всё';
blocks.forEach(d=>d.ontoggle=()=>{
 if(!d.open)d.querySelectorAll('video').forEach(v=>v.pause());
 sync();
});
button.onclick=()=>{const open=!visible().some(d=>d.open);visible().forEach(d=>d.open=open);sync()};
let current;
function show(){
 const [key,id]=location.hash.slice(1).split('/');
 const mode=modes.some(a=>a.hash==='#'+key)?key:'all';
 const target=blocks.find(d=>d.id===(id||key));
 if(mode!==current){
  current=mode;
  document.querySelectorAll('video').forEach(v=>v.pause());
  modes.forEach(a=>{if(a.hash==='#'+mode)a.setAttribute('aria-current','page');else a.removeAttribute('aria-current')});
  document.querySelectorAll('[data-mode]').forEach(s=>s.hidden=mode!=='all'&&s.dataset.mode!==mode);
  blocks.forEach(d=>{
   d.hidden=mode!=='all'&&(d.id==='general'?mode!=='rules':d.id==='s0'||d.id==='s4'?mode!=='story':false);
   d.open=!d.hidden;
  });
  nav.replaceChildren(...visible().map(d=>{
   const a=document.createElement('a');
   a.href='#'+mode+'/'+d.id;
   a.textContent=d.querySelector('summary').textContent;
   a.onclick=()=>{d.open=true;if(a.hash===location.hash)d.scrollIntoView()};
   return a;
  }));
 }
 if(target&&!target.hidden){target.open=true;target.scrollIntoView()}
 else if(key)document.querySelector('#toc').scrollIntoView();
 sync();
}
modes.forEach(a=>a.onclick=()=>{if(a.hash===location.hash)document.querySelector('#toc').scrollIntoView()});
window.addEventListener('hashchange',show);
show();
</script></html>`);
