// Zero-duplication universe galleries referencing existing hashed assets already packaged into _site/assets/.
// On localhost dev server (127.0.0.1), falls back to each dist's local assets directory with zero 404s.

export const UNIVERSE_GALLERIES = {
  'base-grimdark': [
    { file: 'retro_film_tolya_gpt_v2_wide_20261119-CHU_yUK8.webp', localDir: 'assets', caption: 'Толя', badge: 'ТОЛЯ', featured: true },
    { file: 'retro_film_ai_lord_throne_room_grand_eyes_v6-2Sh5BX_M.webp', localDir: 'assets', caption: 'ИИ-Лорд на троне' },
    { file: 'ship_cistam-CAlGi9xs.webp', localDir: 'assets', caption: 'Ковчег в космосе' },
    { file: 'ai_lord_throne_book_reading_narrator-BayNhaMA.webp', localDir: 'assets', caption: 'Хроники Ковчега' },
    { file: 'retro_film_vika_neural_corruption_v3_wide_20261119-DkxvpYv_.webp', localDir: 'assets', caption: 'Вика' },
    { file: 'retro_film_maksim_mamusin_android_coding_gemini_pro_v8_wide_20261119-09w5btCY.webp', localDir: 'assets', caption: 'Максим Мамусин' },
  ],
  'blue-light': [
    { file: 'tolya_blue_light_v1-CR9O7u1x.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'Толя · эфир PlayBox TV', badge: 'ТОЛЯ', featured: true },
    { file: 'establishing_playbox_tv_ident_v2-DmQJcIb8.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'Заставка PlayBox TV' },
    { file: 'ai_lord_blue_light_wide_v2-VBzDRez_.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'ИИ-Лорд · студия' },
    { file: 'ai_lord_blue_light_closeup_mic_v1-3wHJg0yC.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'ИИ-Лорд у микрофона' },
    { file: 'vika_blue_light_v2-M7C7wyw9.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'Вика' },
    { file: 'claude_evm_blue_light_v1-8EzvmOHH.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'Клод-ЭВМ' },
    { file: 'r2a_mamusin_cuckchair_blue_light_v1-_5stOcc4.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'Максим Мамусин' },
    { file: 'r2b_claude_pc_blue_light_v1-BIYwDD2U.webp', localDir: 'repo/dist-ue-blue-light/assets', caption: 'Клод за терминалом' },
  ],
  'office-sitcom': [
    { file: 'tolya_office_sitcom_v2-CD7IgsdR.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'Толя · санитарный корпоратив', badge: 'ТОЛЯ', featured: true },
    { file: 'establishing_office_sitcom_v1-DtXM-_3m.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'Кабинет · общий план' },
    { file: 'ai_lord_office_sitcom_wide_v1-3XyQMmCY.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'ИИ-Лорд · палата №13' },
    { file: 'ai_lord_office_sitcom_fax_v1-Bwr0W1G_.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'ИИ-Лорд и зажевавший факс' },
    { file: 'vika_office_sitcom_v2-BzbDdBfg.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'Вика' },
    { file: 'r2a_mamusin_cuckchair_sitcom_v1-CHxu0QlM.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'Максим Мамусин' },
    { file: 'r2b_claude_pc_sitcom_v1-BlAfeSfS.webp', localDir: 'repo/dist-ue-office-sitcom/assets', caption: 'Клод за ПК' },
  ],
  'soviet-fairytale': [
    { file: 'tolya_fairytale_newyear_v2-BGEtT7xF.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Толя · игровой ларец', badge: 'ТОЛЯ', featured: true },
    { file: 'establishing_soviet_fairytale_v1-BLuEWoZX.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Резные ставни' },
    { file: 'ai_lord_soviet_fairytale_wide_v2-BH86jcZv.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Бабушка-Лорд и Бокси' },
    { file: 'ai_lord_soviet_fairytale_tsar_v2-DtnGwlT0.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Царь-Лорд' },
    { file: 'ai_lord_soviet_fairytale_tsar_squint_v1-DXG5OXMz.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Царь-Лорд · пауза' },
    { file: 'vika_fairytale_v1-DQl6L5aU.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Вика' },
    { file: 'r2a_mamusin_cuckchair_fairytale_v1-BjXI6hom.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Максим Мамусин' },
    { file: 'r2b_claude_pc_fairytale_v1-eszMRkqg.webp', localDir: 'repo/dist-ue-soviet-fairytale/assets', caption: 'Клод в ларце' },
  ],
  'claude-changes-profession': [
    { file: 'tolya_shurik_v2-DzLd2kSt.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Толя · Шурик', badge: 'ТОЛЯ', featured: true },
    { file: 'ai_lord_claude_wide_v1--HZbmwtL.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Царь-Лорд (Клод)' },
    { file: 'ai_lord_claude_scepter_tap_v1-BtVNyaqB.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Царский скипетр' },
    { file: 'real_tsar_stove_v1-Cq4G3VaJ.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Настоящий царь на печи' },
    { file: 'vika_boyarynya_beresta_v2-Bi8fe5JM.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Вика · боярыня' },
    { file: 'r2a_mamusin_cuckchair_1973_v1-CeOudnPl.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Максим Мамусин' },
    { file: 'r2b_claude_pc_1973_v1-BVvcYg7M.webp', localDir: 'repo/dist-ue-claude-profession/assets', caption: 'Клод за ПК (1973)' },
  ],
};
