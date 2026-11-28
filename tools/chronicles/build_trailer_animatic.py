"""Build trailer animatic V09: the Auralnauts reference structure on our own three tracks.

Source of the timing: docs/guardians_edition/implementation/REFERENCE_AURALNAUTS_TRAILER_TRANSCRIPT.md
(every caption line measured frame by frame, ±0.1 s; voice slots from Whisper word timings).
Captions are a Russian adaptation of the reference trick captions (Gemini, edited); the twelve voice
slots are filled with our recorded V05 lines. V05 (trailer-project.md) is only read.

Usage:  python tools/chronicles/build_trailer_animatic.py [--replace]
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / 'repo/src/chronicles/trailer-project.md'
TARGET = ROOT / 'repo/src/chronicles/trailer-animatic-project.md'
VERSION = 'V11'
TEXT_ONLY = False  # V11: основа V09 до 98.7 с, затем финальный блок (2+2+4 строчки -> длинный проигрыш с рассказом -> эмоциональный финал)
DOC = 'docs/guardians_edition/implementation/TRAILER_ANIMATIC_V11_20261128.md'
SPEAKERS = {'OPEN': 'Лорд', 'ARK': 'Лорд', 'SERVER': 'Лорд', 'FLEET': 'Лорд', 'END': 'Лорд', 'REQUEST': 'Эдик',
            'RESPONSE': 'Эдик', 'MAMUSIN': 'Мамусин', 'KRISTIAN': 'Кристиан'}
SCENE = 'TRAILER'
DURATION = 169.5  # финал V11 с расширенной концовкой

# Each caption line is its own clip: (appear, disappear, text, y centre 0..1, size = reference line height / 16 px).
# Times and positions are the reference's (measured on 640x360 frames); reference wording in the comment.
LINES: list[tuple[float, float, str, float, float]] = [
    (0.5, 3.7, 'Одна нота', .478, 1.0),                                  # A SINGLE NOTE
    (2.6, 3.8, 'на фоне общих планов', .547, .9),                         # OVER ESTABLISHING SHOTS
    (4.5, 7.7, 'Ещё одна нота', .478, 1.0),                              # ANOTHER SINGLE NOTE
    (6.6, 7.8, 'на фоне ещё одних общих планов', .547, .9),               # OVER MORE ESTABLISHING SHOTS
    (8.6, 12.7, 'Низкий БВААА', .48, 1.0),                               # LOW BWAAA
    (10.5, 12.7, 'а затем', .539, .95),                                  # FOLLOWED BY
    (10.5, 12.7, 'весомое заявление или вопрос', .594, .95),              # PONDEROUS STATEMENT OR QUESTION
    (16.5, 19.0, 'Доканчиваем заявление', .481, 1.0),                    # FINISH STATEMENT WITH
    (16.5, 19.0, 'откровением, взрывающим мозг', .536, 1.0),              # MIND BLOWING REVELATION
    (24.4, 26.4, 'Заставка студии', .478, 1.0),                          # STUDIO VANITY CARD
    (26.4, 35.8, 'Неожиданный кавер', .478, 1.0),                        # INTRODUCE UNEXPECTED COVER
    (28.5, 35.8, 'на классический хит', .536, 1.0),                      # OF A CLASSIC HIT
    (36.5, 39.4, 'Большой кадр с VFX', .461, 1.8),                       # BIG VFX SHOT
    (36.5, 39.4, 'и БВААА', .547, .9),                                   # with BWAAA
    (38.8, 41.1, 'а затем', .642, .95),                                  # FOLLOWED BY
    (38.8, 41.1, 'мрачные вести', .70, .95),                             # DARK TIDINGS
    (44.5, 49.6, 'Наращиваем музыкальные слои', .478, 1.0),              # INCREASE MUSICAL LAYERS
    (47.7, 49.6, 'а затем', .572, .95),                                  # FOLLOWED BY A
    (47.7, 49.6, 'призыв к действию', .631, .95),                        # CALL TO ACTION
    (52.3, 55.8, 'Кадры главных героев', .478, 1.0),                     # SHOTS OF MAIN CHARACTERS
    (52.3, 55.8, 'с надеждой на лицах', .536, 1.0),                      # LOOKING HOPEFUL
    (58.5, 58.83, 'Кадр 1', .467, 1.5),                                  # SHOT 1
    (58.83, 59.16, 'Кадр 2', .467, 1.5),
    (59.16, 59.49, 'Кадр 3', .467, 1.5),
    (59.49, 59.8, 'Кадр 4', .467, 1.5),
    (60.5, 64.0, 'Кадр с', .394, 1.1),                                   # A SHOT OF
    (60.5, 64.0, 'кем-то или чем-то', .492, 1.9),                        # SOMEONE OR SOMETHING
    (60.5, 64.0, 'плохим', .606, 1.75),                                  # BAD
    (64.0, 64.6, 'Быстрые кадры', .461, 1.95),                           # QUICK SHOTS
    (64.6, 65.8, 'Быстрые кадры', .447, 2.6),                            # QUICK SHOTS (крупнее)
    (65.8, 67.7, 'Музыка нагнетает до…', .444, 2.5),                     # MUSIC BUILDS TO…
    (67.8, 71.3, 'Следующим летом', .32, 1.9),                           # NEXT SUMMER
    (67.8, 71.3, 'весной', .433, 1.9),                                   # SPRING
    (67.9, 71.3, 'осенью', .55, 1.9),                                    # FALL
    (67.9, 71.3, 'или к Новому году', .661, 1.9),                        # OR CHRISTMAS
    (71.3, 74.1, 'Монтаж', .467, 1.5),                                   # MONTAGE FEATURING
    (71.3, 74.1, 'из готовых кадров с VFX', .556, 1.5),                  # AVAILABLE VFX SHOTS
    (74.1, 75.8, 'От визионера Лорда', .478, 1.0),                       # FROM VISIONARY DIRECTOR
    (74.1, 75.8, 'Лорда', .553, 1.3),                                    # DIRECTOR
    (75.8, 78.7, 'Музыкальная аранжировка', .447, 1.15),                 # MUSICAL ARRANGEMENT
    (75.8, 78.7, 'кавера становится увереннее,', .517, 1.25),            # OF COVER IS MORE CONFIDENT,
    (75.8, 78.7, 'почти дерзкой', .58, 1.1),                             # ALMOST DEFIANT
    (78.7, 79.4, 'Продолжаем повышать ставки', .475, 1.1),               # KEEP RAISING STAKES WITH
    (78.7, 79.4, 'всеми оставшимися VFX', .542, 1.05),                   # ANY REMAINING VFX SHOTS
    (79.4, 79.6, 'Все VFX', .461, 1.5),                                  # ALL THE VFX (вспышка)
    (79.6, 80.5, 'Продолжаем повышать ставки', .475, 1.1),
    (79.6, 80.5, 'всеми оставшимися VFX', .542, 1.05),
    (80.5, 81.9, 'Все VFX', .461, 1.5),                                  # ALL THE VFX
    (81.9, 85.0, 'Заканчиваем монтаж сценой,', .394, 1.2),               # END MONTAGE WITH SCENE
    (81.9, 85.0, 'которая сеет сомнение', .467, 1.2),                    # THAT RAISES DOUBT ABOUT
    (81.9, 85.0, 'в судьбе главного героя', .539, 1.2),                  # MAIN CHARACTER'S FATE
    (89.5, 94.9, 'Лёгкий БУДЖ', .344, 1.2),                              # LIGHT BOOJ
    (91.4, 94.9, 'Настоящий БУДЖ', .431, 1.7),                           # TRUE BOOJ
    (92.4, 94.9, 'Подъём кластера струнных', .533, 1.7),                 # STRING CLUSTER RISE
    (93.8, 94.9, 'Подъём кластера хора', .642, 2.0),                     # CHOIR CLUSTER RISE
    (94.9, 98.7, 'Эдик', .328, 1.2),                                     # ACTOR
    (95.4, 98.7, 'Артем', .414, 1.2),                                    # ACTOR
    (95.8, 98.7, 'Мамусин', .503, 1.2),                                  # ACTOR
    (96.3, 98.7, 'при участии Кристиана', .592, 1.2),                    # with B-LIST ACTOR
    (96.8, 98.7, 'и Лорда', .678, 1.2),                                  # and A-LIST ACTOR
    (99.0, 103.5, '♪ Первые 2 строчки песни ♪', .48, 1.15),
    (103.6, 107.2, 'Фрагмент 1', .48, 1.05),
    (107.4, 112.2, '♪ Ещё 2 строчки песни ♪', .48, 1.15),
    (112.4, 114.8, 'Фрагмент 2', .48, 1.05),
    (115.2, 128.5, '♪ 4 строчки песни подряд ♪', .48, 1.2),
    (128.7, 133.2, 'Нагнетание перед проигрышем', .48, 1.1),
    (133.5, 153.5, 'Длинный проигрыш · рассказ под приглушённую музыку', .82, .95),
    (153.5, 160.5, 'Эмоциональный финал музыки', .48, 1.25),
    (160.5, 165.0, 'Хроники', .3, 4.5),
    (160.5, 165.0, 'Плейбокса', .68, 4.5),
    (160.5, 165.0, 'с финальным БВААА', .87, .75),
    (165.2, 168.8, '#ПлейбоксВыпуск14', .686, .95),
]
SLOW_FADE = {26.4: 2.1, 28.5: 2.1}  # «кавер» медленно гаснет 33,7–35,8, как в оригинале

# Voice slots of the reference -> our recorded lines. Splits: utterance -> word indices where new parts begin.
SPLITS = {'TRAILER.OPEN': [8], 'TRAILER.ARK': [18, 22], 'TRAILER.REQUEST': [6]}
# (slot start, utterance id, reference line)
VOICES: list[tuple[float, str, str]] = [
    (12.6, 'TRAILER.OPEN.A', 'S1 Have you ever wondered about this particular thing?'),
    (19.5, 'TRAILER.OPEN.B', 'S2 Because it turns out that that thing is real.'),
    (38.9, 'TRAILER.SERVER', 'S3 That thing I referred to earlier… it will destroy us all!'),
    (49.9, 'TRAILER.REQUEST.A', 'S4 Someone has to stop this thing!'),
    (56.1, 'TRAILER.END', 'S5 And that someone is you.'),
    (61.1, 'TRAILER.FLEET', "S6 You didn't think it would be that easy, did you?"),
    (83.3, 'TRAILER.MAMUSIN', "S7 I don't think I'm the one…"),
    (87.8, 'TRAILER.ARK.B', 'S8 You are that person.'),
    (89.6, 'TRAILER.KRISTIAN', 'S9 Now take my hand!'),
    (103.6, 'TRAILER.RESPONSE', 'Фрагмент 1: Артем слишком буквально принял мою просьбу.'),
    (112.5, 'TRAILER.REQUEST.B', 'Фрагмент 2: без лишнего усложнения'),
    (134.0, 'TRAILER.ARK.A', 'Рассказ под приглушённый проигрыш: Ковчег «Сыгравший в ящик», Плейбокс'),
    (147.5, 'TRAILER.ARK.C', 'Рассказ (продолжение): Плейриум — цифровой наркотик в мини-играх'),
]

SFX_DIR = 'media/interactive/chronicles-trailer/sfx/'  # копии из media/audio/sfx/trailer_transitions: плеер упаковывает только media/interactive
SFX_ASSETS = {
    'piano': ('melodic_tension_piano_decay_sub_swell.mp3', 6.0),
    'bell': ('melodic_tension_cathedral_bell_drone.mp3', 6.0),
    'braam': ('trailer_braam_sub_drop.mp3', 4.48),
    'rumble': ('braam_seismic_tectonic_rumble.mp3', 6.0),
    'big-braam': ('braam_titan_warhorn_doom.mp3', 5.48),
    'horn': ('melodic_tension_french_horn_minor_swell.mp3', 5.48),
    'anvil': ('trailer_industrial_anvil_slam.mp3', 3.48),
    'pulse': ('braam_triple_pulse_staccato.mp3', 4.48),
    'riser': ('trailer_tension_riser_to_brutal_cut.mp3', 5.0),
    'drop': ('trailer_reese_bass_distortion_hit.mp3', 4.0),
    'light-booj': ('braam_analog_synth_pitch_drop.mp3', 5.0),
    'true-booj': ('braam_reactor_turbine_overdrive.mp3', 4.48),
    'strings': ('melodic_tension_dark_cello_bend_braam.mp3', 5.48),
    'choir': ('melodic_tension_mournful_vocal_drone.mp3', 6.0),
    'gate': ('trailer_pneumatic_gate_crush.mp3', 3.48),
}
# (start, asset, gain, label, length or None)
SFX: list[tuple[float, str, float, str, float | None]] = [
    (36.5, 'big-braam', .8, 'большой кадр с VFX и БВААА (поверх входа оригинала)', None),
    (58.5, 'anvil', .55, 'кадр 1', None), (58.83, 'anvil', .55, 'кадр 2', None),
    (59.16, 'anvil', .55, 'кадр 3', None), (59.49, 'anvil', .6, 'кадр 4', None),
    (89.5, 'light-booj', .45, 'лёгкий БУДЖ', None),
    (91.4, 'true-booj', 1.0, 'настоящий БУДЖ', None),
    (92.4, 'strings', .9, 'подъём струнных', None),
    (93.8, 'choir', .9, 'подъём хора', None),
    (94.9, 'gate', .7, 'актёр', None), (95.4, 'gate', .7, 'актёр', None), (95.8, 'gate', .7, 'актёр', None),
    (96.3, 'gate', .75, 'при участии', None), (96.8, 'gate', .85, 'и главная звезда', None),
    (103.5, 'drop', .65, 'удар перед фрагментом 1', None),
    (112.3, 'big-braam', .75, 'БВААА перед фрагментом 2', None),
    (128.7, 'riser', .8, 'нагнетание перед длинным проигрышем', None),
    (153.5, 'choir', .75, 'хоровой аккорд перед эмоциональным финалом', None),
    (160.5, 'braam', .85, 'финальный БВААА под название', None),
]

# Music from the three tracks, marked up in docs/guardians_edition/implementation/TRAILER_TRACKS_MARKUP_20261127.md.
# The original («хит») and the Suno cover are used strictly in track order; Death Star Riff pieces in any order.
MUSIC_DIR = 'media/interactive/chronicles-trailer/music/'
MUSIC_ASSETS = {
    'hit': ('servotorization_original_20261127.mp3', 237.2),
    'cover': ('servotorization_cover_suno_20261127.mp3', 302.17),
    'riff': ('death_star_riff_20261126.mp3', 204.8135),
}
# (scene start, asset, source in, source out, gain, fadeIn, fadeOut, label)
MUSIC: list[tuple[float, str, float, float, float, float, float, str]] = [
    (0.5, 'hit', 0.0, 1.55, 1.0, 0.0, 0.08, 'хит: «Динамиком газ»'),
    (4.5, 'hit', 1.55, 4.15, 1.0, 0.03, 0.12, 'хит: «в атмосфере толкать»'),
    (8.4, 'riff', 1.4, 5.0, .9, 0.0, 0.6, 'рифф: раскат из тишины — низкий БВААА'),
    (16.4, 'hit', 4.15, 7.05, 1.0, 0.03, 0.12, 'хит: «для меня всё равно»'),
    (23.4, 'hit', 7.05, 10.25, 1.0, 0.03, 0.4, 'хит: «что по-скотски мычать»'),
    (24.4, 'cover', 1.0, 13.1, 1.0, 0.0, 0.05, 'кавер: нарастание из тишины (заставка) и тихое вступление; обрыв на большом кадре'),
    (36.4, 'hit', 37.9, 40.3, 1.0, 0.0, 0.5, 'хит: вход метал-риффа после обрыва баса — большой кадр'),
    (38.6, 'riff', 5.0, 11.0, .6, 0.3, 0.3, 'рифф: тихий фон под мрачные вести'),
    (44.5, 'cover', 32.2, 51.7, .8, 0.3, 0.3, 'кавер: первый куплет «Аудиошум для белковых коллег…» — наращиваем слои'),
    (64.0, 'hit', 139.8, 143.5, 1.0, 0.2, 0.05, 'хит: истеричный крик «…загонят сюда-а-а» — нагнетание до обрыва'),
    (67.8, 'cover', 132.95, 147.05, .85, 0.0, 0.05, 'кавер: дроп после брейка — главный дроп и монтаж'),
    (82.0, 'riff', 13.4, 18.8, .5, 0.5, 1.0, 'рифф: тихий фон под сцену сомнения'),
    (89.2, 'riff', 120.4, 126.1, .9, 0.0, 0.1, 'рифф: брейк и вход на «настоящем будже»'),
    (94.9, 'cover', 210.4, 219.7, .85, 0.0, 0.4, 'кавер: после рваных стопов — пик на актёрах и героях'),
    (99.0, 'cover', 276.9, 281.5, .95, 0.05, 0.12, 'кавер: первые 2 строчки — «Динамиком газ / в атмосфере толкать»'),
    (107.4, 'cover', 281.5, 286.6, .95, 0.05, 0.15, 'кавер: ещё 2 строчки — «для меня всё равно / что по-скотски мычать»'),
    (115.2, 'cover', 286.6, 300.0, .95, 0.05, 0.4, 'кавер: 4 строчки подряд — «Как вдоль агранулы… замедлен ваш бег»'),
    (133.5, 'hit', 180.0, 201.0, .7, 0.5, 0.4, 'хит: длинный проигрыш (приглушён под рассказом о Ковчеге и Плейриуме)'),
    (153.5, 'hit', 215.0, 230.5, .95, 0.0, 1.5, 'хит: эмоциональный финал — шёпот «Заверните товар», удар под название и аутро'),
]


def load(path: Path) -> tuple[str, dict, str]:
    text = path.read_text(encoding='utf-8-sig')
    match = re.search(r'```chronicles-config\s*\n(.*?)```', text, re.S)
    if not match:
        raise SystemExit('chronicles-config block not found in ' + str(path))
    return text[:match.start()], json.loads(match.group(1)), text[match.end():]


def scene_ref(offset: float) -> dict:
    return {'type': 'scene', 'offset': round(offset, 4)}


def envelope(clip_start: float, clip_end: float, spans: list[tuple[float, float, float]]) -> list[dict]:
    """Gain dips in scene time (start, end, value): 160 ms down, 410 ms back, as in V05."""
    points = [{'time': 0, 'value': 1}]
    for a, b, value in sorted(spans):
        a, b = max(a - 0.16, clip_start), min(b + 0.48, clip_end)
        if b <= a:
            continue
        t0, t1 = a - clip_start, b - clip_start
        if len(points) > 1 and t0 <= points[-1]['time']:
            points.pop()  # spans touch: glide straight to the next dip
            t0 = max(t0, points[-1]['time'] + 0.01)
            points.append({'time': round(t0 + 0.16, 4), 'value': value})
        else:
            points += [{'time': round(max(t0, 0.001), 4), 'value': 1}, {'time': round(t0 + 0.16, 4), 'value': value}]
        points += [{'time': round(max(t1 - 0.41, t0 + 0.17), 4), 'value': value}, {'time': round(t1, 4), 'value': 1}]
    return points


def split_utterance(p: dict, head: str, uid: str, cuts: list[int]) -> tuple[str, list[dict]]:
    """Split one recorded line into authored parts over the same audio (word timings stay in source time)."""
    u = next(x for x in p['utterances'] if x['id'] == uid)
    bounds = [0, *cuts, len(u['words'])]
    parts = []
    for n in range(len(bounds) - 1):
        words = u['words'][bounds[n]:bounds[n + 1]]
        text = ' '.join(w['text'] for w in words)
        digest = hashlib.sha256(text.encode('utf-8')).hexdigest()
        part = copy.deepcopy(u)
        part.update({'id': f'{uid}.{"ABCDEFG"[n]}', 'words': words, 'textHash': digest, 'audioTextHash': digest})
        parts.append(part)
    index = p['utterances'].index(u)
    p['utterances'][index:index + 1] = parts
    for scene in p['scenes']:
        if uid in scene['utteranceIds']:
            i = scene['utteranceIds'].index(uid)
            scene['utteranceIds'][i:i + 1] = [x['id'] for x in parts]
    block = re.compile(r'\[ГОЛОС ЛОРДА ' + re.escape(uid) + r'\]\n.*?\[КОНЕЦ РЕПЛИКИ\]\n', re.S)
    replacement = '\n'.join(f'[ГОЛОС ЛОРДА {x["id"]}]\n' + ' '.join(w['text'] for w in x['words']) + '\n[КОНЕЦ РЕПЛИКИ]\n'
                            for x in parts)
    head, count = block.subn(replacement, head)
    if count != 1:
        raise SystemExit('speech block not found: ' + uid)
    return head, parts


def drop_utterance(p: dict, head: str, uid: str) -> str:
    p['utterances'] = [u for u in p['utterances'] if u['id'] != uid]
    for scene in p['scenes']:
        scene['utteranceIds'] = [x for x in scene['utteranceIds'] if x != uid]
    head, count = re.compile(r'\[ГОЛОС ЛОРДА ' + re.escape(uid) + r'\]\n.*?\[КОНЕЦ РЕПЛИКИ\]\n\n?', re.S).subn('', head)
    if count != 1:
        raise SystemExit('speech block not found: ' + uid)
    return head


def fitted_scale(text: str, scale: float) -> float:
    """Russian lines run longer than the English ones: keep every line inside ~94% of the frame width."""
    per_char = 0.68 * 0.033  # средняя ширина заглавной буквы в долях ширины кадра при scale 1 (шрифт 3,3vw)
    return round(min(scale, 0.94 / (len(text) * per_char)), 2)


def build() -> str:
    head, project, tail = load(SOURCE)
    p = copy.deepcopy(project)
    old = {c['id']: c for c in p['clips']}
    # source range of every voice part: from its first word to the next part's first word
    ranges: dict[str, tuple[float, float]] = {}
    for uid, cuts in SPLITS.items():
        base = old[uid + '.voice']
        head, parts = split_utterance(p, head, uid, cuts)
        for n, part in enumerate(parts):
            start = base.get('sourceIn', 0) if n == 0 else max(part['words'][0]['start'] - 0.05, 0)
            end = base.get('sourceOut') if n == len(parts) - 1 else parts[n + 1]['words'][0]['start'] - 0.05
            ranges[part['id']] = (round(start, 4), round(end, 4))
            old[part['id'] + '.voice'] = dict(copy.deepcopy(base), id=part['id'] + '.voice', utteranceId=part['id'])
    ranges['TRAILER.ARK.B'] = (ranges['TRAILER.ARK.B'][0], 13.85)  # хвост тишины после «нихуя» наезжал на «oops»
    used = {uid for _, uid, _ in VOICES}
    for u in list(p['utterances']):
        if u['id'] not in used:
            head = drop_utterance(p, head, u['id'])
    p['id'] = 'playbox-chronicles-14-trailer-animatic-' + VERSION.lower()
    p['title'] = f'Хроники Плейбокса · Трейлер · аниматик {VERSION}' + (' · только текст' if TEXT_ONLY else ' на наших треках')
    p['sourceScript'] = DOC
    scene = next(s for s in p['scenes'] if s['id'] == SCENE)
    scene.pop('opening', None)
    scene['duration'] = DURATION
    utterances = {u['id']: u for u in p['utterances']}

    for key, (name, duration) in SFX_ASSETS.items():
        path = SFX_DIR + name
        p['assets'].append({'id': 'audio:trailer-sfx-' + key, 'kind': 'audio', 'path': path, 'duration': duration,
                            'sha256': hashlib.sha256((ROOT / path).read_bytes()).hexdigest()})

    clips: list[dict] = [{'id': 'animatic.frame.black', 'sceneId': SCENE, 'trackId': 'V1', 'kind': 'frame',
                          'label': 'Чёрный фон аниматика', 'start': scene_ref(0), 'end': scene_ref(DURATION),
                          'assetId': 'image:trailer-impact-black', 'cleanExposure': 0}]
    for i, (start, end, text, y, size) in enumerate(LINES, 1):
        card = {'id': f'animatic.line.{i:02d}', 'sceneId': SCENE, 'trackId': 'V4', 'kind': 'screen',
                'screenStyle': 'trailer', 'label': f'{i:02d} · {text}', 'start': scene_ref(start), 'end': scene_ref(end),
                'text': text, 'fadeOut': SLOW_FADE.get(start, 0.12),
                'transform': {'x': 0.5, 'y': y, 'scale': fitted_scale(text, size), 'opacity': 1}}
        clips.append(card)

    spans: list[tuple[float, float]] = []
    for start, uid, ref in VOICES:
        base = old[uid + '.voice']
        src_in, src_out = ranges.get(uid, (base.get('sourceIn', 0), base.get('sourceOut', utterances[uid]['duration'])))
        clip = copy.deepcopy(base)
        clip.update({'id': uid + '.voice', 'label': ref, 'start': scene_ref(start),
                     'end': scene_ref(start + src_out - src_in), 'sourceIn': src_in, 'sourceOut': src_out})
        clips.append(clip)
        spans.append((start, start + src_out - src_in))

    if TEXT_ONLY:
        # Немой вариант: реплики и хук песни показываются текстом в своих слотах, весь звук убран.
        clips = [c for c in clips if c['kind'] not in ('voice', 'audio', 'sfx')]
        said = {uid: ' '.join(w['text'] for w in utterances[uid]['words']) for _, uid, _ in VOICES}
        texts: list[tuple[float, float, str]] = []
        for (start, uid, _), (_, end) in zip(VOICES, spans):
            if uid.startswith('TRAILER.RESPONSE.') and uid[-1] in 'BCD':
                continue
            line = said[uid].rstrip(',') + ('…' if said[uid].endswith(',') or uid == 'TRAILER.RESPONSE.A' else '')
            texts.append((start, max(end, start + 1.8), f'{SPEAKERS[uid.split(".")[1]]}: «{line}»'))
        # «…принял… мою… просьбу.» — дописывается по слову, как «I… am… the reaction»
        finish = [(115.8, 117.2, '…принял…'), (117.2, 118.2, '…принял… мою…'), (118.2, 119.4, '…принял… мою… просьбу.')]
        texts += [(a, b, f'Эдик: «{t}»') for a, b, t in finish]
        hook = [(s, s + (b - a), lbl.split('«', 1)[1].rstrip('»')) for s, k, a, b, *_, lbl in MUSIC if k == 'hit' and b <= 10.3]
        texts += [(s, max(e, s + 1.6), f'♪ {t} ♪') for s, e, t in hook]
        for n, (start, end, text) in enumerate(sorted(texts), 1):
            clips.append({'id': f'animatic.said.{n:02d}', 'sceneId': SCENE, 'trackId': 'V4', 'kind': 'screen',
                          'screenStyle': 'trailer-line', 'label': f'текстом вместо звука · {text}',
                          'start': scene_ref(start), 'end': scene_ref(end), 'text': text, 'fadeOut': 0.12,
                          'transform': {'x': 0.5, 'y': 0.82, 'scale': 1, 'opacity': 1}})
        for u in list(p['utterances']):
            head = drop_utterance(p, head, u['id'])

    for n, (start, key, gain, label, length) in enumerate([] if TEXT_ONLY else SFX, 1):
        duration = length or SFX_ASSETS[key][1]
        clips.append({'id': f'animatic.sfx.{n:02d}', 'sceneId': SCENE, 'trackId': 'A6', 'kind': 'sfx', 'label': label,
                      'assetId': 'audio:trailer-sfx-' + key, 'start': scene_ref(start), 'end': scene_ref(start + duration),
                      'sourceIn': 0, 'sourceOut': duration, 'gain': gain, 'loop': False})

    for key, (name, duration) in MUSIC_ASSETS.items():
        path = MUSIC_DIR + name
        p['assets'].append({'id': 'audio:trailer-music-' + key, 'kind': 'audio', 'path': path, 'duration': duration,
                            'sha256': hashlib.sha256((ROOT / path).read_bytes()).hexdigest()})
    last_source = {'hit': -1.0, 'cover': -1.0}
    for n, (start, key, src_in, src_out, gain, fade_in, fade_out, label) in enumerate([] if TEXT_ONLY else MUSIC, 1):
        if key in last_source:  # хит и кавер — только в порядке следования в треке
            if src_in < last_source[key]:
                raise SystemExit(f'{key}: кусок {src_in} идёт раньше уже использованного {last_source[key]}')
            last_source[key] = src_out
        end = start + src_out - src_in
        clips.append({'id': f'animatic.music.{n:02d}.{key}', 'sceneId': SCENE, 'trackId': 'A2', 'kind': 'audio',
                      'label': label, 'assetId': 'audio:trailer-music-' + key, 'start': scene_ref(start),
                      'end': scene_ref(end), 'sourceIn': src_in, 'sourceOut': src_out, 'gain': gain,
                      'fadeIn': fade_in, 'fadeOut': fade_out,
                      'envelope': envelope(start, end, [(a, b, .25) for a, b in spans if a < end and b > start])})

    p['clips'] = clips
    lines_doc = '\n'.join(f'- {s:06.2f}–{e:06.2f} · {t}' for s, e, t, *_ in LINES)
    voices_doc = '\n'.join(f'- {s:06.2f} · {u} · {r}' for s, u, r in VOICES)
    intro = (
        f'# Хроники Плейбокса · Трейлер · аниматик {VERSION}\n\n'
        'Построчная копия структуры Auralnauts «How To Make A Blockbuster Movie Trailer» по расшифровке '
        'REFERENCE_AURALNAUTS_TRAILER_TRANSCRIPT.md: те же моменты надписей, звуковых ударов и голосовых слотов. '
        + ('Немой вариант: звука нет, реплики и хук песни показаны текстом в своих слотах. ' if TEXT_ONLY else
           'Надписи — русская адаптация приёмов, голосовые слоты заполнены нашими записями; музыка — оригинал '
           '«Сервоторизации приматов» (вместо хита), её Suno-кавер и Death Star Riff по разметке TRAILER_TRACKS_MARKUP_20261127.md. ')
        + 'Утверждённый V05 хранится отдельно в trailer-project.md.\n\n'
        'Надписи:\n' + lines_doc + '\n\nГолос:\n' + voices_doc + '\n')
    head = re.sub(r'^# .*?(?=\n\[ГОЛОС)', intro.replace('\\', r'\\'), head, count=1, flags=re.S) if '[ГОЛОС' in head else intro + '\n'
    return head + '```chronicles-config\n' + json.dumps(p, ensure_ascii=False, indent=2) + '\n```' + tail


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--replace', action='store_true', help='перезаписать уже существующий аниматик')
    args = parser.parse_args()
    if TARGET.exists() and not args.replace:
        raise SystemExit(f'{TARGET.name} уже существует (возможно, с правками режиссёра). Для пересоздания: --replace')
    TARGET.write_text(build(), encoding='utf-8')
    print('written', TARGET.relative_to(ROOT))


if __name__ == '__main__':
    main()
