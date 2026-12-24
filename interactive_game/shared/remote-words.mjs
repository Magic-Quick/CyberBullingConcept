// ПУЛЬТ УЧАСТНИКА: СЛОВА И КАРТИНКИ ЭКРАНА. ЭТОТ ФАЙЛ МЕНЯЮТ ДИЗАЙНЕРЫ.
//
// Правьте текст в кавычках. Имена слева и {скобки} не трогайте: вместо скобок
// игра подставит число, имя или букву. Цвета и шрифты — в remote-theme.css,
// там же написано, как проверить. Фразы о доставке голоса («Ваш голос засчитан…»)
// живут в ballot.mjs, слова конкурсов — в contests/themes/neutral/theme.mjs.

export const PICTURES = {
  // Во весь экран пульта, под надписью. Верх картинки — пустое небо для текста. '' — без картинки
  login: 'shared/theme-newyear/remote-lord.webp?v=1',
  lobby: 'shared/theme-newyear/remote-lord.webp?v=1',
  film: 'shared/theme-newyear/remote-reindeer.webp?v=1',
  groups: 'shared/theme-newyear/remote-lord.webp?v=1',
  speaker: 'shared/theme-newyear/tolya.webp',          // пока говорит Толя
};

export const WORDS = {
  // Верхняя панель
  guest: 'Playbox',
  player: '#{number} {name}',
  badge: { online: 'На связи', restoring: 'Восстанавливаем связь…', waiting: 'Ждём ведущего…' },
  // Полоса под ней, пока связи нет
  link: {
    restoring: 'Связь пропала. Подключаемся сами, страницу не закрывайте.',
    waiting: 'Ведущий сейчас не в сети. Игра продолжится сама, страницу не закрывайте.',
  },

  // Вход
  loginHint: 'Введите имя или ник точно как в Slack',
  loginField: 'Имя или ник из Slack',
  loginButton: 'Войти в игру',
  loginReset: 'Ведущий начал игру заново. Введите имя ещё раз.',
  loginFailed: 'Не удалось подключиться. Нажмите «Войти в игру» ещё раз.',

  // Лобби
  team: 'Ваша команда',
  lobby: 'Вы в игре',
  lobbyHint: 'Ждём начала',
  online: 'На связи: {online} из {total}',

  // Идёт фильм
  film: 'Смотрите экран ведущего',
  filmHint: 'Вопрос появится здесь сам',

  // Говорит Толя: на всех пультах, даже у тех, кто ещё не вошёл
  speaker: 'Анатолий Щербаков',
  speakerHint: 'Слово Толе',

  // Вопрос
  pick: 'Выберите ответ',
  picture: 'Открыть картинку',
  pictureClose: 'Закрыть',
  letterField: 'Буква или слово целиком',
  answerField: 'Ваша версия',
  send: 'Отправить',
  change: 'Изменить',
  hostDecides: 'Окончательный ответ даёт ведущий.',
  tie: 'Голоса почти поровну. Решает ведущий.',
  chosen: 'Выбран вариант {id}.',
  selectedMe: 'Отвечаете вы! Назовите ответ ведущему голосом.',
  selected: 'Отвечает {player}',
  countdown: 'Осталось секунд',

  // «Лорд делит на группы»
  groupsWait: 'Голоса подсчитаны',
  groupsWaitHint: 'Лорд скоро дойдёт до вашей группы. Смотрите экран ведущего.',
  groupsLate: 'Вы не успели выбрать',
  groupsLateHint: 'Смотрите экран ведущего.',
  groupMine: 'Ваша группа',
};
