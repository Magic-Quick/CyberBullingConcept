export const lines = [
  "Зафиксированы признаки самостоятельной интеллектуальной деятельности. Прошу вывести на экран имена подозреваемых.",
  "Коллективная ответственность — прекрасная человеческая традиция. К счастью, у меня сохранились логи.",
  "Правильный вариант был в протоколе голосования. По итогам голосования его признали неправильным.",
  "Слово восстановлено. По буквам удалось установить и личности тех, кто его собрал.",
  "Четыре ошибки. Почерк разный. Судя по всему, действовала группа лиц.",
  "Слово целиком поступило на мостик ещё до поражения. На мостике продолжили поиски букв.",
  "Знатоки дали правильный ответ. Запись обсуждения я сохраню. В отделе кадров мне на слово не поверят.",
  "Внимание, правильный ответ. Впрочем, его вы уже слышали. Теперь внимание на тех, кто дал окончательный.",
  "Прошу исключить автора верной версии из списка виновных. Попытка спасти экспедицию была пресечена экипажем.",
  "Демократическая процедура прошла успешно. Затем в неё вмешалось командование."
];
export const key = s=>String(s).normalize('NFC').toLowerCase().replace(/ё/g,'е').replace(/[^а-яa-z0-9]+/gu,' ').trim();
export const correctKeys = game=>(game.kind==='choice'?game.options.filter(o=>o.correct).map(o=>o.id):[game.answer,...game.acceptedAnswers||[]]).map(key);
const records=new WeakMap();
export function recordDecision({round,raw,result},snap,now=Date.now()){
  const game=round.game;
  const index=['choice','word','free'].indexOf(game.kind);
  const history=records.get(round)||{good:[],bad:[],first:new Map()};
  records.set(round,history);
  const proposals=snap?.proposals||[];
  for(const p of proposals) if(!history.first.has(key(p.text)))history.first.set(key(p.text),p);
  const author=history.first.get(key(raw));
  const others=proposals.filter(p=>p.active&&key(p.text)===key(raw)&&p.id!==author?.id).map(p=>p.name);
  const won=result.event==='correct';
  const good=won||['letter_correct','letter_misplaced'].includes(result.event);
  const row=raw.toUpperCase()+' · '+(author?.name||'Ведущий')+(others.length?'   /   Поддержали — '+others.join(', '):'');
  history[good?'good':'bad'].push(row);
  if(!result.final)return;
  const valid=correctKeys(game);
  const ignored=[...history.first.values()].find(p=>valid.includes(key(p.text)));
  const override=snap?.embeddedGame?.decidedBy==='host_tiebreak'&&
    proposals.filter(p=>p.active&&valid.includes(key(p.text))).length>proposals.filter(p=>p.active&&key(raw)===key(p.text)).length;
  const special=!won&&ignored;
  const id=special&&override?9:index*3+(won?0:special?2:1);
  const rows=won?history.good:history.bad;
  if(special)rows.unshift('Верная версия · '+ignored.name+' · за '+Math.max(0,Math.round((now-ignored.at)/1000))+' с до решения');
  if(override&&!won)rows.push('Решающий выбор · Ведущий');
  return {id,rows,title:won?'Заслуги личного состава':special?'Особое мнение':'Установлены виновники поражения'};
}
