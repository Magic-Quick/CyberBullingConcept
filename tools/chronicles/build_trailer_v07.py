"""Build trailer V17:
- Subtitles on track T1 (kind: 'subtitle') for every utterance (1-to-1 with chronicles)
- Original finale song from chronicles (servotorization_original_norm.mp3) in the finale
- Kirill Beryozkin shown while speaking 22GB -> then mutant infestation (VERDICT.P005) with server_mold_human_teeth_4 -> Christian 'oops.'
- Both Avatars stacked (Artyom Khukhro + Egor Tkachev) + full cow contrast (ROOM-IV.P015 + ROOM-IV.P016)
- Slack screenshots (track V2, transform x:0.74, y:0.3, width:0.42) on quotes
- Music transitions strictly synced to frame cuts; title durations calculated from text length.
"""
from __future__ import annotations

import av
import copy
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
CHRONICLES = ROOT / 'repo/src/chronicles/default-project.md'
BACKUP_V06 = ROOT / 'scratch/trailer-v06-backup-20261128/trailer-project.md.bak'
TARGET = ROOT / 'repo/src/chronicles/trailer-project.md'
TTS_CACHE = ROOT / 'scratch/v12_tts_results.json'
SCENE = 'TRAILER'


def load(path: Path) -> tuple[str, dict, str]:
    text = path.read_text(encoding='utf-8-sig')
    match = re.search(r'```chronicles-config\s*\n(.*?)```', text, re.S)
    if not match:
        raise SystemExit('chronicles-config not found in ' + str(path))
    return text[:match.start()], json.loads(match.group(1)), text[match.end():]


def scene_ref(offset: float) -> dict:
    return {'type': 'scene', 'offset': round(offset, 4)}


def envelope(clip_start: float, clip_end: float, spans: list[tuple[float, float, float]]) -> list[dict]:
    points = [{'time': 0, 'value': 1}]
    for a, b, value in sorted(spans):
        a, b = max(a - 0.16, clip_start), min(b + 0.48, clip_end)
        if b <= a:
            continue
        t0, t1 = a - clip_start, b - clip_start
        if len(points) > 1 and t0 <= points[-1]['time']:
            points.pop()
            t0 = max(t0, points[-1]['time'] + 0.01)
            points.append({'time': round(t0 + 0.16, 4), 'value': value})
        else:
            points += [{'time': round(max(t0, 0.001), 4), 'value': 1}, {'time': round(t0 + 0.16, 4), 'value': value}]
        points += [{'time': round(max(t1 - 0.41, t0 + 0.17), 4), 'value': value}, {'time': round(t1, 4), 'value': 1}]
    return points


def title_dur(text: str) -> float:
    """Reading speed ~14 chars/sec + 1.3s buffer."""
    return round(max(3.0, len(text) / 14.0 + 1.3), 1)


def main() -> None:
    head, project, tail = load(BACKUP_V06)
    _, chron_proj, _ = load(CHRONICLES)
    tts = json.loads(TTS_CACHE.read_text(encoding='utf-8'))
    p = copy.deepcopy(project)
    p['id'] = 'playbox-chronicles-14-trailer-v21'
    p['title'] = 'Хроники Плейбокса · Трейлер V21'

    scene = next(s for s in p['scenes'] if s['id'] == SCENE)
    if 'opening' in scene:
        op = scene['opening']
        op['trackKey'] = 'desolate_cry'
        op['activeUntil'] = 10.0
        op['introEndTime'] = 10.0
        op['titleDropTime'] = 999.0
        op['titleFadeOutTime'] = 999.0
        op['cycleStartTime'] = 999.0
        op['cycleFadeOutTime'] = 999.0
        op['logoDisperseTime'] = 18.0
        op['logoFadeOutTime'] = 21.0
        op['timeMap'] = [
            {'time': 0.0, 'sourceTime': 7.8},
            {'time': 2.6, 'sourceTime': 12.0},
            {'time': 4.2, 'sourceTime': 15.0},
            {'time': 5.6, 'sourceTime': 16.2},
            {'time': 6.8, 'sourceTime': 17.5},
            {'time': 7.4, 'sourceTime': 18.0},
            {'time': 10.0, 'sourceTime': 21.0},
            {'time': 187.99, 'sourceTime': 21.0},
            {'time': 188.0, 'sourceTime': 188.0},
            {'time': 195.0, 'sourceTime': 195.0},
        ]

    norm_dir = 'media/interactive/chronicles-trailer/music/'
    sfx_dir = 'media/interactive/chronicles-trailer/sfx/'
    norm_files = {
        'audio:desolate_cry': norm_dir + 'desolate_cry_norm.mp3',
        'audio:trailer-morlock-intro': norm_dir + 'dread_morlock_intro_norm.mp3',
        'audio:trailer-death-star-riff': norm_dir + 'death_star_riff_norm.mp3',
        'audio:trailer-original-song': norm_dir + 'servotorization_original_norm.mp3',
        'audio:trailer_braam_sub_drop': sfx_dir + 'trailer_braam_sub_drop.mp3',
        'audio:trailer_reese_bass_distortion_hit': sfx_dir + 'trailer_reese_bass_distortion_hit.mp3',
        'audio:trailer_industrial_anvil_slam': sfx_dir + 'trailer_industrial_anvil_slam.mp3',
        'audio:braam_triple_pulse_staccato': sfx_dir + 'braam_triple_pulse_staccato.mp3',
        'audio:braam_titan_warhorn_doom': sfx_dir + 'braam_titan_warhorn_doom.mp3',
        'audio:braam_reactor_turbine_overdrive': sfx_dir + 'braam_reactor_turbine_overdrive.mp3',
        'audio:braam_analog_synth_pitch_drop': sfx_dir + 'braam_analog_synth_pitch_drop.mp3',
        'audio:trailer_dissonant_warp_stinger': sfx_dir + 'trailer_dissonant_warp_stinger.mp3',
        'audio:braam_choir_infernal_drone': sfx_dir + 'braam_choir_infernal_drone.mp3',
        'audio:melodic_tension_blade_runner_synth_drop': sfx_dir + 'melodic_tension_blade_runner_synth_drop.mp3',
        'audio:melodic_tension_dark_cello_bend_braam': sfx_dir + 'melodic_tension_dark_cello_bend_braam.mp3',
    }
    for aid, rel_path in norm_files.items():
        with av.open(str(ROOT / rel_path)) as mf:
            dur = round(sum(f.samples / f.sample_rate for f in mf.decode(audio=0)), 4)
        sha = hashlib.sha256((ROOT / rel_path).read_bytes()).hexdigest()
        existing = next((a for a in p['assets'] if a['id'] == aid), None)
        if existing:
            existing.pop('key', None)
            existing['path'] = rel_path
            existing['duration'] = dur
            existing['sha256'] = sha
        else:
            p['assets'].append({'id': aid, 'kind': 'audio', 'path': rel_path, 'duration': dur, 'sha256': sha})

    for key in ('playbox_real_logo', 'series_title_logo'):
        if not any(a['id'] == 'image:' + key for a in p['assets']):
            p['assets'].append({'id': 'image:' + key, 'kind': 'image', 'path': ''})

    chron_img_assets = {a['id']: a for a in chron_proj['assets'] if a['kind'] == 'image'}
    for aid, ca in chron_img_assets.items():
        if not any(a['id'] == aid for a in p['assets']):
            p['assets'].append(copy.deepcopy(ca))
    for sfx_id in ('audio:trailer_pneumatic_gate_crush', 'audio:trailer_dissonant_warp_stinger', 'audio:trailer_tension_riser_to_brutal_cut', 'audio:braam_seismic_tectonic_rumble'):
        ca = next((a for a in chron_proj['assets'] if a['id'] == sfx_id), None)
        if ca and not any(a['id'] == sfx_id for a in p['assets']):
            p['assets'].append(copy.deepcopy(ca))
    if not any(a['id'] == 'video:cow_destroys' for a in p['assets']):
        p['assets'].append({'id': 'video:cow_destroys', 'kind': 'video', 'path': 'media/interactive/chronicles-trailer/video/cow_destroys.mp4'})

    old_utts = {u['id']: u for u in p['utterances']}
    chron_utts = {u['id']: u for u in chron_proj['utterances']}
    chron_assets = {a['id']: a for a in chron_proj['assets']}

    reused_ids = (
        'ROOM-I.P001', 'ROOM-I.P008', 'ROOM-I.P009',
        'ROOM-II.P006', 'ROOM-II.P007',
        'ROOM-III.КАТАСТРОФА',
        'ROOM-IV.P015', 'ROOM-IV.P016', 'ROOM-IV.P022', 'ROOM-IV.P023',
    )
    for uid in reused_ids:
        cu = copy.deepcopy(chron_utts[uid])
        ca = copy.deepcopy(chron_assets[cu['audioAssetId']])
        aid = f'audio:v17.chron.{uid.lower()}'
        ca['id'] = aid
        if not any(a['id'] == aid for a in p['assets']):
            p['assets'].append(ca)
        cu['audioAssetId'] = aid
        old_utts[uid] = cu

    for uid, meta in tts.items():
        aid = f'audio:v17.tts.{uid.lower()}'
        p['assets'].append({'id': aid, 'kind': 'audio', 'path': meta['file'], 'duration': meta['duration'], 'sha256': meta['audio_sha256']})
        sid = 'narrator' if 'QUOTE_' in uid else 'lord'
        sname = 'ИИ-Лорд' if sid == 'lord' else 'Цитата'
        old_utts[uid] = {
            'id': uid, 'speakerId': sid, 'speaker': sname, 'subtitleText': meta['text'],
            'duration': meta['duration'], 'words': meta['words'],
            'audioAssetId': aid, 'textHash': meta['text_sha256'], 'audioTextHash': meta['text_sha256'],
        }

    SHIFT = 6.5

    def sh(t: float) -> float:
        return round(t + SHIFT, 4)

    voice_plan = [
        (16.65, 'TRAILER.V12.OPEN_B', 0.0, 1.65, 'ИИ-Лорд: Это полная хуйня.'),
        (19.6, 'TRAILER.V12.OPEN_B', 1.72, 4.69, 'ИИ-Лорд: Услышат. И попросят заткнуться.'),
        (22.8, 'TRAILER.V12.ARK_INTRO', 0.0, None, 'ИИ-Лорд: Продакшен-Ковчег и Плейриум (цифровой наркотик)'),
        (36.8, 'TRAILER.V12.OFFICE', 0.0, 2.02, 'ИИ-Лорд: Из кают работать запрещено.'),
        (41.0, 'TRAILER.V12.OFFICE', 2.05, 7.00, 'ИИ-Лорд: Только опенспейс, Celeron и живое присутствие.'),
        (46.1, 'TRAILER.V12.OFFLINE', 2.90, 9.1951, 'ИИ-Лорд: на удалёнке я не вижу, кто реально потеет, а кто сдох за монитором и саботирует отчётность.'),
        (sh(46.1), 'TRAILER.V12.OFFICE', 7.10, 10.91, 'ИИ-Лорд: Производительность передаётся воздушно-капельным путём.'),
        (sh(60.2), 'TRAILER.V12.AIRLOCKS', 2.12, 8.31, 'ИИ-Лорд: шлюзы заварили — эти неблагодарные суки…'),
        # Kirill (solo) -> Mutant infestation -> Christian 'oops.' -> Ark interlude -> Edik -> Khukhro (re-voiced!)
        (sh(67.9), 'TRAILER.V12.NAME_KIRILL', 0.0, None, 'ИИ-Лорд: Кирилл Берёзкин.'),
        (sh(69.5), 'TRAILER.V12.QUOTE_22GB', 0.0, None, 'Кирилл Берёзкин: нафармилось 22 ГБ — 346 копий'),
        (sh(74.8), 'TRAILER.V12.LORD_BIOMASS', 0.0, None, 'Лорд: И живая плоть сервера сомкнулась в одну пульсирующую массу, пожирающую сборку.'),
        (sh(80.6), 'TRAILER.V12.NAME_CHRISTIAN', 0.0, None, 'ИИ-Лорд: Кристиан.'),
        (sh(81.7), 'TRAILER.KRISTIAN', 5.00, 6.13, 'Кристиан: oops.'),
        # 2.2s flying Ark interlude before Edik
        (sh(85.8), 'TRAILER.V12.NAME_EDIK', 0.0, None, 'ИИ-Лорд: Эдуард Левин.'),
        (sh(87.4), 'TRAILER.REQUEST', 5.20, 8.95, 'Эдик: выбираем простые решения…'),
        (sh(91.2), 'TRAILER.V12.NAME_ARTEM_EGOR', 0.0, 0.92, 'ИИ-Лорд: Артём Хухро.'),
        (sh(92.4), 'TRAILER.V12.QUOTE_KHUKHRO', 1.65, 9.752, 'Хухро: корова роботизированная летает над городом пришельцев…'),
        (sh(100.7), 'TRAILER.V12.NAME_ARTEM_EGOR', 1.06, 2.276, 'ИИ-Лорд: Егор Ткачёв.'),
        (sh(102.0), 'ROOM-IV.P016', 5.70, 10.68, 'Ткачёв: летает и из вымени стреляет лазером и уничтожает города'),
        # Concert finale: track starts earlier with Lord visual, Gorin speaks on 1st half of song
        (sh(116.6), 'TRAILER.V12.NAME_GORIN', 0.0, None, 'ИИ-Лорд: Алексей Горин.'),
        (sh(118.0), 'TRAILER.V12.QUOTE_GORIN', 0.0, None, 'Горин: сидят без плееблов и обижаются'),
        (sh(129.2), 'ROOM-II.P006', 7.00, 11.15, 'ИИ-Лорд: Пока в станке есть плейбак — по трубкам течёт бульон.'),
        (sh(133.4), 'ROOM-II.P007', 0.0, 6.22, 'ИИ-Лорд: Нет плейбаков — клапан перекрывает еду, и био-узел с лязгом отваливается от станины.'),
        (sh(146.5), 'ROOM-I.P001', 2.30, 8.88, 'ИИ-Лорд: дату начала в Notion не поставил никто.'),
        (sh(157.9), 'ROOM-I.P008', 0.0, 3.44, 'ИИ-Лорд: Одна ошибка в коде — акции обваливаются,'),
        (sh(161.5), 'ROOM-I.P009', 0.0, 4.23, 'ИИ-Лорд: а совет директоров выпрыгивает в шлюз.'),
        (sh(165.9), 'TRAILER.V12.FINE', 0.0, None, 'ИИ-Лорд: В остальном у нас всё прекрасно'),
        # Mamusin AFTER "Заверните товар!" + logo on peak crowd roar
        (sh(194.5), 'TRAILER.V12.NAME_MAMUSIN', 0.0, None, 'ИИ-Лорд: Максим Мамусин.'),
        (sh(196.1), 'ROOM-IV.P023', 4.78, 6.22, 'Максим Мамусин: Заебись.'),
        (sh(197.5), 'TRAILER.V12.STINGER', 0.0, None, 'ИИ-Лорд: Трейлер окончен. До понедельника!'),
    ]

    DURATION = sh(206.95)
    scene['duration'] = DURATION

    new_utts = []
    utt_ids = []
    voice_clips = []
    sub_clips = []
    spans: list[tuple[float, float]] = []
    speech_blocks = []

    for idx, (start, uid, s_in, s_out, label) in enumerate(voice_plan, 1):
        u = copy.deepcopy(old_utts[uid])
        if uid in ('TRAILER.V12.OPEN_B', 'TRAILER.V12.OFFICE', 'TRAILER.V12.OFFLINE', 'TRAILER.V12.NAME_ARTEM_EGOR', 'TRAILER.KRISTIAN', 'TRAILER.REQUEST') or uid.startswith(('ROOM-', 'VERDICT.')):
            u['id'] = f'TRAILER.V17.U{idx:02d}'
        if s_out is not None:
            u['words'] = [w for w in u['words'] if w['end'] >= s_in - 0.05 and w['start'] <= s_out + 0.05]
            txt = ' '.join(w['text'] for w in u['words'])
            dig = hashlib.sha256(txt.encode('utf-8')).hexdigest()
            u['textHash'] = dig
            u['audioTextHash'] = dig
            if uid == 'TRAILER.V12.NAME_ARTEM_EGOR':
                u['subtitleText'] = 'Артём Хухро.' if s_in < 0.5 else 'Егор Ткачёв.'
            elif uid == 'TRAILER.V12.OFFLINE':
                u['subtitleText'] = 'На удалёнке я не вижу, кто реально потеет, а кто сдох за монитором и саботирует отчётность.'
        if not u.get('subtitleText'):
            u['subtitleText'] = ' '.join(w['text'] for w in u['words'])
        if not u.get('speakerId'):
            u['speakerId'] = 'lord'
        new_utts.append(u)
        utt_ids.append(u['id'])
        aid = u['audioAssetId']
        dur = u['duration'] if s_out is None else (s_out - s_in)
        end = round(start + dur, 4)
        voice_clips.append({
            'id': f'{u["id"]}.voice', 'sceneId': SCENE, 'trackId': 'A1', 'kind': 'voice',
            'label': label, 'utteranceId': u['id'], 'assetId': aid,
            'start': scene_ref(start), 'end': scene_ref(end),
            'sourceIn': round(s_in, 4), 'sourceOut': round(s_in + dur, 4), 'gain': 1,
        })
        sub_clips.append({
            'id': f'{u["id"]}.sub', 'sceneId': SCENE, 'trackId': 'T1', 'kind': 'subtitle',
            'utteranceId': u['id'], 'start': scene_ref(start), 'end': scene_ref(end),
        })
        spans.append((start, end))
        speech_blocks.append(f'[ГОЛОС ЛОРДА {u["id"]}]\n' + ' '.join(w['text'] for w in u['words']) + '\n[КОНЕЦ РЕПЛИКИ]')

    p['utterances'] = new_utts
    scene['utteranceIds'] = utt_ids

    # Visual frames: all slogans strictly on black, never adjacent blacks, Ark first appears on ARK_INTRO, Playrium on "варим Плейриум"!
    frames = [
        (0.0, 16.0, 'image:trailer-existing-starfield', 'Анимированный космос · глитч-лого, Alien-текст с долгим фейдом', None, 0.0, 0.0),
        (16.0, 18.5, 'image:ai_lord_face_closeup_canonical_1080p', 'Лорд · Это полная хуйня (после шторки)', None, 0.0, 0.0),
        (18.5, 19.6, 'image:retro_film_ai_lord_throne_room_grand_eyes_v6', 'Тронный зал Лорда · сейсмический эмбиент', None, 0.0, 0.0),
        (19.6, 22.8, 'image:ai_lord_face_eyes_macro_gemini_1080p', 'Лорд · Услышат. И попросят заткнуться.', None, 0.0, 0.0),
        (22.8, 29.94, 'image:kovcheg_ark_ship_exterior_cistam', 'ПЕРВЫЙ показ Ковчега · старт Death Star Riff', None, 0.0, 0.0),
        (29.94, 32.0, 'image:retro_film_playrium_trap_conveyor_v1', 'Цех варки Плейриума · ровно на «мы варим Плейриум»', None, 0.0, 0.0),
        (32.0, 34.8, 'image:humanoid_zombie_smartphone_v1', 'Тяжёлый цифровой наркотик · человек со смартфоном', None, 0.0, 0.45),
        (34.8, 36.8, 'image:trailer-impact-black', 'Чёрный · Они съебались на край Вселенной...', None, 0.0, 0.0),
        (36.8, 39.0, 'image:retro_film_airlock_gatekeeper_gemini_v1', 'Из кают работать запрещено', None, 0.25, 0.40),
        (39.0, 41.0, 'image:trailer-impact-black', 'Чёрный · Чтобы всё равно сидеть в офисе', None, 0.0, 0.0),
        (41.0, 46.1, 'image:retro_film_openspace_ventilation_gemini_v1', 'Только опенспейс, Celeron и живое присутствие (симметричная композиция)', None, 0.25, 0.0),
        (46.1, sh(46.1), 'image:retro_film_coders_openspace_desiccated_corpse_v13', 'Офлайн · кто реально потеет, а кто сдох за монитором', None, 0.25, 0.0),
        (sh(46.1), sh(50.2), 'image:ai_lord_throne_book_reading_narrator', 'Лорд · Производительность (фейд в темноту под бит)', None, 0.0, 0.45),
        (sh(50.2), sh(52.0), 'image:trailer-impact-black', 'Чёрный · Один корабль', None, 0.0, 0.0),
        (sh(52.0), sh(53.8), 'image:retro_film_openspace_microwave_fish_smell_gpt_v1', 'Микроволновка (без шторки)', None, 0.2, 0.40),
        (sh(53.8), sh(55.6), 'image:trailer-impact-black', 'Чёрный · Двадцать тысяч приматов', None, 0.0, 0.0),
        (sh(55.6), sh(58.2), 'image:retro_film_warp_daemon_polishing_spirit_v4', 'Дух Полишинга с подписью (без шторки)', None, 0.2, 0.40),
        (sh(58.2), sh(60.2), 'image:trailer-impact-black', 'Чёрный · Разумная жизнь в чатах не обнаружена', None, 0.0, 0.0),
        (sh(60.2), sh(66.4), 'image:ai_lord_throne_book_reading_narrator', 'ИИ-Лорд · Шлюзы заварили — эти неблагодарные суки…', None, 0.25, 0.0),
        (sh(66.4), sh(67.9), 'image:kovcheg_ark_ship_exterior_cistam', 'Ковчег в полёте · пауза после шлюзов', None, 0.0, 0.0),
        (sh(67.9), sh(74.8), 'image:media/visual/generated/Gui/full-portraits/retro_film_kirill_beryozkin_v2.png', 'Кирилл Берёзкин (соло) · нафармилось 22 ГБ', None, 0.0, 0.0),
        (sh(74.8), sh(80.6), 'image:retro_film_server_mold_human_teeth_2', 'Пульсирующая масса живой плоти сервера (кадр из хроник)', None, 0.0, 0.0),
        (sh(80.6), sh(83.6), 'image:retro_film_kristian_repository_guardian_v2', 'Кристиан · oops. (ранняя читаемая реакция)', None, 0.0, 0.0),
        (sh(83.6), sh(85.8), 'image:kovcheg_ark_ship_exterior_cistam', 'Ковчег в полёте · проигрыш после упс', None, 0.0, 0.0),
        (sh(85.8), sh(91.2), 'image:retro_warhammer_eduard_levin_gpt_v3', 'Эдик · простые решения', None, 0.0, 0.0),
        (sh(91.2), sh(100.7), 'image:retro_film_artem_khukhro_guyver_gemini_v19', 'Артём Хухро · корова роботизированная (без «я б поиграл»)', None, 0.0, 0.0),
        (sh(100.7), sh(107.1), 'image:retro_horror_film_egor_mickey_vat_v14', 'Егор Ткачёв · стреляет лазером и уничтожает города', None, 0.0, 0.0),
        (sh(107.1), sh(109.6), 'image:retro_film_space_cyber_cow_lasers_gemini_v1', 'Кибер-корова · сначала картинка', None, 0.0, 0.0),
        (sh(109.6), sh(114.6), 'video:cow_destroys', 'Видео · Корова уничтожает (потом видео со звуком)', None, 0.0, 0.0),
        (sh(114.6), sh(116.6), 'image:retro_film_ai_lord_throne_room_grand_eyes_v6', 'Лорд · старт трека «заварил бы в консерву» (без шторки)', None, 0.0, 0.0),
        (sh(116.6), sh(124.6), 'image:retro_film_gorin_batman_cowl_gemini_v20', 'Алексей Горин · без смены трека', None, 0.0, 0.0),
        (sh(124.6), sh(126.9), 'image:ai_lord_concert_arena_wide', 'Концерт · «в металл заварил бы» (часть 1)', None, 0.0, 0.0),
        (sh(126.9), sh(129.2), 'image:01_calm_wing_profile', 'Концерт · «в металл заварил бы» (часть 2)', None, 0.0, 0.0),
        (sh(129.2), sh(133.4), 'image:retro_film_feed_tubes_coders_v7', 'Питательные трубки · пока в станке есть плейбак', None, 0.0, 0.0),
        (sh(133.4), sh(139.7), 'image:retro_film_coders_openspace_desiccated_corpse_v13', 'Нет плейбаков — био-узел отваливается от станины', None, 0.0, 0.0),
        (sh(139.7), sh(142.0), 'image:02_calm_audience_pov', 'Концерт · 2 строки песни (часть 1)', None, 0.0, 0.0),
        (sh(142.0), sh(144.3), 'image:ai_lord_calm_singing', 'Концерт · 2 строки песни (часть 2)', None, 0.0, 0.40),
        (sh(144.3), sh(146.5), 'image:trailer-impact-black', 'Чёрный · Квартальный отчёт', None, 0.0, 0.0),
        (sh(146.5), sh(153.3), 'image:retro_film_act2_dashboard_altar_crypt_gemini_v1', 'Алтарь Notion · дату начала не поставил никто', None, 0.25, 0.0),
        (sh(153.3), sh(155.6), 'image:03_calm_over_shoulder', 'Концерт · 2 строки песни (часть 1)', None, 0.0, 0.0),
        (sh(155.6), sh(157.9), 'image:ai_lord_concert_arena_wide', 'Концерт · 2 строки песни (часть 2)', None, 0.0, 0.0),
        (sh(157.9), sh(165.9), 'image:retro_film_clientarch_billionaires_space_freeze_gemini_v10', 'Совет директоров клиентархов · выпрыгивает в шлюз', None, 0.0, 0.0),
        (sh(165.9), sh(172.4), 'image:retro_film_ai_lord_throne_room_grand_eyes_v6', 'Тронный зал · В остальном всё прекрасно (фейд в темноту)', None, 0.0, 0.45),
        (sh(172.4), sh(174.3), 'image:trailer-impact-black', 'Чёрный · События вымышлены', None, 0.0, 0.0),
        (sh(174.3), sh(175.6), 'image:02_calm_audience_pov', 'Концерт · быстрая склейка под бит (1)', None, 0.0, 0.0),
        (sh(175.6), sh(176.9), 'image:03_calm_over_shoulder', 'Концерт · быстрая склейка под бит (2)', None, 0.0, 0.0),
        (sh(176.9), sh(179.2), 'image:trailer-impact-black', 'Чёрный · От создателей триллера', None, 0.0, 0.0),
        (sh(179.2), sh(180.5), 'image:ai_lord_calm_singing', 'Концерт · быстрая склейка под бит (3)', None, 0.0, 0.0),
        (sh(180.5), sh(181.8), 'image:01_calm_wing_profile', 'Концерт · быстрая склейка под бит (4)', None, 0.0, 0.0),
        (sh(181.8), sh(183.1), 'image:ai_lord_concert_arena_wide', 'Концерт · зал перед рёвом (5)', None, 0.0, 0.0),
        (sh(183.1), sh(184.4), 'image:02_calm_audience_pov', 'Концерт · разгон перед титром (6)', None, 0.0, 0.0),
        (sh(184.4), sh(186.2), 'image:trailer-impact-black', 'Чёрный · Хуй знает когда', None, 0.0, 0.0),
        (sh(186.2), sh(188.0), 'image:03_calm_over_shoulder', 'Концерт · нарастание рёва толпы', None, 0.0, 0.0),
        (sh(188.0), sh(194.5), 'image:trailer-existing-starfield', 'Анимация космоса + логотип «Сыгравший в ящик» на максимальном рёве толпы', None, 0.0, 0.0),
        (sh(194.5), sh(197.5), 'image:retro_film_maksim_mamusin_android_coding_gemini_pro_v8', 'Максим Мамусин · Заебись', None, 0.0, 0.0),
        (sh(197.5), sh(202.5), 'image:ai_lord_face_closeup_canonical_1080p', 'ИИ-Лорд · Трейлер окончен. До понедельника!', None, 0.0, 0.45),
        (sh(202.5), sh(205.7), 'image:trailer-impact-black', 'Чёрный · финальная музыка доигрывается до конца, затем райзер', None, 0.0, 0.0),
        (sh(205.7), DURATION, 'image:retro_horror_film_mickey_biovat_slime_gpt_v8', 'Дисней с рукой · синхронизирован с пиком звука райзера', None, 0.0, 0.0),
    ]
    frame_clips = [
        {**({'transition': tr} if tr else {}),
         **({'fadeIn': fi} if fi else {}),
         **({'fadeOut': fo} if fo else {}),
         'id': 'v20.cow.rtl.4' if aid == 'image:retro_film_space_cyber_cow_lasers_gemini_v1' else f'v17.frame.{i:02d}',
         'sceneId': SCENE, 'trackId': 'V1', 'kind': 'frame',
         'label': label, 'start': scene_ref(a), 'end': scene_ref(b), 'assetId': aid, 'cleanExposure': 0}
        for i, (a, b, aid, label, tr, fi, fo) in enumerate(frames, 1)
    ]

    # Slack screenshots on V2: exact 1-to-1 Chronicles layout ('layout': 'screenshot', Khukhro synced!)
    slacks = [
        (sh(92.4), sh(100.5), 'image:07a_cow_khukhro', 'Переписка Хухро · корова с лучом'),
        (sh(102.0), sh(107.0), 'image:07b_cow_tkachev', 'Переписка Ткачёва · лазер из вымени'),
    ]
    slack_clips = [
        {'id': f'v17.slack.{i:02d}', 'sceneId': SCENE, 'trackId': 'V2', 'kind': 'image',
         'layout': 'screenshot', 'label': label, 'assetId': aid, 'start': scene_ref(a), 'end': scene_ref(b),
         'transform': {'x': 0.74, 'y': 0.3, 'width': 0.42, 'opacity': 1}}
        for i, (a, b, aid, label) in enumerate(slacks, 1)
    ]

    # Nameplate badges sequentially + Дух Полишинга + Совет директоров клиентархов
    badges = [
        (sh(55.6), sh(58.1), None, 'ДУХ ПОЛИШИНГА', 'Космический демон бесконечных правок', '#9d4edd'),
        (sh(67.9), sh(74.6), 'image:avatar_kirill', 'КИРИЛЛ БЕРЁЗКИН', 'Магистр Циклической Несовместимости', '#f72585'),
        (sh(80.6), sh(83.4), 'image:avatar_christian', 'Кристиан', 'Хранитель Чистой Ветки', '#06d6a0'),
        (sh(85.8), sh(91.0), 'image:avatar_eduard', 'ЭДУАРД ЛЕВИН', 'Зодчий Игрового Замысла', '#06d6a0'),
        (sh(91.2), sh(100.5), 'image:avatar_huhro', 'АРТЁМ ХУХРО', 'Техноэкзорцист Графической Скверны', '#e76f51'),
        (sh(100.7), sh(107.0), 'image:avatar_egor', 'ЕГОР ТКАЧЁВ', 'Преподобный Толкователь Воли Клиентархов', '#fb8500'),
        (sh(116.6), sh(124.2), 'image:avatar_gorin', 'АЛЕКСЕЙ ГОРИН', 'Верховный Надзиратель Конвейера', '#ffd166'),
        (sh(157.9), sh(165.7), None, 'СОВЕТ ДИРЕКТОРОВ КЛИЕНТАРХОВ', 'Паническое катапультирование в открытый шлюз', '#e63946'),
        (sh(194.5), sh(197.3), 'image:avatar_mamusin', 'МАКСИМ МАМУСИН', 'Палач Старого Стека', '#48cae4'),
    ]
    badge_clips = [
        {**({'avatarAssetId': av_id} if av_id else {}),
         'id': f'v17.badge.{i:02d}', 'sceneId': SCENE, 'trackId': 'V3', 'kind': 'nameplate',
         'text': name, 'title': role, 'color': col,
         'layout': 'character', 'typewriter': True,
         'transform': {'x': 0.04, 'y': 0.05, 'width': 0.7, 'opacity': 1},
         'start': scene_ref(a), 'end': scene_ref(b)}
        for i, (a, b, av_id, name, role, col) in enumerate(badges, 1)
    ]

    # Title cards: STRICTLY on black backgrounds only, explicit balanced line breaks, no extra trailing periods!
    raw_screens = [
        (10.0, 15.9, 'В КОСМОСЕ НИКТО\nНЕ УСЛЫШИТ ТВОЙ КРИК', 2.2),
        (34.8, 36.7, 'ОНИ СЪЕБАЛИСЬ\nНА КРАЙ ВСЕЛЕННОЙ', 0.15),
        (39.0, 40.9, 'ЧТОБЫ ВСЁ РАВНО\nСИДЕТЬ В ОФИСЕ', 0.15),
        (sh(50.2), sh(51.9), 'ОДИН КОРАБЛЬ', 0.15),
        (sh(53.8), sh(55.5), 'ДВАДЦАТЬ ТЫСЯЧ\nПРИМАТОВ', 0.15),
        (sh(58.2), sh(60.1), 'РАЗУМНАЯ ЖИЗНЬ В ЧАТАХ\nНЕ ОБНАРУЖЕНА', 0.15),
        (sh(144.3), sh(146.4), 'ВАМ СМЕШНО, БЛЯДЬ?\nЭТО ВАШ КВАРТАЛЬНЫЙ ОТЧЁТ', 0.15),
        (sh(172.4), sh(174.2), 'СОБЫТИЯ ВЫМЫШЛЕНЫ.\nПРОЁБЫ — ДОКУМЕНТАЛЬНЫЕ', 0.08),
        (sh(176.9), sh(179.1), 'ОТ СОЗДАТЕЛЕЙ\n«ПЛЕЙБЛ ЗА ДВА ДНЯ,\nПРАВКИ НА МЕСЯЦ»', 0.08),
        (sh(184.4), sh(186.1), 'ХУЙ ЗНАЕТ КОГДА', 0.08),
    ]
    screen_clips = [
        {
            'id': f'v17.screen.{i:02d}', 'sceneId': SCENE, 'trackId': 'V4', 'kind': 'screen',
            'screenStyle': 'title', 'label': txt, 'start': scene_ref(a), 'end': scene_ref(b),
            'text': txt, 'fadeOut': fo, 'transform': {'x': 0.5, 'y': 0.50, 'scale': 1.0, 'opacity': 1},
        }
        for i, (a, b, txt, fo) in enumerate(raw_screens, 1)
    ]

    # Music: unified duck balance (0.74), continuous 1st-half track across Lord+Gorin+"заварил бы" (46.0..60.6), finale plays out on black before Disney!
    music_plan = [
        (0.0, 'audio:desolate_cry', 10.0, 21.4, 1.0, 0.4, 2.0, 0.74, 'desolate_cry (0..11.4с, наползает на следующий трек)'),
        (10.0, 'audio:trailer-morlock-intro', 0.0, 6.0, 1.0, 0.0, 0.03, 0.74, 'Morlock Intro (10..16с, без изменений)'),
        (16.77, 'audio:braam_seismic_tectonic_rumble', 0.0, 6.03, 0.9, 0.05, 0.3, 0.74, 'Сейсмический грохот до рока (16.77..22.8с)'),
        (22.8, 'audio:trailer-death-star-riff', 45.0, sh(137.3), 1.0, 0.15, 0.7, 0.74, 'Death Star Riff (мягкий кроссфейд)'),
        (sh(114.4), 'audio:trailer-original-song', 46.0, 71.3, 1.0, 0.7, 0.3, 0.74, 'Лорд + Горин + «в металл заварил бы» + бульон/станина без толпы (46.0..71.3)'),
        (sh(139.7), 'audio:trailer-original-song', 173.2, 237.0, 1.0, 0.25, 0.4, 0.74, 'Финал до конца на чёрном фоне, лого на максимальном рёве толпы'),
    ]
    music_clips = []
    for i, (start, aid, s_in, s_out, gain, fi, fo, duck, label) in enumerate(music_plan, 1):
        end = start + (s_out - s_in)
        music_clips.append({
            'id': f'v17.music.{i:02d}', 'sceneId': SCENE, 'trackId': 'A2', 'kind': 'audio',
            'label': label, 'assetId': aid, 'start': scene_ref(start), 'end': scene_ref(end),
            'sourceIn': s_in, 'sourceOut': s_out, 'gain': gain, 'fadeIn': fi, 'fadeOut': fo,
            'envelope': envelope(start, end, [(a, b, duck) for a, b in spans if a < end and b > start]),
        })

    sfx_clips = [
        {'id': 'v17.sfx.01', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx',
         'label': 'Пневмошлюз краш на «Это полная хуйня»', 'assetId': 'audio:trailer_pneumatic_gate_crush',
         'start': scene_ref(16.0), 'end': scene_ref(17.5), 'sourceIn': 0.0, 'sourceOut': 1.5,
         'gain': 0.75, 'fadeIn': 0.01, 'fadeOut': 0.25, 'loop': False},
        {'id': 'v17.sfx.03', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx',
         'label': 'Райзер после финала музыки (темнота -> Дисней на самом пике -> обрыв ровно с концом пика)', 'assetId': 'audio:trailer_tension_riser_to_brutal_cut',
         'start': scene_ref(sh(202.794)), 'end': scene_ref(sh(206.244)), 'sourceIn': 0.0, 'sourceOut': 3.45,
         'gain': 0.92, 'fadeIn': 0.05, 'fadeOut': 0.02, 'loop': False},
        {'id': 'v17.sfx.04b', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx',
         'label': 'Варп-стингер на первом показе Ковчега', 'assetId': 'audio:trailer_dissonant_warp_stinger',
         'start': scene_ref(22.8), 'end': scene_ref(25.8), 'sourceIn': 0.0, 'sourceOut': 3.0,
         'gain': 0.85, 'fadeIn': 0.01, 'fadeOut': 0.6, 'loop': False},
        {'id': 'v17.sfx.05', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx',
         'label': 'Ударный акцент на быстрой нарезке в конце', 'assetId': 'audio:braam_triple_pulse_staccato',
         'start': scene_ref(sh(172.4)), 'end': scene_ref(sh(176.8)), 'sourceIn': 0.0, 'sourceOut': 4.4,
         'gain': 0.82, 'fadeIn': 0.02, 'fadeOut': 0.4, 'loop': False},
        {'id': 'v17.sfx.05b', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx',
         'label': 'Пневмошлюз на быстрой нарезке в конце', 'assetId': 'audio:trailer_pneumatic_gate_crush',
         'start': scene_ref(sh(177.042)), 'end': scene_ref(sh(181.442)), 'sourceIn': 0.0, 'sourceOut': 4.4,
         'gain': 0.82, 'fadeIn': 0.02, 'fadeOut': 0.4, 'loop': False},
    ]
    epic_title_hits = [
        (34.8, 'audio:braam_triple_pulse_staccato', 2.4, 0.82, 'Тройной пульс на «Они съебались...»'),
        (39.0, 'audio:trailer_industrial_anvil_slam', 1.8, 0.78, 'Наковальня на «Чтобы всё равно сидеть в офисе»'),
        (sh(50.2), 'audio:melodic_tension_blade_runner_synth_drop', 2.2, 0.82, 'Синт-дроп на «Один корабль»'),
        (sh(53.8), 'audio:braam_reactor_turbine_overdrive', 2.0, 0.80, 'Турбина на «Двадцать тысяч приматов»'),
        (sh(58.2), 'audio:trailer_dissonant_warp_stinger', 2.1, 0.80, 'Варп-стингер на «Разумная жизнь в чатах не обнаружена»'),
        (sh(74.748), 'audio:braam_triple_pulse_staccato', 2.4, 0.85, 'Тройной пульс на биомассе сервера'),
        (sh(144.3), 'audio:trailer_industrial_anvil_slam', 2.4, 0.85, 'Наковальня на «Квартальный отчёт»'),
    ]
    for idx, (t, aid, dur, gain, lbl) in enumerate(epic_title_hits, 7):
        sfx_clips.append({
            'id': f'v17.sfx.{idx:02d}', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx',
            'label': lbl, 'assetId': aid,
            'start': scene_ref(t), 'end': scene_ref(t + dur), 'sourceIn': 0.0, 'sourceOut': dur,
            'gain': gain, 'fadeIn': 0.01, 'fadeOut': 0.5, 'loop': False,
        })

    p['clips'] = frame_clips + slack_clips + badge_clips + screen_clips + sub_clips + voice_clips + music_clips + sfx_clips
    intro = '# Хроники Плейбокса · Трейлер V17\n\n' + '\n\n'.join(speech_blocks) + '\n\n'
    TARGET.write_text(intro + '```chronicles-config\n' + json.dumps(p, ensure_ascii=False, indent=2) + '\n```' + tail, encoding='utf-8')
    print('written', TARGET.relative_to(ROOT))


if __name__ == '__main__':
    main()
