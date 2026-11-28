"""Build trailer V11:
- 0..16s: desolate_cry (from 10s), animated starfield, Playbox logo at 10s -> 13.5..16s pause
- 16..23s: 'В КОСМОСЕ НИКТО НЕ УСЛЫШИТ ТВОЙ КРИК.' + Dread_Morlock_War_March_90s_Intro_Build (7s, sharp cut at 23s)
- 23s: Lord 'Это полная хуйня.' -> 3.3s music gap -> 'Услышат. И попросят заткнуться.' -> 3.5s gap -> ARK_INTRO
- All chronicle frames matched 1-to-1 to exact topic of each line!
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
MORLOCK_PATH = 'media/interactive/chronicles-trailer/music/dread_morlock_war_march_intro.mp3'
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


def main() -> None:
    head, project, tail = load(BACKUP_V06)
    _, chron_proj, _ = load(CHRONICLES)
    tts = json.loads(TTS_CACHE.read_text(encoding='utf-8'))
    p = copy.deepcopy(project)
    p['id'] = 'playbox-chronicles-14-trailer-v11'
    p['title'] = 'Хроники Плейбокса · Трейлер V11'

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

    if not any(a['id'] == 'audio:desolate_cry' for a in p['assets']):
        p['assets'].append({'id': 'audio:desolate_cry', 'kind': 'audio', 'key': 'desolate_cry', 'duration': 282.05})

    with av.open(str(ROOT / MORLOCK_PATH)) as mf:
        morlock_dur = round(sum(f.samples / f.sample_rate for f in mf.decode(audio=0)), 4)
    p['assets'].append({
        'id': 'audio:trailer-morlock-intro', 'kind': 'audio', 'path': MORLOCK_PATH,
        'duration': morlock_dur, 'sha256': hashlib.sha256((ROOT / MORLOCK_PATH).read_bytes()).hexdigest(),
    })

    for key in ('playbox_real_logo', 'series_title_logo'):
        if not any(a['id'] == 'image:' + key for a in p['assets']):
            p['assets'].append({'id': 'image:' + key, 'kind': 'image', 'path': ''})

    # Copy all chronicle image assets so every matched frame resolves cleanly
    chron_img_assets = {a['id']: a for a in chron_proj['assets'] if a['kind'] == 'image'}
    for aid, ca in chron_img_assets.items():
        if not any(a['id'] == aid for a in p['assets']):
            p['assets'].append(copy.deepcopy(ca))

    old_utts = {u['id']: u for u in p['utterances']}
    chron_utts = {u['id']: u for u in chron_proj['utterances']}
    chron_assets = {a['id']: a for a in chron_proj['assets']}

    for uid in ('ROOM-I.P001', 'ROOM-I.P008', 'ROOM-I.P009', 'ROOM-II.P006', 'ROOM-II.P007', 'ROOM-IV.P016', 'ROOM-IV.P022', 'ROOM-IV.P023'):
        cu = copy.deepcopy(chron_utts[uid])
        ca = copy.deepcopy(chron_assets[cu['audioAssetId']])
        aid = f'audio:v11.chron.{uid.lower()}'
        ca['id'] = aid
        if not any(a['id'] == aid for a in p['assets']):
            p['assets'].append(ca)
        cu['audioAssetId'] = aid
        old_utts[uid] = cu

    tts_speakers = {
        'TRAILER.V12.OPEN_B': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.ARK_INTRO': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.OFFICE': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.VENTILATION': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.OFFLINE': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.AIRLOCKS': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.FINE': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.STINGER': ('lord', 'ИИ-Лорд'),
        'TRAILER.V12.QUOTE_22GB': ('narrator', 'Кирилл Берёзкин'),
        'TRAILER.V12.QUOTE_GORIN': ('narrator', 'Горин'),
    }
    for uid, meta in tts.items():
        aid = f'audio:v11.tts.{uid.lower()}'
        p['assets'].append({'id': aid, 'kind': 'audio', 'path': meta['file'], 'duration': meta['duration'], 'sha256': meta['audio_sha256']})
        sid, sname = tts_speakers[uid]
        old_utts[uid] = {
            'id': uid, 'speakerId': sid, 'speaker': sname, 'subtitleText': meta['text'],
            'duration': meta['duration'], 'words': meta['words'],
            'audioAssetId': aid, 'textHash': meta['text_sha256'], 'audioTextHash': meta['text_sha256'],
        }

    # Exact TRAILER_CHANGE_PLAN.md + split OPEN_B with musical pauses
    voice_plan = [
        (23.0, 'TRAILER.V12.OPEN_B', 0.0, 1.65, 'ИИ-Лорд: Это полная хуйня.'),
        (28.0, 'TRAILER.V12.OPEN_B', 1.72, 4.69, 'ИИ-Лорд: Услышат. И попросят заткнуться.'),
        (34.5, 'TRAILER.V12.ARK_INTRO', 0.0, None, 'ИИ-Лорд: Продакшен-Ковчег и Плейриум'),
        (52.0, 'TRAILER.V12.OFFICE', 0.0, None, 'ИИ-Лорд: Из кают работать запрещено'),
        (69.0, 'TRAILER.V12.VENTILATION', 0.0, None, 'ИИ-Лорд: Двадцать тысяч сотрудников делят одну вентиляцию'),
        (79.5, 'TRAILER.V12.QUOTE_22GB', 0.0, None, 'Кирилл Берёзкин: нафармилось 22 ГБ — 346 копий'),
        (85.5, 'TRAILER.KRISTIAN', 5.00, 6.13, 'Кристиан: oops.'),
        (90.5, 'TRAILER.V12.OFFLINE', 0.0, None, 'ИИ-Лорд: Офлайн — вершина эффективности'),
        (103.5, 'TRAILER.REQUEST', 5.20, 8.95, 'Эдик: выбираем простые решения, которые хорошо выглядят…'),
        (108.0, 'ROOM-IV.P016', 5.70, 8.60, 'Артём Хухро и Егор Ткачёв: летает и из вымени стреляет лазером'),
        (111.5, 'TRAILER.V12.QUOTE_GORIN', 0.0, None, 'Горин: сидят без плееблов и обижаются'),
        (120.5, 'ROOM-II.P006', 7.00, 11.15, 'ИИ-Лорд: Пока в станке есть плейбак — по трубкам течёт бульон.'),
        (124.8, 'ROOM-II.P007', 0.0, 6.22, 'ИИ-Лорд: Нет плейбаков — клапан перекрывает еду'),
        (134.0, 'ROOM-IV.P022', 3.75, 6.85, 'Клиентархи: Из вами сделанных плейблов визуал брать не стоит :)'),
        (137.5, 'ROOM-IV.P023', 4.78, 6.22, 'Максим Мамусин: Заебись.'),
        # Finale: continuous song fragment (140..151.5), then guitar solo (151.5..191) with divider pause
        (152.0, 'ROOM-I.P001', 2.30, 8.88, 'ИИ-Лорд: дату начала в Notion не поставил никто.'),
        (162.8, 'ROOM-I.P008', 0.0, 3.44, 'ИИ-Лорд: Одна ошибка в коде — акции обваливаются,'),
        (166.5, 'ROOM-I.P009', 0.0, 4.23, 'ИИ-Лорд: а совет директоров выпрыгивает в шлюз.'),
        (172.5, 'TRAILER.V12.AIRLOCKS', 0.0, None, 'ИИ-Лорд: Персонал это ценит. Правда, шлюзы заварили'),
        (182.5, 'TRAILER.V12.FINE', 0.0, None, 'ИИ-Лорд: В остальном у нас всё прекрасно'),
        (212.0, 'TRAILER.V12.STINGER', 0.0, None, 'ИИ-Лорд: Трейлер окончен. До понедельника!'),
    ]

    DURATION = 218.0
    scene['duration'] = DURATION

    new_utts = []
    utt_ids = []
    voice_clips = []
    spans: list[tuple[float, float]] = []
    speech_blocks = []

    for idx, (start, uid, s_in, s_out, label) in enumerate(voice_plan, 1):
        u = copy.deepcopy(old_utts[uid])
        if uid in ('TRAILER.V12.OPEN_B', 'TRAILER.KRISTIAN', 'TRAILER.REQUEST') or uid.startswith('ROOM-'):
            u['id'] = f'TRAILER.V11.U{idx:02d}'
        if s_out is not None:
            u['words'] = [w for w in u['words'] if w['end'] >= s_in - 0.05 and w['start'] <= s_out + 0.05]
            txt = ' '.join(w['text'] for w in u['words'])
            dig = hashlib.sha256(txt.encode('utf-8')).hexdigest()
            u['textHash'] = dig
            u['audioTextHash'] = dig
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
        spans.append((start, end))
        speech_blocks.append(f'[ГОЛОС ЛОРДА {u["id"]}]\n' + ' '.join(w['text'] for w in u['words']) + '\n[КОНЕЦ РЕПЛИКИ]')

    p['utterances'] = new_utts
    scene['utteranceIds'] = utt_ids

    # Thematic 1-to-1 matched chronicle frames
    frames = [
        (0.0, 23.0, 'image:trailer-existing-starfield', 'Космос · звёзды, лого Playbox на 10с, Morlock 7с под крик'),
        (23.0, 28.0, 'image:ai_lord_face_closeup_canonical_1080p', 'Лорд · Это полная хуйня (резкий обрыв)'),
        (28.0, 34.5, 'image:ai_lord_face_eyes_macro_gemini_1080p', 'Лорд · Услышат. И попросят заткнуться + проигрыш'),
        (34.5, 40.5, 'image:ship_cistam', 'Ковчег «Сыгравший в ящик» в космосе'),
        (40.5, 46.5, 'image:retro_film_playrium_trap_conveyor_v1', 'Варим Плейриум — цех сборки'),
        (46.5, 52.0, 'image:trailer-impact-black', 'Чёрный · Они съебались на край Вселенной'),
        (52.0, 64.0, 'image:retro_film_feed_tubes_coders_v7', 'Опенспейс · моноблоки Celeron и прикованный экипаж'),
        (64.0, 69.0, 'image:trailer-impact-black', 'Чёрный · Двадцать тысяч приматов'),
        (69.0, 79.5, 'image:retro_film_openspace_ventilation_gemini_v1', 'Вентиляция в прокуренном опенспейсе'),
        (79.5, 85.5, 'image:retro_film_server_mold_human_teeth_4', '22 ГБ плоти и зубов (346 копий пакета)'),
        (85.5, 90.5, 'image:retro_film_kristian_repository_guardian_v2', 'Кристиан · oops.'),
        (90.5, 103.5, 'image:retro_film_coders_openspace_desiccated_corpse_v13', 'Офлайн · кто реально потеет, а кто сдох за монитором'),
        (103.5, 108.0, 'image:retro_warhammer_eduard_levin_gpt_v3', 'Эдик · простые решения'),
        (108.0, 111.5, 'image:retro_film_space_cyber_cow_lasers_gemini_v1', 'Кибер-корова стреляет лазером из вымени'),
        (111.5, 120.5, 'image:retro_film_gorin_batman_cowl_gemini_v20', 'Горин · сидят без плееблов и обижаются'),
        (120.5, 125.0, 'image:retro_film_feed_tubes_coders_v7', 'Питательные трубки · пока в станке есть плейбак'),
        (125.0, 134.0, 'image:retro_film_coders_openspace_desiccated_corpse_v13', 'Био-узел отваливается от станины'),
        (134.0, 137.5, 'image:retro_film_clientarch_fleet_revisions_volley_v1', 'Флот Клиентархов · визуал брать не стоит :)'),
        (137.5, 140.0, 'image:retro_film_maksim_mamusin_android_coding_gemini_pro_v8', 'Максим Мамусин · Заебись'),
        (140.0, 147.5, 'image:ai_lord_concert_arena_wide', 'Фрагмент финальной песни · арена'),
        (147.5, 151.5, 'image:trailer-impact-black', 'Чёрный · Квартальный отчёт'),
        (151.5, 158.6, 'image:retro_film_act2_dashboard_altar_crypt_gemini_v1', 'Гитарный проигрыш · алтарь Notion'),
        (158.6, 162.8, 'image:kovcheg_ark_ship_exterior_cistam', 'Разделительная музыкальная пауза (4.2 с)'),
        (162.8, 172.5, 'image:retro_film_clientarch_billionaires_space_freeze_gemini_v10', 'Совет директоров выпрыгивает в открытый шлюз'),
        (172.5, 182.5, 'image:retro_film_airlock_gatekeeper_gemini_v1', 'Шлюзы заварили · гермостворки и вахтёр'),
        (182.5, 191.0, 'image:retro_film_ai_lord_throne_room_grand_eyes_v6', 'Тронный зал Лорда · В остальном всё прекрасно'),
        (191.0, 204.0, 'image:trailer-impact-black', 'Чёрный · эмоциональный пик и финальные титры'),
        (204.0, 211.5, 'image:series_title_logo', 'Логотип «Сыгравший в ящик» на чёрном экране'),
        (211.5, DURATION, 'image:trailer-impact-black', 'Чёрный · финальный стингер Лорда'),
    ]
    frame_clips = [
        {'id': f'v11.frame.{i:02d}', 'sceneId': SCENE, 'trackId': 'V1', 'kind': 'frame',
         'label': label, 'start': scene_ref(a), 'end': scene_ref(b), 'assetId': aid, 'cleanExposure': 0}
        for i, (a, b, aid, label) in enumerate(frames, 1)
    ]

    screens = [
        (16.0, 22.8, 'В КОСМОСЕ НИКТО НЕ УСЛЫШИТ ТВОЙ КРИК.', .48, 1.15, 0.15),
        (46.5, 51.5, 'ОНИ СЪЕБАЛИСЬ НА КРАЙ ВСЕЛЕННОЙ... ЧТОБЫ ВСЁ РАВНО СИДЕТЬ В ОФИСЕ.', .48, 1.0, 0.2),
        (64.0, 68.5, 'ОДИН КОРАБЛЬ. ДВАДЦАТЬ ТЫСЯЧ ПРИМАТОВ. РАЗУМНАЯ ЖИЗНЬ В ЧАТАХ НЕ ОБНАРУЖЕНА.', .48, 0.95, 0.2),
        (147.5, 151.2, 'ХУЛИ ВЫ ЛЫБИТЕСЬ? ЭТО ВАШ КВАРТАЛЬНЫЙ ОТЧЁТ.', .48, 1.05, 0.2),
        (191.0, 194.5, 'СОБЫТИЯ ВЫМЫШЛЕНЫ. ПРОЁБЫ — ДОКУМЕНТАЛЬНЫЕ.', .48, 1.05, 0.2),
        (194.5, 198.2, 'ОТ СОЗДАТЕЛЕЙ ТРИЛЛЕРА «ПЛЕЙБЛ ЗА ДВА ДНЯ, ПРАВКИ НА МЕСЯЦ».', .48, 0.95, 0.2),
        (198.2, 201.8, 'СМОТРИТЕ НА РАБОЧИХ МОНИТОРАХ. ДОЛГОЕ МОРГАНИЕ ЗАСЧИТЫВАЕТСЯ КАК ПРОГУЛ.', .48, 0.90, 0.2),
        (201.8, 204.0, 'ХУЙ ЗНАЕТ КОГДА.', .48, 1.30, 0.2),
    ]
    screen_clips = [
        {'id': f'v11.screen.{i:02d}', 'sceneId': SCENE, 'trackId': 'V4', 'kind': 'screen',
         'screenStyle': 'trailer', 'label': txt, 'start': scene_ref(a), 'end': scene_ref(b),
         'text': txt, 'fadeOut': fade, 'transform': {'x': 0.5, 'y': y, 'scale': sc, 'opacity': 1}}
        for i, (a, b, txt, y, sc, fade) in enumerate(screens, 1)
    ]

    music_plan = [
        (0.0, 'audio:desolate_cry', 10.0, 26.5, 1.0, 0.5, 0.8, 'desolate_cry (с 10-й секунды до крика)'),
        (16.0, 'audio:trailer-morlock-intro', 0.0, 7.0, 1.0, 0.8, 0.04, 'Dread_Morlock_War_March_90s_Intro_Build (7с, резкий обрыв Лордом)'),
        (24.5, 'audio:trailer-death-star-riff', 45.0, 160.5, 1.0, 0.3, 0.5, 'Death Star Riff: плотный драйв и длинные проигрыши (с 45с)'),
        (140.0, 'audio:trailer-continuous-finale', 0.0, 11.5, .95, 0.3, 0.3, 'Финальная песня: связный фрагмент'),
        (151.5, 'audio:trailer-cover-suno', 59.3, 99.0, .90, 0.3, 0.4, 'Гитарный проигрыш с комментариями и разделительной паузой'),
        (191.0, 'audio:trailer-cover-suno', 210.4, 224.0, 1.0, 0.2, 1.0, 'Эмоциональный пик под финальные надписи и лого'),
    ]
    music_clips = []
    for i, (start, aid, s_in, s_out, gain, fi, fo, label) in enumerate(music_plan, 1):
        end = start + (s_out - s_in)
        music_clips.append({
            'id': f'v11.music.{i:02d}', 'sceneId': SCENE, 'trackId': 'A2', 'kind': 'audio',
            'label': label, 'assetId': aid, 'start': scene_ref(start), 'end': scene_ref(end),
            'sourceIn': s_in, 'sourceOut': s_out, 'gain': gain, 'fadeIn': fi, 'fadeOut': fo,
            'envelope': envelope(start, end, [(a, b, .55) for a, b in spans if a < end and b > start]),
        })

    p['clips'] = frame_clips + screen_clips + voice_clips + music_clips
    intro = '# Хроники Плейбокса · Трейлер V11\n\n' + '\n\n'.join(speech_blocks) + '\n\n'
    TARGET.write_text(intro + '```chronicles-config\n' + json.dumps(p, ensure_ascii=False, indent=2) + '\n```' + tail, encoding='utf-8')
    print('written', TARGET.relative_to(ROOT))


if __name__ == '__main__':
    main()
