// PLACEHOLDER theme pack. It only exists so the core can be built and tested
// before the new storybook (expected 21.12.2026, "Bad Santa"-style world).
// Every line is in [brackets] on purpose so nobody ships it by accident.
// Replace it with a real theme pack in contests/themes/<id>/theme.mjs.
//
// Palette: SpriteBox default palette (MIT, github.com/ibimspumo/SpriteBox),
// kept only as a readable stand-in until the setting's palette is chosen.

const L = text => ({ text });

export default {
  id: 'placeholder',
  placeholder: true,
  lord: { name: 'ИИ-Лорд', title: '[титул — по новому сторибуку]' },
  css: {
    '--contest-bg': '#14161A',
    '--contest-fg': '#F2F2F2',
    '--contest-accent': '#FFCC00',
    '--contest-muted': '#8E8E93',
    '--contest-font': 'system-ui, sans-serif',
  },

  standup: {
    rubricTitle: '[название рубрики стендапа]',
    panelTitle: '[панель для шуток на пульте]',
    submitHint: '[подсказка: до 280 знаков, без ссылок, до двух шуток]',
    revealNotice: '[предупреждение: победителя Лорд назовёт по имени]',
    rateLabels: ['[слабо]', '[неплохо]', '[смешно]'],
    lines: {
      intro: [L('[Лорд объявляет стендап]')],
      review: [L('[Лорд просит оценить шутки на пультах]')],
      finale: [L('[Лорд представляет финалистов]')],
      winner: [L('[Лорд объявляет победителя]')],
      reactions: {
        low: [L('[реакция Лорда на слабую шутку]')],
        mid: [L('[реакция Лорда на неплохую шутку]')],
        high: [L('[реакция Лорда на смешную шутку]')],
      },
    },
  },

  pixel: {
    rubricTitle: '[название рубрики пиксель-арта]',
    palette: [
      '#000000', '#FFFFFF', '#FF3B30', '#8B1A1A', '#4CD964', '#2D5A27', '#007AFF', '#1C2541',
      '#FFCC00', '#FF9500', '#A0522D', '#FF2D92', '#AF52DE', '#5AC8FA', '#8E8E93', '#D4A574',
    ],
    background: 1,
    prompts: Array.from({ length: 8 }, (_, i) => L(`[тема для рисунка ${i + 1}]`)),
    lines: {
      intro: [L('[Лорд объявляет конкурс рисунков]')],
      drawing: [L('[Лорд торопит художников]')],
      duel: [L('[Лорд просит выбрать из двух]')],
      finale: [L('[Лорд представляет финалистов]')],
      winner: [L('[Лорд объявляет победителя]')],
    },
  },
};
