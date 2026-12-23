// System texts for error codes. They are neutral on purpose: they do not
// depend on the world setting. A theme pack may override any of them in
// `theme.messages` to give them the voice of the show.

export const MESSAGES = {
  empty: 'Пустое не отправить.',
  too_long: 'Слишком длинно: не больше {max} знаков.',
  has_link: 'Ссылки отправлять нельзя.',
  duplicate: 'Такое уже прислали.',
  limit: 'Больше отправить нельзя.',
  bad_format: 'Рисунок не распознан, попробуйте ещё раз.',
  not_in_phase: 'Сейчас это недоступно.',
  not_assigned: 'Этого варианта нет в вашем задании.',
  already_voted: 'Голос уже учтён.',
  own_entry: 'За свою работу голосовать нельзя.',
  bad_score: 'Такой оценки нет.',
  unknown_player: 'Сначала войдите в игру.',
  forbidden: 'Нет прав на это действие.',
  unknown_action: 'Неизвестная команда.',
  not_found: 'Не найдено.',
  no_timer: 'Таймер не запущен.',
};

// Neutral interface labels. A theme may override them in `theme.ui`.
export const UI = {
  waiting: 'Ждём начала',
  waitOthers: 'Ждём остальных',
  send: 'Отправить',
  sending: 'Отправляем…',
  sent: 'Принято',
  saved: 'Сохранено',
  yours: 'Ваши',
  undo: 'Отменить',
  clear: 'Очистить',
  mirror: 'Зеркало',
  eraser: 'Ластик',
  needMore: 'Закрасьте ещё клеток: {n}',
  accepted: 'Работа принята',
  duelTitle: 'Выберите лучшую',
  finaleTitle: 'Финал: чья лучше?',
  tapPicture: 'Нажмите на рисунок',
  work: 'Работа {n}',
  pick: 'Выберите лучшее',
  voted: 'Голос учтён',
  own: 'Ваша работа',
  listen: 'Слушаем финалистов',
  round: 'Раунд {a} из {b}',
  progress: '{a} из {b}',
  seconds: '{s} с',
  count: 'Принято: {n}',
  votes: 'Голосов: {n}',
  votedCount: 'Проголосовали {a} из {b}',
  tie: 'ничью решил отбор',
  finale: 'Финал',
  winner: 'Победитель',
  noEntries: 'Работ нет',
  chars: '{n}/{max}',
  closed: 'Приём закрыт',
  done: 'Готово: {a} из {b}',
  phase_ready: 'Подготовка',
  phase_collect: 'Приём работ',
  phase_review: 'Оценка',
  phase_finale: 'Финал',
  phase_reveal: 'Победитель',
  phase_done: 'Завершён',
  ctlTopic: 'Тема рисунка',
  ctlOpen: 'Начать',
  ctlNext: 'Дальше',
  ctlVote: 'Открыть голосование',
  ctlExtend: '+15 с',
  ctlClose: 'Перейти к оценке',
  ctlFinish: 'Прервать конкурс',
  ctlFinishSure: 'Точно прервать?',
  ctlContinue: 'Продолжить фильм',
  ctlReplay: 'Переиграть',
  ctlReplaySure: 'Стереть и начать заново?',
  ctlSkip: 'Убрать',
  ctlPrev: '‹',
  ctlFwd: '›',
  ctlRead: 'Озвучить',
  tipTopic: 'Что рисуют участники',
  tipOpen: 'Открыть приём работ',
  tipClose: 'Закрыть приём досрочно и начать оценку',
  tipNext: 'Перейти к следующему этапу, не дожидаясь таймера',
  tipVote: 'Участники выберут лучшую работу',
  tipExtend: 'Добавить 15 секунд к таймеру',
  tipFinish: 'Закрыть конкурс без победителя и вернуться к фильму',
  tipContinue: 'Закрыть итоги конкурса и вернуться к фильму',
  tipReplay: 'Начать конкурс сначала на ту же тему. Работы и голоса сотрутся',
  tipSkip: 'Снять эту работу с конкурса',
  tipPrev: 'Предыдущий финалист',
  tipFwd: 'Следующий финалист',
  tipRead: 'Лорд прочитает эту работу вслух',
};

const fill = (text, vars) => text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ''));

export function messageFor(code, theme = null, vars = {}) {
  return fill(theme?.messages?.[code] ?? MESSAGES[code] ?? code, vars);
}

export function uiText(key, theme = null, vars = {}) {
  return fill(theme?.ui?.[key] ?? UI[key] ?? key, vars);
}
