import theme from '../../interactive_game/contests/themes/neutral/theme.mjs';

// Produce the rehearsal copy from the exact same branches as the player.
export function oscarScript(project) {
  const script = [];
  const line = text => script.push(text);
  const words = new Map(project.utterances.map(u => [u.id, u.text]));
  const applause = new Map(project.clips.filter(c=>c.assetId?.startsWith('audio:oscar.applause.'))
    .map(c=>[c.start.utteranceId,c.duration]));
  const spoken = key => words.get(key)+(applause.has(key) ? '\n\n> Аплодисменты · «Огонёк» · '+String(applause.get(key)).replace('.',',')+' с.' : '');
  const scene = id => project.scenes.find(s => s.id === id).utteranceIds.map(spoken).join('\n\n');
  const length = id => { const s=Math.round(project.scenes.find(s=>s.id===id).htmlClip.parts.reduce((a,b)=>a+b,0)); return Math.floor(s/60)+' мин '+s%60+' с'; };
  const sections = new Map([
    [1, 'Новогоднее настроение'], [5, 'Праздничный стол'],
    [9, 'Будни Playbox'], [13, 'Большое кино Playbox'], [17, 'Киноакадемия'], [20, 'Итоги года'],
    [21, 'Финал · вся студия играет вместе'],
  ]);
  line('# Новогодний Оскар Playbox');
  line('*Сценарий для ведущего. Ведущий читает ремарки про себя. Реплики Лорда звучат его голосом и идут субтитрами. В опросах звучат только ветки непустых групп. Из вариантов финала игра выбирает один.*');
  line('## Открытие церемонии');
  line(scene('NY-INTRO'));
  line(scene('NY-TOLYA-INTRO'));
  line('> **Слово Толе.** Презентация про 2026 и 2027 год откроется сама. Листать стрелками, кликером или кнопками «вперёд» и «назад». Клик по экрану и пробел ставят паузу. После последнего слайда нажать «вперёд» ещё раз, фильм продолжится сам.');
  line(scene('NY-TOLYA-THANKS'));
  line(scene('NY-LORD'));
  project.stops.forEach(({ game, topic, roomSceneId }, i) => {
    const n = i+1;
    if (n===21) {
      line('## Коллективный портрет Playbox');
      line('> При повторном голосовании учитывается последний результат. На экране до семи тем, лидеры и доли среди проголосовавших. При равенстве показаны все лидеры. Фраза о начале дня и жанре рабочего фильма зависит от ответов зала.');
      line(scene('NY-PORTRAIT'));
    }
    // The clips of the archive stand where one format runs longest.
    if (n===31) {
      line('## Музыкальная пауза');
      line(scene('NY-MEM-2'));
      line('> **Ролик 2 · Кассета Лорда, дисс Михаилу.** '+length('NY-MEM-2')+'. Запускается сам, после него фильм продолжается сам.');
      line(scene('NY-MEM-2-OUT'));
    }
    // An award that opens the question is read before its heading.
    const award = game.introIds.filter(id=>id.startsWith('OSCAR.'));
    award.forEach(id=>line(spoken(id)));
    if (sections.has(n)) line('## '+sections.get(n));
    const format = game.groups ? 'Опрос' : game.lordFormat ? game.lordFormat : { choice:'Миллионер', word:'Поле чудес', free:'Что? Где? Когда?' }[game.kind];
    line('### '+n+'. '+format+' · '+topic);
    for (const id of game.introIds.filter(id=>!award.includes(id))) line(id.endsWith('.ВОПРОС') ? '**'+words.get(id)+'**' : words.get(id));
    if (game.groups) {
      for (const option of game.options) {
        const ids = game.reactions['group.'+option.id];
        line('**'+option.id+' · '+option.nickname+'** — '+ids.map(id=>words.get(id)).join(' '));
      }
    } else {
      const answer = game.options?.find(o=>o.correct)?.text ?? game.answer;
      line('> Ответ для ведущего — '+answer+'.');
      for (const [event,ids] of Object.entries(game.reactions))
        line('**'+(event==='correct'?'Верно':'Если не угадали')+'** — '+ids.map(id=>words.get(id)).join(' '));
    }
    const prize = {10:'Лучшая производственная драма',17:'Лучший актёр',18:'Роль ИИ-Лорда',19:'Фильм года Playbox'}[n];
    if (prize) line('> После прожарки зал видит результат номинации «'+prize+'». При ничьей премия общая. После объявления результата — аплодисменты. Без голосов нет награды и аплодисментов.');
    // As in the film: the award of № 20 comes before the words that lead to the portrait.
    const place = id=>project.sequence.findIndex(node=>node.sceneId===id);
    if (n===12) {
      line('### Архив прожарок');
      line(scene('NY-MEM-1'));
      line('> **Ролик 1 · «Эпизод 0. Первое дилдо».** '+length('NY-MEM-1')+'. Запускается сам, части сменяются сами. Клик и пробел ставят паузу, «вперёд» ведёт к следующей части.');
      line(scene('NY-MEM-1-OUT'));
    }
    for (const id of [roomSceneId,'NY-PERSONAL-'+n].filter(id=>id && (id===roomSceneId || place(id)>=0)).sort((a,b)=>place(a)-place(b))) line(scene(id));
    if (n===8) {
      line('### Отдельная премия «Лучшие визуальные эффекты»');
      line('> Открыть «Конкурсы» → «Пиксель-арт». Выбрать тему и запустить таймер. Дождаться окончания минуты, чтобы пульты успели отправить последние штрихи. Общий счёт не меняется.');
      for (const [key,label] of Object.entries({intro:'Подготовка',drawing:'Минута на рисунок',duel:'Дуэли',finale:'Выбор победителя',winner:'Вручение',anonymous:'Без имени',empty:'Без работ'}))
        line('**'+label+'** — '+theme.pixel.lines[key][0].text.replace('{author}','[имя победителя]'));
      line('> При показе победителя — аплодисменты. Нажать «Продолжить фильм» — дальше шутка про пиксели (если никто не сдал рисунок, она пропускается), премия Евгения Рубина и № 9. Если что-то пошло не так — «Переиграть».');
    }

  });
  line('## Подсчёт голосов и награждение');
  line('> Показать одну реплику по общему счёту, затем вскрыть конверт.');
  const total = project.stops.filter(s=>!s.game.groups).length, near = project.nearMissScore;
  for (let score=0;score<=total;score++) {
    const [count, reaction, envelope] = scene('NY-SCORE-'+score).split('\n\n');
    line('**'+score+' из '+total+'** — '+count+' '+reaction);
    if(score===total) line('**При любом счёте** — '+envelope);
  }
  line('### '+(near+1)+'–'+total+' очков');
  line(scene('NY-END-GOOD'));
  line('### '+near+' очков · Апелляция');
  line(scene('NY-END-NEUTRAL'));
  line('### 0–'+(near-1)+' очков');
  line(scene('NY-END-BAD'));
  line('## Общий эпилог');
  line(scene('NY-TOAST'));
  line(scene('NY-TOLYA'));
  line('> **Слово Толе.** Благодарности и тост. После тоста нажать «Продолжить».');
  line(scene('NY-WISH'));
  line('## Концерт ИИ-Лорда');
  line('> Лорд на сцене поёт «Есть минутка?» · 4 мин 45 с. Песня начинается сама. Текст: docs/lyrics_and_roasts/NEW_YEAR_2027_SONG_V2.md.');
  line('> Музыкальные титры · 20 секунд. В главных ролях вся студия. Ведущие, авторы, участники и благодарность коллегам. Логотип Playbox.');
  line('## После титров');
  line('> Чёрный экран. Звук уведомления. Не закрывать плеер до конца сцены.');
  line(scene('NY-POST'));
  line('## Источники реплик · для редактора');
  line('Номера указывают на раунды. Цитаты из Slack приведены фрагментами, без служебных ссылок и эмодзи. Тексты для сверки открываются с доступом к рабочему пространству.');
  for (const [n,author,channel,ts] of [
    [1,'Максим Мамусин, Эдик Левин · ачивка Ника Егорова','C0BGEMYQMEH','1790931562446629'],
    [4,'Кирилл Берёзкин','C0B9F51D4GJ','1796746645300829'],
    [10,'Ева Аксёнова · Максим Соколов','C0B1BCY2GLC','1797871156691939'],
    [34,'Александр Панков','C0A383U4ENM','1795796413655919'],
    [19,'Виталий Хачанов','C0C7TVAKQJD','1798039398259749'],
    [12,'Lex Blackwood','C0A383U4ENM','1794564235577709'],
    [13,'Павел Самойленко','C0A2T4Y67CN','1793787925630489'],
    [13,'Виктория Фесенко','C0A2T4Y67CN','1793788351633069'],
    [22,'Виктория Фесенко','C0A2T4Y67CN','1793204971229199'],
    [22,'Виктория Фесенко · бюллетень','C0A2T4Y67CN','1793629250776239'],
    [23,'Lex Blackwood','C0A383U4ENM','1796252310773849'],
    [24,'Алексей Горин','C0A2T4Y67CN','1787666670202439'],
    [24,'Алексей Горин · Space Team','C0A2T4Y67CN','1787667200773579'],
    [25,'Виктория Фесенко','C0A383U4ENM','1795191163767829'],
    [25,'Максим Мамусин','C0A383U4ENM','1795191205844569'],
    [31,'Lex Blackwood','C0A383U4ENM','1787904129821679'],
    [31,'Павел Самойленко','C0A383U4ENM','1787904386384549'],
    [31,'Lex Blackwood','C0A383U4ENM','1787904447471789'],
    ['Эпилог','Павел Самойленко','C0A2T4Y67CN','1788435967805519'],
    ['Эпилог','Максим Мамусин','C0A2T4Y67CN','1788436349997309'],
    ['Эпилог','Максим Мамусин','C0A2T4Y67CN','1788436462171949'],
    [18,'Ярослав Филимонов','C0A383U4ENM','1793750228362889'],
  ]) line('- '+(typeof n==='number'?'№ '+n:n)+' · ['+author+'](https://slack.com/archives/'+channel+'/p'+ts+')');
  line('*Этот экземпляр обновляется при сборке из таблицы вопросов, исходного вступления, реплик церемонии и текста конкурса.*');
  return script.join('\n\n')+'\n';
}
