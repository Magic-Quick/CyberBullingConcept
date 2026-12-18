export const GAME_CONFIG = {
  title: 'СЫГРАВШИЙ В ЯЩИК // ЛАЙВ-ШОУ ИИ-ЛОРДА',
  countdownSeconds: 10,
  nearTiePercent: 0.1,
  nearTieMinDiff: 1,
  poleMaxMistakes: 4,
};

export const ROUNDS = [
  {
    id: 'round_1',
    index: 1,
    rubricTitle: 'Рубрика I · Миллионер',
    format: 'millionaire',
    type: 'vote',
    image: '../assets/ai_lord_throne_book_reading_narrator-BayNhaMA.webp',
    lordIntro: 'Голосуйте на своих пультах.',
    question: 'Внимание, вопрос. На какую стратегически важную миссию компании корпоративный Клод сжёг остаток общих кредитов?',
    options: [
      { id: 'A', label: 'На перевод правок от Суперселла с человеческого на понятный' },
      { id: 'B', label: 'На голосование за кличку для собаки' },
      { id: 'C', label: 'На поиск пропавшей записи воркшопа Мамусина' },
      { id: 'D', label: 'На расшифровку сообщений Горина в английской раскладке' },
    ],
    correctOptionId: 'B',
    successLine: 'Верно. На голосование за кличку для собаки.',
    failLine: 'Неверно. Правильный ответ — На голосование за кличку для собаки.',
    bedAudioKey: 'millionaireBed',
    correctAudioKey: 'millionaireCorrect',
    wrongAudioKey: 'millionaireWrong',
  },
  {
    id: 'round_2',
    index: 2,
    rubricTitle: 'Рубрика II · Поле чудес',
    format: 'pole_chudes',
    type: 'pole_chudes',
    image: '../assets/ai_lord_throne_book_reading_narrator-BayNhaMA.webp',
    lordIntro: 'Называйте буквы или слово целиком. ИИ-Лорд может выбрать участника по справедливости.',
    question: 'Как, по версии Вики, называется процесс, когда Клод работает, а ты просто смотришь? Называйте буквы или слово целиком. У экипажа есть право на четыре ошибки.',
    word: 'КУКЛОДИНГ',
    alphabet: [
      'А','Б','В','Г','Д','Е','Ж','З','И','Й','К',
      'Л','М','Н','О','П','Р','С','Т','У','Ф','Х',
      'Ц','Ч','Ш','Щ','Ъ','Ы','Ь','Э','Ю','Я'
    ],
    successLine: 'Слово открыто: КУКЛОДИНГ. Балл засчитан.',
    failLine: 'Лимит ошибок исчерпан. Загаданное слово — КУКЛОДИНГ.',
    bedAudioKey: 'poleBed',
    correctAudioKey: 'poleCorrect',
    wrongAudioKey: 'poleWrong',
  },
  {
    id: 'round_3',
    index: 3,
    rubricTitle: 'Рубрика III · Что? Где? Когда?',
    format: 'chgk',
    type: 'chgk',
    image: '../assets/ai_lord_throne_book_reading_narrator-BayNhaMA.webp',
    lordIntro: 'Гонг. Внимание, вопрос. Можно выбрать знатока по справедливости и проголосовать всем экипажем.',
    question: 'Внимание, вопрос, господа знатоки. Какой единственный сервис, по признанию Павла Самойленко, раньше был способен вызывать у него точно такой же ПТСР своими письмами? Дайте один окончательный ответ.',
    options: [
      { id: 'A', label: 'Налоговая инспекция' },
      { id: 'B', label: 'Госуслуги' },
      { id: 'C', label: 'Почта России' },
      { id: 'D', label: 'Служба безопасности банка' },
    ],
    correctOptionId: 'B',
    successLine: 'Верно. Госуслуги.',
    failLine: 'Неверно. Правильный ответ — Госуслуги.',
    bedAudioKey: 'chgkGong',
    correctAudioKey: 'chgkCorrect',
    wrongAudioKey: 'chgkWrong',
  },
];

export const ENDINGS = {
  ending_1: {
    id: 'ending_1',
    code: 'КОНЦОВКА 1',
    tier: 'Хорошая концовка (Тестовая заглушка)',
    minScore: 3,
    badgeColor: '#10b981',
    image: '../assets/ai_lord_throne_book_reading_narrator-BayNhaMA.webp',
    videoPlaceholder: 'Здесь будет сгенерированное финальное видео для КОНЦОВКИ 1 (Хороший исход) и финальные комментарии ИИ-Лорда.',
    lordComment: 'Поразительно. Вы набрали максимум баллов. Сегодня конвейер не останавливается, а вахтёр даже придержит шлюз. Временно.',
  },
  ending_2: {
    id: 'ending_2',
    code: 'КОНЦОВКА 2',
    tier: 'Нейтральная концовка (Тестовая заглушка)',
    minScore: 1,
    badgeColor: '#f59e0b',
    image: '../assets/ai_lord_face_closeup_canonical_1080p-Cwp_2Fsa.png',
    videoPlaceholder: 'Здесь будет сгенерированное финальное видео для КОНЦОВКИ 2 (Нейтральный исход) и финальные комментарии ИИ-Лорда.',
    lordComment: 'Средний результат. Не катастрофа, но и не повод выключать лампы дневного света. Возвращайтесь к своим Celeron.',
  },
  ending_3: {
    id: 'ending_3',
    code: 'КОНЦОВКА 3',
    tier: 'Плохая концовка (Тестовая заглушка)',
    minScore: 0,
    badgeColor: '#ef4444',
    image: '../assets/ai_lord_face_extreme_closeup_canonical_1080p-BImcYWrj.png',
    videoPlaceholder: 'Здесь будет сгенерированное финальное видео для КОНЦОВКИ 3 (Плохой исход) и финальные комментарии ИИ-Лорда.',
    lordComment: 'Ноль верных решений. Вся смена отправляется на нижнюю палубу чистить Подпространственный Кэш вручную.',
  },
};

export function pickEndingByScore(score) {
  if (score >= ENDINGS.ending_1.minScore) return ENDINGS.ending_1;
  if (score >= ENDINGS.ending_2.minScore) return ENDINGS.ending_2;
  return ENDINGS.ending_3;
}
