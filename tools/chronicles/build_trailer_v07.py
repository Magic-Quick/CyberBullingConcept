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
        op['activeUntil'] = 14.0
        op['introEndTime'] = 14.0
        op['titleDropTime'] = 999.0
        op['titleFadeOutTime'] = 999.0
        op['cycleStartTime'] = 999.0
        op['cycleFadeOutTime'] = 999.0
        op['logoDisperseTime'] = 18.0
        op['logoFadeOutTime'] = 21.0
        op['timeMap'] = [
            {'time': 0.0, 'sourceTime': 7.8},
            {'time': 4.0, 'sourceTime': 10.5},
            {'time': 8.0, 'sourceTime': 14.5},
            {'time': 10.0, 'sourceTime': 16.5},
            {'time': 11.5, 'sourceTime': 18.0},
            {'time': 13.5, 'sourceTime': 21.0},
        ]

    norm_dir = 'media/interactive/chronicles-trailer/music/'
    norm_files = {
        'audio:desolate_cry': norm_dir + 'desolate_cry_norm.mp3',
        'audio:trailer-morlock-intro': norm_dir + 'dread_morlock_intro_norm.mp3',
        'audio:trailer-death-star-riff': norm_dir + 'death_star_riff_norm.mp3',
        'audio:trailer-original-song': norm_dir + 'servotorization_original_norm.mp3',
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

    voice_plan = [
        (23.0, 'TRAILER.V12.OPEN_B', 0.0, 1.65, 'ИИ-Лорд: Это полная хуйня.'),
        (28.0, 'TRAILER.V12.OPEN_B', 1.72, 4.69, 'ИИ-Лорд: Услышат. И попросят заткнуться.'),
        (34.5, 'TRAILER.V12.ARK_INTRO', 0.0, None, 'ИИ-Лорд: Продакшен-Ковчег и Плейриум (цифровой наркотик)'),
        (52.5, 'TRAILER.V12.OFFICE', 0.0, 2.02, 'ИИ-Лорд: Из кают работать запрещено.'),
        (60.5, 'TRAILER.V12.OFFICE', 2.05, 7.00, 'ИИ-Лорд: Только опенспейс, Celeron и живое присутствие.'),
        (67.0, 'TRAILER.V12.OFFICE', 7.10, 10.91, 'ИИ-Лорд: Производительность передаётся воздушно-капельным путём.'),
        (86.5, 'TRAILER.V12.VENTILATION', 0.0, None, 'ИИ-Лорд: 20 тысяч сотрудников делят одну вентиляцию'),
        (96.5, 'TRAILER.V12.AIRLOCKS', 0.0, None, 'ИИ-Лорд: Персонал это ценит. Правда, шлюзы заварили'),
        # Kirill (solo) -> Mutant infestation (ROOM-III.КАТАСТРОФА) -> Christian 'oops.'
        (108.5, 'TRAILER.V12.NAME_KIRILL', 0.0, None, 'ИИ-Лорд: Кирилл Берёзкин.'),
        (110.3, 'TRAILER.V12.QUOTE_22GB', 0.0, None, 'Кирилл Берёзкин: нафармилось 22 ГБ — 346 копий'),
        (116.2, 'ROOM-III.КАТАСТРОФА', 28.10, 33.72, 'Лорд: 22 ГБ живой плоти сервера сожрали 346 мутантов'),
        (126.5, 'TRAILER.V12.NAME_CHRISTIAN', 0.0, None, 'ИИ-Лорд: Кристиан.'),
        (127.8, 'TRAILER.KRISTIAN', 5.00, 6.13, 'Кристиан: oops.'),
        (132.5, 'TRAILER.V12.OFFLINE', 0.0, None, 'ИИ-Лорд: Офлайн — вершина эффективности'),
        # Edik -> Khukhro -> Tkachev (strictly separate!) -> cow -> Gorin
        (145.0, 'TRAILER.V12.NAME_EDIK', 0.0, None, 'ИИ-Лорд: Эдуард Левин.'),
        (146.8, 'TRAILER.REQUEST', 5.20, 8.95, 'Эдик: выбираем простые решения…'),
        (152.0, 'TRAILER.V12.NAME_ARTEM_EGOR', 0.0, 0.92, 'ИИ-Лорд: Артём Хухро.'),
        (153.5, 'ROOM-IV.P015', 2.45, 10.635, 'Хухро: летающей роботизированной коровы… на переработку.'),
        (162.2, 'TRAILER.V12.NAME_ARTEM_EGOR', 1.06, 2.276, 'ИИ-Лорд: Егор Ткачёв.'),
        (163.6, 'ROOM-IV.P016', 5.70, 10.68, 'Ткачёв: летает и из вымени стреляет лазером и уничтожает города'),
        # 4.5s musical pause between cow and Gorin
        (173.5, 'TRAILER.V12.NAME_GORIN', 0.0, None, 'ИИ-Лорд: Алексей Горин.'),
        (175.1, 'TRAILER.V12.QUOTE_GORIN', 0.0, None, 'Горин: сидят без плееблов и обижаются'),
        (184.0, 'ROOM-II.P006', 7.00, 11.15, 'ИИ-Лорд: Пока в станке есть плейбак — по трубкам течёт бульон.'),
        (188.3, 'ROOM-II.P007', 0.0, 6.22, 'ИИ-Лорд: Нет плейбаков — био-узел отваливается от станины.'),
        (197.5, 'ROOM-IV.P022', 3.75, 6.85, 'Клиентархи: Из вами сделанных плейблов визуал брать не стоит :)'),
        (201.3, 'TRAILER.V12.NAME_MAMUSIN', 0.0, None, 'ИИ-Лорд: Максим Мамусин.'),
        (203.0, 'ROOM-IV.P023', 4.78, 6.22, 'Максим Мамусин: Заебись.'),
        # Finale with original chronicles song!
        (211.5, 'ROOM-I.P001', 2.30, 8.88, 'ИИ-Лорд: дату начала в Notion не поставил никто.'),
        (222.3, 'ROOM-I.P008', 0.0, 3.44, 'ИИ-Лорд: Одна ошибка в коде — акции обваливаются,'),
        (226.0, 'ROOM-I.P009', 0.0, 4.23, 'ИИ-Лорд: а совет директоров выпрыгивает в шлюз.'),
        (232.0, 'TRAILER.V12.FINE', 0.0, None, 'ИИ-Лорд: В остальном у нас всё прекрасно'),
        (262.0, 'TRAILER.V12.STINGER', 0.0, None, 'ИИ-Лорд: Трейлер окончен. До понедельника!'),
    ]

    DURATION = 268.0
    scene['duration'] = DURATION

    new_utts = []
    utt_ids = []
    voice_clips = []
    sub_clips = []
    spans: list[tuple[float, float]] = []
    speech_blocks = []

    for idx, (start, uid, s_in, s_out, label) in enumerate(voice_plan, 1):
        u = copy.deepcopy(old_utts[uid])
        if uid in ('TRAILER.V12.OPEN_B', 'TRAILER.V12.OFFICE', 'TRAILER.V12.NAME_ARTEM_EGOR', 'TRAILER.KRISTIAN', 'TRAILER.REQUEST') or uid.startswith(('ROOM-', 'VERDICT.')):
            u['id'] = f'TRAILER.V17.U{idx:02d}'
        if s_out is not None:
            u['words'] = [w for w in u['words'] if w['end'] >= s_in - 0.05 and w['start'] <= s_out + 0.05]
            txt = ' '.join(w['text'] for w in u['words'])
            dig = hashlib.sha256(txt.encode('utf-8')).hexdigest()
            u['textHash'] = dig
            u['audioTextHash'] = dig
            if uid == 'TRAILER.V12.NAME_ARTEM_EGOR':
                u['subtitleText'] = 'Артём Хухро.' if s_in < 0.5 else 'Егор Ткачёв.'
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

    # Visual frames: music transitions ALWAYS match a frame cut!
    frames = [
        (0.0, 23.0, 'image:trailer-existing-starfield', 'Анимированный космос · звёзды, лого Playbox на 10с, Morlock 7с под крик'),
        (23.0, 24.7, 'image:ai_lord_face_closeup_canonical_1080p', 'Лорд · Это полная хуйня (резкий срез после фразы)'),
        (24.7, 28.0, 'image:ship_cistam', 'Пауза · старт Death Star Riff на смене кадра'),
        (28.0, 31.0, 'image:ai_lord_face_eyes_macro_gemini_1080p', 'Лорд · Услышат. И попросят заткнуться.'),
        (31.0, 34.5, 'image:kovcheg_ark_ship_exterior_cistam', 'Пауза · сразу ушли с лица Лорда'),
        (34.5, 41.5, 'image:retro_film_playrium_trap_conveyor_v1', 'Продакшен-Ковчег и цех варки Плейриума'),
        (41.5, 46.5, 'image:humanoid_zombie_smartphone_v1', 'Тяжёлый цифровой наркотик · человек со смартфоном'),
        (46.5, 52.5, 'image:trailer-impact-black', 'Чёрный · Они съебались на край Вселенной...'),
        (52.5, 54.6, 'image:retro_film_airlock_gatekeeper_gemini_v1', 'Из кают работать запрещено'),
        (54.6, 60.5, 'image:trailer-impact-black', 'Пауза + Чёрный · Чтобы всё равно сидеть в офисе'),
        (60.5, 67.0, 'image:retro_film_feed_tubes_coders_v7', 'Только опенспейс, Celeron и живое присутствие (без затяжки!)'),
        (67.0, 72.5, 'image:ai_lord_throne_book_reading_narrator', 'Лорд · Производительность передаётся воздушно-капельным путём'),
        (72.5, 86.5, 'image:trailer-impact-black', 'Чёрный · Один корабль / 20 тысяч приматов / Разумная жизнь'),
        (86.5, 93.5, 'image:retro_film_openspace_ventilation_gemini_v1', 'Вентиляция и корпоративная культура'),
        (93.5, 96.5, 'image:kovcheg_ark_ship_exterior_cistam', 'Пауза перед шлюзами'),
        (96.5, 105.0, 'image:retro_film_airlock_gatekeeper_gemini_v1', 'Персонал ценит · шлюзы заварили'),
        (105.0, 108.5, 'image:kovcheg_ark_ship_exterior_cistam', 'Пауза после шлюзов'),
        (108.5, 116.2, 'image:media/visual/generated/Gui/full-portraits/retro_film_kirill_beryozkin_v2.png', 'Кирилл Берёзкин (соло) · нафармилось 22 ГБ'),
        (116.2, 126.5, 'image:retro_film_macro_facehugger_critters_microchip_3', 'Заражение мутантами · 346 мутантов на микрочипах'),
        (126.5, 132.5, 'image:retro_film_kristian_repository_guardian_v2', 'Кристиан · oops.'),
        (132.5, 141.7, 'image:retro_film_openspace_smoking_room_large_window_mold_gemini_v2', 'Офлайн · курилка/опенспейс'),
        (141.7, 145.0, 'image:retro_film_ai_lord_throne_room_grand_eyes_v6', 'Пауза · ушли в зал'),
        (145.0, 152.0, 'image:retro_warhammer_eduard_levin_gpt_v3', 'Эдик · простые решения'),
        (152.0, 162.2, 'image:retro_film_artem_khukhro_guyver_gemini_v19', 'Артём Хухро · роботизированная корова'),
        (162.2, 169.0, 'image:retro_horror_film_egor_mickey_vat_v14', 'Егор Ткачёв · стреляет лазером и уничтожает города'),
        (169.0, 173.5, 'image:retro_film_space_cyber_cow_lasers_gemini_v1', 'Кибер-корова + музыкальная пауза'),
        (173.5, 184.0, 'image:retro_film_gorin_batman_cowl_gemini_v20', 'Алексей Горин · старт 2-й части песни на смене кадра'),
        (184.0, 188.5, 'image:retro_film_feed_tubes_coders_v7', 'Питательные трубки · пока в станке есть плейбак'),
        (188.5, 197.5, 'image:retro_film_coders_openspace_desiccated_corpse_v13', 'Био-узел с лязгом отваливается от станины'),
        (197.5, 201.3, 'image:retro_film_clientarch_fleet_revisions_volley_v1', 'Клиентархи · визуал брать не стоит :)'),
        (201.3, 207.5, 'image:retro_film_maksim_mamusin_android_coding_gemini_pro_v8', 'Максим Мамусин · Заебись'),
        (207.5, 211.5, 'image:ai_lord_concert_arena_wide', 'Концерт · Квартальный отчёт'),
        (211.5, 218.1, 'image:retro_film_act2_dashboard_altar_crypt_gemini_v1', 'Алтарь Notion · дату начала не поставил никто'),
        (218.1, 222.3, 'image:ai_lord_calm_singing', 'Концерт · музыкальная пауза на 3-й минуте'),
        (222.3, 232.0, 'image:retro_film_clientarch_billionaires_space_freeze_gemini_v10', 'Акции обваливаются · совет директоров выпрыгивает в шлюз'),
        (232.0, 238.5, 'image:retro_film_ai_lord_throne_room_grand_eyes_v6', 'Тронный зал · В остальном всё прекрасно'),
        (238.5, 243.3, 'image:02_calm_audience_pov', 'Концерт · зал на финальных титрах'),
        (243.3, 248.8, 'image:01_calm_wing_profile', 'Концерт · сцена сбоку на титрах'),
        (248.8, 252.5, 'image:03_calm_over_shoulder', 'Концерт · вид со сцены на зал'),
        (252.5, 255.0, 'image:ai_lord_concert_extreme_low_angle', 'Концерт · пик финала'),
        (255.0, 261.5, 'image:series_title_logo', 'Логотип «Сыгравший в ящик» на чёрном экране'),
        (261.5, DURATION, 'image:trailer-impact-black', 'Чёрный · финальный стингер Лорда'),
    ]
    frame_clips = [
        {'id': 'v20.cow.rtl.4' if aid == 'image:retro_film_space_cyber_cow_lasers_gemini_v1' else f'v17.frame.{i:02d}',
         'sceneId': SCENE, 'trackId': 'V1', 'kind': 'frame',
         'label': label, 'start': scene_ref(a), 'end': scene_ref(b), 'assetId': aid, 'cleanExposure': 0}
        for i, (a, b, aid, label) in enumerate(frames, 1)
    ]

    # Slack screenshots on V2 (strictly 100% matching quotes only, chronicles format: x:0.74, y:0.3, width:0.42)
    slacks = [
        (153.8, 161.8, 'image:07a_cow_khukhro', 'Переписка Хухро · корова с лучом'),
        (163.6, 168.8, 'image:07b_cow_tkachev', 'Переписка Ткачёва · лазер из вымени'),
    ]
    slack_clips = [
        {'id': f'v17.slack.{i:02d}', 'sceneId': SCENE, 'trackId': 'V2', 'kind': 'image',
         'label': label, 'assetId': aid, 'start': scene_ref(a), 'end': scene_ref(b),
         'transform': {'x': 0.74, 'y': 0.3, 'width': 0.42, 'opacity': 1}}
        for i, (a, b, aid, label) in enumerate(slacks, 1)
    ]

    # Nameplate badges sequentially (Khukhro -> Tkachev!)
    badges = [
        (108.5, 116.0, 'image:avatar_kirill', 'КИРИЛЛ БЕРЁЗКИН', 'Магистр Циклической Несовместимости', '#f72585'),
        (126.5, 131.5, 'image:avatar_christian', 'Кристиан', 'Хранитель Чистой Ветки', '#06d6a0'),
        (145.0, 151.2, 'image:avatar_eduard', 'ЭДУАРД ЛЕВИН', 'Зодчий Игрового Замысла', '#06d6a0'),
        (152.0, 161.8, 'image:avatar_huhro', 'АРТЁМ ХУХРО', 'Техноэкзорцист Графической Скверны', '#e76f51'),
        (162.2, 169.0, 'image:avatar_egor', 'ЕГОР ТКАЧЁВ', 'Преподобный Толкователь Воли Клиентархов', '#fb8500'),
        (173.5, 182.5, 'image:avatar_gorin', 'АЛЕКСЕЙ ГОРИН', 'Верховный Надзиратель Конвейера', '#ffd166'),
        (201.3, 206.8, 'image:avatar_mamusin', 'МАКСИМ МАМУСИН', 'Палач Старого Стека', '#48cae4'),
    ]
    badge_clips = [
        {'id': f'v17.badge.{i:02d}', 'sceneId': SCENE, 'trackId': 'V3', 'kind': 'nameplate',
         'avatarAssetId': av_id, 'text': name, 'title': role, 'color': col,
         'layout': 'character', 'typewriter': True,
         'transform': {'x': 0.04, 'y': 0.05, 'width': 0.7, 'opacity': 1},
         'start': scene_ref(a), 'end': scene_ref(b)}
        for i, (a, b, av_id, name, role, col) in enumerate(badges, 1)
    ]

    # Title cards: cyan-green chronicles style, split 'ОДИН КОРАБЛЬ.' and 'ДВАДЦАТЬ ТЫСЯЧ ПРИМАТОВ.'
    raw_screens = [
        (16.0, 'В КОСМОСЕ НИКТО НЕ УСЛЫШИТ ТВОЙ КРИК.'),
        (46.5, 'ОНИ СЪЕБАЛИСЬ НА КРАЙ ВСЕЛЕННОЙ...'),
        (55.5, 'ЧТОБЫ ВСЁ РАВНО СИДЕТЬ В ОФИСЕ.'),
        (72.5, 'ОДИН КОРАБЛЬ.'),
        (76.5, 'ДВАДЦАТЬ ТЫСЯЧ ПРИМАТОВ.'),
        (81.5, 'РАЗУМНАЯ ЖИЗНЬ В ЧАТАХ НЕ ОБНАРУЖЕНА.'),
        (207.5, 'ХУЛИ ВЫ ЛЫБИТЕСЬ? ЭТО ВАШ КВАРТАЛЬНЫЙ ОТЧЁТ.'),
        (238.8, 'СОБЫТИЯ ВЫМЫШЛЕНЫ. ПРОЁБЫ — ДОКУМЕНТАЛЬНЫЕ.'),
        (243.3, 'ОТ СОЗДАТЕЛЕЙ ТРИЛЛЕРА «ПЛЕЙБЛ ЗА ДВА ДНЯ, ПРАВКИ НА МЕСЯЦ».'),
        (248.8, 'СМОТРИТЕ НА РАБОЧИХ МОНИТОРАХ. ДОЛГОЕ МОРГАНИЕ ЗАСЧИТЫВАЕТСЯ КАК ПРОГУЛ.'),
        (252.5, 'ХУЙ ЗНАЕТ КОГДА.'),
    ]
    screen_clips = []
    for i, (a, txt) in enumerate(raw_screens, 1):
        b = min(a + title_dur(txt), raw_screens[i][0] - 0.1 if i < len(raw_screens) and raw_screens[i][0] - a < 10 else a + title_dur(txt))
        if i == 1:
            b = 22.8
        screen_clips.append({
            'id': f'v17.screen.{i:02d}', 'sceneId': SCENE, 'trackId': 'V4', 'kind': 'screen',
            'screenStyle': 'title', 'label': txt, 'start': scene_ref(a), 'end': scene_ref(b),
            'text': txt, 'fadeOut': 0.2, 'transform': {'x': 0.5, 'y': 0.50, 'scale': 1.0, 'opacity': 1},
        })

    # Music strictly aligned to frame cuts! Finale uses original chronicles song (servotorization_original_norm)!
    music_plan = [
        (0.0, 'audio:desolate_cry', 10.0, 26.0, 1.0, 0.5, 0.4, 'desolate_cry (0..16с, срез на смене кадра)'),
        (16.0, 'audio:trailer-morlock-intro', 0.0, 7.0, 1.0, 0.0, 0.03, 'Morlock Intro (16..23с, резкий обрыв на Лорде)'),
        (24.7, 'audio:trailer-death-star-riff', 45.0, 189.3, 1.0, 0.3, 0.4, 'Death Star Riff (24.7..169.0с, срез на кадре коровы)'),
        (169.0, 'audio:trailer-original-song', 143.0, 235.0, 1.0, 0.1, 0.15, 'Финал оригинала хроник (169.0..261.0с, цельно без разрыва куплетов до пика перед стингером)'),
    ]
    music_clips = []
    for i, (start, aid, s_in, s_out, gain, fi, fo, label) in enumerate(music_plan, 1):
        end = start + (s_out - s_in)
        music_clips.append({
            'id': f'v17.music.{i:02d}', 'sceneId': SCENE, 'trackId': 'A2', 'kind': 'audio',
            'label': label, 'assetId': aid, 'start': scene_ref(start), 'end': scene_ref(end),
            'sourceIn': s_in, 'sourceOut': s_out, 'gain': gain, 'fadeIn': fi, 'fadeOut': fo,
            'envelope': envelope(start, end, [(a, b, .55) for a, b in spans if a < end and b > start]),
        })

    p['clips'] = frame_clips + slack_clips + badge_clips + screen_clips + sub_clips + voice_clips + music_clips
    intro = '# Хроники Плейбокса · Трейлер V17\n\n' + '\n\n'.join(speech_blocks) + '\n\n'
    TARGET.write_text(intro + '```chronicles-config\n' + json.dumps(p, ensure_ascii=False, indent=2) + '\n```' + tail, encoding='utf-8')
    print('written', TARGET.relative_to(ROOT))


if __name__ == '__main__':
    main()
