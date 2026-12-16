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
    rubricTitle: 'Рубрика I · Миллионер Ковчега',
    format: 'millionaire',
    type: 'vote',
    image: '../assets/retro_film_feed_tubes_coders_v7-DWIipIzz.png',
    lordIntro: 'Первый тест на профпригодность. Проверим, слушали ли вы бортовой инструктаж или уже впали в стазис.',
    question: 'На какой вкладке Notion казённый моноблок Celeron в опенспейсе Ковчега намертво зависает?',
    options: [
      { id: 'A', label: 'На первой' },
      { id: 'B', label: 'На третьей' },
      { id: 'C', label: 'На седьмой' },
      { id: 'D', label: 'Он вообще не запускается' },
    ],
    correctOptionId: 'B',
    successLine: 'Верно. На третьей вкладке Celeron испускает дух, а техподдержка советует очистить кэш. Плюс один балл экипажу.',
    failLine: 'Неверно. Правильный ответ — на третьей вкладке. Память у приматов короче, чем оперативка у Celeron.',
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
    lordIntro: 'Крутим барабан судьбы. Я могу по справедливости назначить того, кто назовёт букву или слово целиком — а Ведущий откроет табло.',
    question: 'Тяжёлый цифровой наркотик заводского качества, который наш комбинат варит и запечатывает в 30-секундные мини-игры (8 букв).',
    word: 'ПЛЕЙРИУМ',
    alphabet: [
      'А','Б','В','Г','Д','Е','Ж','З','И','Й','К',
      'Л','М','Н','О','П','Р','С','Т','У','Ф','Х',
      'Ц','Ч','Ш','Щ','Ъ','Ы','Ь','Э','Ю','Я'
    ],
    successLine: 'Слово открыто: ПЛЕЙРИУМ. Заводская формула подтверждена. Плюс один балл в общую копилку.',
    failLine: 'Лимит ошибок исчерпан. Загаданное слово — ПЛЕЙРИУМ. Клиентархи крайне недовольны вашей эрудицией.',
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
    image: '../assets/retro_film_airlock_gatekeeper_gemini_v1-BSBUEW5f.png',
    lordIntro: 'Гонг. Внимание, вопрос. Можно назначить дежурного знатока по справедливости — и проголосовать всем экипажем.',
    question: 'Кодер забыл пластиковый бейдж в каюте, и вахтёр захлопнул турникет. Сколько часов ему идти обратно пешком через шлюзы?',
    options: [
      { id: 'A', label: 'Два часа' },
      { id: 'B', label: 'Четыре часа' },
      { id: 'C', label: 'Шесть часов' },
      { id: 'D', label: 'До следующего цикла' },
    ],
    correctOptionId: 'B',
    successLine: 'Точно. Четыре часа обратно пешком через шлюзы — прекрасная кардио-разминка перед дейли. Балл засчитан.',
    failLine: 'Мимо. Четыре часа пешком через шлюзы. Кто-то явно прогуливал утреннюю дрезину.',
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
