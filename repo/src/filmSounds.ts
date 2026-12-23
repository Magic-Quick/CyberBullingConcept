/** Sound choices of the director panel, shared by the original film and the Chronicles player. */

export const FIN_TRANSITION_KEYS = [
  'trailer_tension_riser_to_brutal_cut',
  'trailer_braam_sub_drop',
  'melodic_tension_mournful_vocal_drone',

];

export const TRANSITION_SOUNDS_METADATA = [
  { key: 'random', name: '🎲 Случайный выбор (Рандом Fin)', gain: 0.70 },
  { key: 'trailer_tension_riser_to_brutal_cut', name: '★ Резкий Райзер (Fin)', gain: 0.70 },
  { key: 'trailer_braam_sub_drop', name: '★ Саб-Дроп Брам (Fin)', gain: 0.70 },
  { key: 'melodic_tension_mournful_vocal_drone', name: '★ Траурный Вокал (Fin)', gain: 0.72 },
  { key: 'braam_titan_warhorn_doom', name: 'Титанический Вархорн', gain: 0.60 },
  { key: 'melodic_tension_french_horn_minor_swell', name: 'Валторна (French Horn)', gain: 0.75 },
  { key: 'braam_analog_synth_pitch_drop', name: 'Аналоговый Синт', gain: 0.65 },
  { key: 'trailer_reese_bass_distortion_hit', name: 'Риз-Бас Хит', gain: 0.70 },
  { key: 'trailer_industrial_anvil_slam', name: 'Индустриальная Наковальня', gain: 0.70 },
  { key: 'trailer_dissonant_warp_stinger', name: 'Варп-Стингер', gain: 0.68 },
  { key: 'trailer_pneumatic_gate_crush', name: 'Пневмошлюз (Краш)', gain: 0.70 },
  { key: 'braam_reactor_turbine_overdrive', name: 'Турбина Реактора (Взвыв)', gain: 0.65 },
  { key: 'braam_seismic_tectonic_rumble', name: 'Сейсмический Гул', gain: 0.65 },
  { key: 'braam_triple_pulse_staccato', name: 'Тройной Пульс Стаккато', gain: 0.65 },
  { key: 'melodic_tension_blade_runner_synth_drop', name: 'Неоновый Синт Blade Runner', gain: 0.70 },
  { key: 'melodic_tension_dark_cello_bend_braam', name: 'Темный Бенд Виолончели', gain: 0.70 },

];

export const AMBIENT_OPTIONS: { key: import('./AmbientManager').AmbientTrackKey; name: string }[] = [
  { key: 'rust_and_bone', name: 'Rust and Bone (Гримдарк)' },
  { key: 'titan_forge', name: 'Titan Forge (Горн)' },
  { key: 'desolate_cry', name: 'Desolate Cry (Одинокий вой)' },
  { key: 'absolute_blackout', name: 'Absolute Blackout (Блэкаут)' },
  { key: 'chronicles_ambient', name: 'Chronicles (Соборный хор)' },

];

export const DREAD_OPTIONS = [
  { key: 'braam_analog_synth_pitch_drop', name: 'Аналоговый Синт (Цифровой Наркотик)', dur: 10 },
  { key: 'trailer_tension_riser_to_brutal_cut', name: 'Резкий Райзер к обрыву', dur: 8 },
  { key: 'braam_titan_warhorn_doom', name: 'Титанический Вархорн', dur: 8 },
  { key: 'trailer_braam_sub_drop', name: 'Саб-Дроп Брам', dur: 8 },
  { key: 'trailer_reese_bass_distortion_hit', name: 'Перегруженный Рис-Бас Хит', dur: 6 },
  { key: 'braam_reactor_turbine_overdrive', name: 'Турбина Реактора (Взвыв)', dur: 8 },
  { key: 'trailer_industrial_anvil_slam', name: 'Индустриальная Наковальня', dur: 8 },
  { key: 'trailer_dissonant_warp_stinger', name: 'Диссонирующий Варп-Стингер', dur: 6 },
  { key: 'trailer_pneumatic_gate_crush', name: 'Пневмошлюз (Краш)', dur: 6 },
  { key: 'braam_seismic_tectonic_rumble', name: 'Сейсмический Грохот', dur: 12 },
  { key: 'braam_triple_pulse_staccato', name: 'Тройной Пульс Стаккато', dur: 8 },
  { key: 'melodic_tension_dark_cello_bend_braam', name: 'Темный Бенд Виолончели', dur: 8 },
  { key: 'dread_11_morlock_war_march_climax_50s', name: 'Марш Морлоков (50с • Климакс)', dur: 50 },

];

export const PEACE_OPTIONS = [
  { key: 'peace_08_pin_drop_silence_reward_grace_60s', name: 'Печенька Благодати (60с • Свет)', dur: 60 },
  { key: 'peace_01_pin_drop_silence_pure_calm_25s', name: 'Чистый покой (25с • Pin Drop)', dur: 25 },
  { key: 'peace_02_pin_drop_silence_warm_melody_30s', name: 'Тёплая мелодия (30с • Пады)', dur: 30 },
  { key: 'peace_03_pin_drop_silence_gentle_resolution_25s', name: 'Мягкое разрешение (25с)', dur: 25 },
  { key: 'peace_04_chronicles_playbox_heavenly_vocalise_30s', name: 'Небесный вокализ (30с)', dur: 30 },
  { key: 'peace_05_chronicles_playbox_uplifting_pads_30s', name: 'Возвышенные пэды (30с)', dur: 30 },
  { key: 'peace_06_chronicles_playbox_warm_culmination_25s', name: 'Тёплая кульминация (25с)', dur: 25 },

];
