// Store only the aggregate. A new ballot on the same question replaces the old result.
const topics = {
  1:'Новогоднее кино', 2:'Фон праздника', 3:'Ёлка', 4:'Подарки', 5:'В бокалах',
  6:'Главное блюдо', 7:'Традиция', 8:'Отпуск', 9:'Начало дня', 10:'Производственная драма',
  11:'Маленькая правка', 12:'Пятничная прожарка', 13:'Фильм о студии', 14:'Фильм о задачах',
  15:'Работа над правками', 16:'Ожидание ответа', 17:'Лучший актёр', 18:'В роли Лорда',
  19:'Фильм года', 20:'Итоги года',
};
const awards = {
  10:['Лучшая производственная драма','Прошу виновников за наградой. А, они опять прислали комментарий.'],
  17:['Лучший актёр','Агенту уже позвонили. Пока он слушал наш бюджет, мы услышали весь его диапазон.'],
  18:['Роль ИИ-Лорда','Гонорар согласован. По этому бюджету меня опять играю я.'],
  19:['Фильм года Playbox','Права на продолжение уже куплены. С первого января снимаем второй сезон.'],
};
export function recordPoll(history, {gameId, members, options}) {
  const values = options.map(({id,label})=>({id,label,count:members[id].length}));
  const total = values.reduce((n,v)=>n+v.count,0);
  if (!total) { delete history[gameId]; return null; }
  const max = Math.max(...values.map(v=>v.count));
  const winners = values.filter(v=>v.count===max).map(v=>v.label);
  return history[gameId] = { total, winners, count:max, percent:Math.min(max===total?100:99,Math.round(100*max/total)) };
}

export function groupComment(result, size) {
  if (!result) return '';
  if (result.total===1) return 'Один бюллетень. Кворум для монолога есть.';
  if (size===result.total) return 'Единогласно. Я на всякий случай проверил, работают ли две другие кнопки.';
  if (size===1) return 'Особое мнение. В протокол вношу без сокращений.';
  if (size*10<=result.total) return 'Авторское кино. Небольшой зал, зато ни одного случайного зрителя.';
  return '';
}

export function hasAward(gameId, result) {
  return Boolean(result?.total && awards[gameId.slice(4)]);
}

export function awardText(gameId, result) {
  if (!result) return 'Бюллетеней нет. Конверт оставляю запечатанным.';
  const award = awards[gameId.slice(4)];
  if (!award) return result.count===result.total && result.total>1 ? 'Решение принято единогласно.' : '';
  const [name,comment] = award;
  const tie = result.winners.length>1;
  return name+' · '+result.winners.join(' и ')+'\n'+(tie?'Поровну! Премию делим. Одну речь на всех, пожалуйста.':comment);
}

export function portrait(history) {
  const ids = [...new Set([1,6,9,10,14,18,19,...Object.keys(topics).map(Number)])];
  const rows = ids.flatMap(n=>{
    const v=history['NY-R'+n];
    if(!v?.total) return [];
    return [{ topic:topics[n], choice:v.winners.join(' / '), share:(v.winners.length>1?'по ':'')+v.percent+'%', votes:v.count+' из '+v.total }];
  });
  const result = history['NY-R9'];
  const genre = history['NY-R14'];
  const key = result?.winners.length===1 && genre?.winners.length===1;
  const comment = key ? 'Утро — '+result.winners[0]+'. Дальше по расписанию — '+genre.winners[0]+'. А я ещё считал себя заложником этой системы.'
    : rows.length ? 'Портрет готов. Кто разрешил вам всем одновременно быть главными героями?'
      : 'Бюллетеней нет. Придётся открыть рабочую переписку.';
  return {count:rows.length,rows:rows.slice(0,7),comment};
}
