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
    lordIntro: 'Восстанавливаем цитату Эдика. Голосуйте на своих пультах.',
    question: 'Как заканчивается его сообщение: «просто чтоб было не…»?',
    options: [
      { id: 'A', label: 'Стыдно' },
      { id: 'B', label: 'Дорого' },
      { id: 'C', label: 'Яйцо' },
      { id: 'D', label: 'Как в прошлый раз' },
    ],
    correctOptionId: 'C',
    successLine: 'Верно. Хотя вариант «стыдно» я бы пока не вычёркивал.',
    failLine: 'Нет. Пока восстанавливаем цитату. Правильный ответ — «Яйцо».',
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
    question: 'Какое слово Горин написал в Слаке? Называйте буквы или слово целиком.',
    word: 'ДЕМОБЛИЛ',
    alphabet: [
      'А','Б','В','Г','Д','Е','Ж','З','И','Й','К',
      'Л','М','Н','О','П','Р','С','Т','У','Ф','Х',
      'Ц','Ч','Ш','Щ','Ъ','Ы','Ь','Э','Ю','Я'
    ],
    successLine: 'Слово открыто: ДЕМОБЛИЛ. Балл засчитан.',
    failLine: 'Лимит ошибок исчерпан. Загаданное слово — ДЕМОБЛИЛ.',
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
    question: 'Чем Павел Самойленко объявил проверять PR, пока у него заблокирован Клод?',
    options: [
      { id: 'A', label: 'Руками' },
      { id: 'B', label: 'Глазами' },
      { id: 'C', label: 'Интуицией' },
      { id: 'D', label: 'По логам' },
    ],
    correctOptionId: 'B',
    successLine: 'Правильный ответ — глаза. Пока Клод заблокирован, Павел временно признаётся самостоятельной формой жизни.',
    failLine: 'Неверно. Правильный ответ — глаза.',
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
