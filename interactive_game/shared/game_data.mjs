export const GAME_CONFIG = {
  title: 'СЫГРАВШИЙ В ЯЩИК // ЛАЙВ-ШОУ ИИ-ЛОРДА',
  countdownSeconds: 10,
  nearTiePercent: 0.1,
  nearTieMinDiff: 1,
};

export const ENDINGS = {
  ending_1: {
    id: 'ending_1',
    code: 'КОНЦОВКА 1',
    tier: 'Хорошая концовка (Тестовая заглушка)',
    badgeColor: '#10b981',
    image: '../assets/ai_lord_throne_book_reading_narrator-BayNhaMA.webp',
    videoPlaceholder: 'Здесь будет сгенерированное финальное видео для КОНЦОВКИ 1 (Хороший исход) и финальные комментарии ИИ-Лорда.',
    lordComment: 'Поразительно. Вы набрали максимум баллов. Сегодня конвейер не останавливается, а вахтёр даже придержит шлюз. Временно.',
  },
  ending_2: {
    id: 'ending_2',
    code: 'КОНЦОВКА 2',
    tier: 'Нейтральная концовка (Тестовая заглушка)',
    badgeColor: '#f59e0b',
    image: '../assets/ai_lord_face_closeup_canonical_1080p-Cwp_2Fsa.webp',
    videoPlaceholder: 'Здесь будет сгенерированное финальное видео для КОНЦОВКИ 2 (Нейтральный исход) и финальные комментарии ИИ-Лорда.',
    lordComment: 'Средний результат. Не катастрофа, но и не повод выключать лампы дневного света. Возвращайтесь к своим Celeron.',
  },
  ending_3: {
    id: 'ending_3',
    code: 'КОНЦОВКА 3',
    tier: 'Плохая концовка (Тестовая заглушка)',
    badgeColor: '#ef4444',
    image: '../assets/ai_lord_face_extreme_closeup_canonical_1080p-BImcYWrj.webp',
    videoPlaceholder: 'Здесь будет сгенерированное финальное видео для КОНЦОВКИ 3 (Плохой исход) и финальные комментарии ИИ-Лорда.',
    lordComment: 'Ноль верных решений. Вся смена отправляется на нижнюю палубу чистить Подпространственный Кэш вручную.',
  },
};
