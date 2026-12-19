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

export function messageFor(code, theme = null, vars = {}) {
  const text = theme?.messages?.[code] ?? MESSAGES[code] ?? code;
  return text.replace(/\{(\w+)\}/g, (_, key) => String(vars[key] ?? ''));
}
