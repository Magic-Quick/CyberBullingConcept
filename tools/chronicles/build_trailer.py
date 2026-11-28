"""Assemble the V03 trailer, reusing the current film's media and voice selects.

Only --record sends the four new trailer lines to the established voice provider.
All other operations are local and preserve the full Chronicles project.
"""
from __future__ import annotations

import argparse
import copy
import hashlib
import importlib.util
import json
from pathlib import Path
import re
import sys

ROOT = Path(__file__).resolve().parents[2]
FOLDER = ROOT / 'media/interactive/chronicles-trailer'
PROJECT = ROOT / 'repo/src/chronicles/trailer-project.md'
SCRIPT = ROOT / 'docs/archive_versions/chronicles_trailer/TRAILER_SCRIPT_V03.md'


def module(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    result = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(result)
    return result


def source_project():
    text = (ROOT / 'repo/src/chronicles/default-project.md').read_text(encoding='utf-8-sig')
    project = json.loads(re.search(r'```chronicles-config\s*\n([\s\S]*?)\n```', text)[1])
    speech = dict(re.findall(r'^\[ГОЛОС ЛОРДА ([^\]]+)\]\s*\n([\s\S]*?)^\[КОНЕЦ РЕПЛИКИ\]', text, re.M))
    for utterance in project['utterances']:
        utterance['text'] = speech[utterance['id']].strip()
    return project


def trailer_lines():
    # Read the authored script rather than maintain a second editable copy.
    text = SCRIPT.read_text(encoding='utf-8-sig')
    sections = re.split(r'^### ', text, flags=re.M)[1:]
    result = {}
    for index, uid in [(0, 'TRAILER.OPEN'), (1, 'TRAILER.ARK'),
                       (3, 'TRAILER.SERVER'), (4, 'TRAILER.FLEET')]:
        section = sections[index].split('## Монтажные опоры')[0]
        paragraphs = [p.strip() for p in section.split('\n\n')]
        marker = next(i for i, p in enumerate(paragraphs) if p.startswith('[ЛОРД;'))
        result[uid] = paragraphs[marker + 1]
    return result


def digest(text):
    return hashlib.sha256(text.encode('utf-8')).hexdigest()


def record(lines):
    import base64
    import requests
    provider = module('trailer_provider', ROOT / 'tools/audio_pipeline/generate_voiceover.py')
    timings = module('trailer_timings', ROOT / 'tools/chronicles/generate_voice.py')
    key = provider.get_api_key()
    if not key:
        raise SystemExit('Established ElevenLabs key is unavailable; nothing was sent.')
    for uid, text in lines.items():
        output = FOLDER / 'voice' / (digest(text)[:24] + '.mp3')
        sidecar = output.with_suffix('.json')
        output.parent.mkdir(parents=True, exist_ok=True)
        if sidecar.exists() and output.exists():
            cached = json.loads(sidecar.read_text(encoding='utf-8'))
            if cached['text_sha256'] == digest(text) and cached['audio_sha256'] == hashlib.sha256(output.read_bytes()).hexdigest():
                print(uid + ': reused', flush=True)
                continue
        if output.exists():
            raise SystemExit('Unindexed existing audio retained: ' + str(output))
        response = requests.post(
            f'https://api.elevenlabs.io/v1/text-to-speech/{provider.DEFAULT_VOICE_ID}/with-timestamps',
            headers={'xi-api-key': key, 'Content-Type': 'application/json'},
            json={'text': text, 'model_id': provider.DEFAULT_MODEL_ID, 'voice_settings': timings.RECIPE}, timeout=60)
        if not response.ok:
            raise SystemExit(f'Voice request rejected ({response.status_code}); completed recordings retained.')
        data = response.json()
        body = base64.b64decode(data['audio_base64'], validate=True)
        output.write_bytes(body)
        metadata = {'text': text, 'text_sha256': digest(text), 'file': output.relative_to(ROOT).as_posix(),
                    'duration': timings.duration(output), 'words': timings.aligned_words(text, data.get('alignment')),
                    'audio_sha256': hashlib.sha256(body).hexdigest(), 'voice_id': provider.DEFAULT_VOICE_ID,
                    'model_id': provider.DEFAULT_MODEL_ID, 'settings': timings.RECIPE}
        sidecar.write_text(json.dumps(metadata, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
        if not metadata['words']:
            raise SystemExit('Recording retained; local word alignment required: ' + uid)
        print(f'{uid}: {metadata["duration"]:.3f}s, {len(metadata["words"])} words', flush=True)


def assemble(lines):
    original = source_project()
    project = {'schemaVersion': 1, 'id': 'playbox-chronicles-14-trailer-v03',
               'title': 'Хроники Плейбокса · Трейлер четырнадцатого цикла',
               'sourceScript': SCRIPT.relative_to(ROOT).as_posix(),
               'tracks': copy.deepcopy(original['tracks']), 'assets': [], 'utterances': [],
               'scenes': [{'id': 'TRAILER', 'title': 'Трейлер · Четырнадцатый цикл', 'kind': 'intro',
                           'utteranceIds': [], 'duration': 100}],
               'clips': [], 'stops': [], 'sequence': [{'kind': 'scene', 'sceneId': 'TRAILER'}],
               'extras': [], 'navigation': []}
    assets = {a['id']: a for a in original['assets']}
    utterances = {u['id']: u for u in original['utterances']}
    selects = []

    def asset(aid):
        if aid not in {a['id'] for a in project['assets']}:
            project['assets'].append(copy.deepcopy(assets[aid]))
        return aid

    def ref(time):
        return {'type': 'scene', 'offset': round(time, 4)}

    def clip(cid, kind, track, start, end, **values):
        c = {'id': cid, 'sceneId': 'TRAILER', 'trackId': track, 'kind': kind,
             'start': ref(start), 'end': ref(end), **values}
        project['clips'].append(c)
        return c

    def voice(uid, start, metadata, text=None, source_in=0, source_out=None):
        text = text or metadata['text']
        length = source_out - source_in if source_out is not None else metadata['duration']
        aid = metadata.get('audioAssetId')
        if aid:
            asset(aid)
        else:
            aid = 'audio:' + metadata['file']
            project['assets'].append({'id': aid, 'kind': 'audio', 'path': metadata['file'],
                                      'duration': metadata['duration'], 'sha256': metadata['audio_sha256']})
        words = [dict(w) for w in metadata['words'] if w['start'] >= source_in - .005 and w['start'] < source_in + length - .005]
        if len(words) != len(text.split()):
            raise ValueError('Select word count: ' + uid)
        for w, token in zip(words, text.split()):
            w['text'] = token
        # Keep source times for sourceIn; the shared renderer subtracts the trim.
        u = {'id': uid, 'text': text, 'speakerId': 'lord', 'duration': metadata['duration'],
             'audioAssetId': aid, 'textHash': digest(text), 'audioTextHash': digest(text), 'words': words}
        project['utterances'].append(u)
        project['scenes'][0]['utteranceIds'].append(uid)
        clip(uid + '.voice', 'voice', 'A1', start, start + length, assetId=aid, utteranceId=uid,
             sourceIn=source_in, sourceOut=source_in + length, gain=1, fadeOut=.015)
        clip(uid + '.subtitle', 'subtitle', 'T1', start, start + length, utteranceId=uid)
        selects.append({'id': uid, 'start': start, 'end': start + length, 'sourceIn': source_in, 'text': text})
        return start + length

    def new_voice(uid, start):
        metadata = json.loads((FOLDER / 'voice' / (digest(lines[uid])[:24] + '.json')).read_text(encoding='utf-8'))
        return voice(uid, start, metadata)

    def word_time(uid, needle):
        u = next(u for u in project['utterances'] if u['id'] == uid)
        v = next(c for c in project['clips'] if c.get('utteranceId') == uid and c['kind'] == 'voice')
        return v['start']['offset'] + next(w['start'] for w in u['words'] if needle.casefold() in w['text'].casefold()) - v.get('sourceIn', 0)

    end_open = new_voice('TRAILER.OPEN', 0)
    ark_start = max(8, end_open + .35)
    end_ark = new_voice('TRAILER.ARK', ark_start)
    ed_frame = max(26, end_ark + .45)
    end_ed = voice('TRAILER.REQUEST', ed_frame + 1.25, utterances['ROOM-IV.P014'],
                   'выбираем простые решения, которые хорошо выглядят, без лишнего усложнения', 5.271, 11.2849)
    server_start = max(36, end_ed + .5)
    end_server = new_voice('TRAILER.SERVER', server_start)
    fleet_start = max(46, end_server + 1)
    end_fleet = new_voice('TRAILER.FLEET', fleet_start)
    song1 = max(52, end_fleet + .3)

    def song(cid, start, source_start, source_end):
        clip(cid, 'voice', 'A1', start, start + source_end - source_start,
             label='Песня · ' + cid.rsplit('.', 1)[-1], assetId=asset('audio:servotorization'),
             sourceIn=source_start, sourceOut=source_end, gain=1, fadeIn=.012, fadeOut=.02)
        return start + source_end - source_start

    # Offline word ASR corrected the approximate caption cuts: preserve complete
    # lines and exclude the beginning of the following verse at each hard stop.
    end_song1 = song('trailer.song.1', song1, 46.05, 50.70)
    max_frame = end_song1 + .25
    end_max = voice('TRAILER.MAMUSIN', max_frame + 1.25, utterances['ROOM-IV.P004'],
                    'Бля, там какое-то мясо щас происходит.')
    song2 = end_max + .55
    end_song2 = song('trailer.song.2', song2, 50.70, 55.26)
    mold_return = end_song2 + .2
    kr_frame = mold_return + .6
    end_kr = voice('TRAILER.KRISTIAN', kr_frame + 1.25, utterances['ROOM-III.КРИСТИАН'], 'oops.', 5.108, 6.1301)
    song3 = end_kr + .65
    end_song3 = song('trailer.song.3', song3, 143.70, 152.58)
    ed_return = end_song3 + 2
    end_response = voice('TRAILER.RESPONSE', ed_return + .15, utterances['ROOM-IV.P019'],
                         'Артем слишком буквально принял мою просьбу.')
    song4 = end_response + .55
    end_song4 = song('trailer.song.4', song4, 32.42, 37.35)
    title_start = end_song4
    title_end = title_start + 6
    final_start = title_end + .15
    final_end = voice('TRAILER.END', final_start, utterances['EPILOGUE.P008'], 'За работу.', 0, .68)
    duration = final_end + .12
    project['scenes'][0]['duration'] = round(duration, 4)

    def frame(cid, key, start, end, clean=0, **kwargs):
        return clip('trailer.frame.' + cid, 'frame', 'V1', start, end,
                    assetId=asset('image:' + key), cleanExposure=clean, **kwargs)

    lord = 'ai_lord_face_closeup_canonical_1080p'
    ark = 'kovcheg_ark_ship_exterior_cistam'
    mold = 'retro_film_server_mold_human_teeth_4'
    concert = 'ai_lord_concert_extreme_low_angle'
    # Freeze from the film's existing starfield, with no ship or future objects.
    heard = word_time('TRAILER.OPEN', 'Услышат')
    star_id = 'image:trailer-existing-starfield'
    project['assets'].append({'id': star_id, 'kind': 'image',
        'path': 'media/visual/generated/Gui/trailer/starfield_from_existing_intro_20261126.webp'})
    clip('trailer.frame.space', 'frame', 'V1', 0, heard, assetId=star_id)
    # The compound "Продакшен-Ковчег" is one aligned token; local ASR locates
    # the second half, so the ship is not revealed at "Продакшен".
    ark_reveal = ark_start + 1.54
    frame('lord-intro', lord, heard, ark_reveal)
    # Choose the "На борту" occurrence, not a substring of an earlier word.
    ark_u = next(u for u in project['utterances'] if u['id'] == 'TRAILER.ARK')
    playrium_reveal = ark_start + next(w['start'] for w in ark_u['words'] if w['text'] == 'На')
    office_reveal = word_time('TRAILER.ARK', 'Офисный')
    frame('ark', ark, ark_reveal, office_reveal, 3)
    frame('ark-office', ark, office_reveal, playrium_reveal,
          transform={'scale': 1.14, 'x': .5, 'y': .5})
    frame('playrium', 'retro_film_playrium_trap_conveyor_v1', playrium_reveal, ed_frame, 3)
    frame('request', 'retro_warhammer_eduard_levin_gpt_v3', ed_frame, server_start)
    mold_reveal = word_time('TRAILER.SERVER', 'размножаться')
    frame('lord-server', lord, server_start, mold_reveal)
    fleet_reveal = word_time('TRAILER.FLEET', 'открыли')
    frame('mold', mold, mold_reveal, fleet_reveal, 3)
    frame('fleet', 'retro_film_clientarch_fleet_revisions_volley_v1', fleet_reveal, song1, 3)
    frame('concert-1', concert, song1, end_song1)
    frame('fleet-return', 'retro_film_clientarch_fleet_revisions_volley_v1', end_song1, max_frame)
    frame('mamusin', 'retro_film_maksim_mamusin_android_coding_gemini_pro_v8', max_frame, song2)
    frame('concert-2', 'ai_lord_concert_arena_wide', song2, song2 + 2.28)
    frame('song-ark', ark, song2 + 2.28, mold_return)
    frame('mold-return', mold, mold_return, kr_frame)
    frame('kristian', 'retro_film_kristian_repository_guardian_v2', kr_frame, song3)
    cow_reveal = song3 + 150.38 - 143.70
    frame('concert-3', concert, song3, cow_reveal)
    frame('result', 'retro_film_space_cyber_cow_lasers_gemini_v1', cow_reveal, ed_return, 3)
    frame('response', 'retro_warhammer_eduard_levin_gpt_v3', ed_return, song4)
    frame('concert-4', concert, song4, song4 + 3)
    frame('ark-return', ark, song4 + 3, title_start)
    frame('lord-end', lord, title_end, duration)

    for cid, name, title, key, start, end, color in [
        ('request', 'Эдуард Левин', 'Зодчий Игрового Замысла', 'retro_warhammer_eduard_levin_gpt_v3', ed_frame, server_start, '#ff3366'),
        ('mamusin', 'Максим Мамусин', 'Палач Старого Стека', 'retro_film_maksim_mamusin_android_coding_gemini_pro_v8', max_frame, song2, '#48cae4'),
        ('kristian', 'Кристиан', 'Хранитель Чистой Ветки', 'retro_film_kristian_repository_guardian_v2', kr_frame, song3, '#06d6a0'),
        ('response', 'Эдуард Левин', 'Зодчий Игрового Замысла', 'retro_warhammer_eduard_levin_gpt_v3', ed_return, song4, '#ff3366')]:
        clip('trailer.identity.' + cid, 'nameplate', 'V3', start, end, text=name, title=title, color=color,
             avatarAssetId=asset('image:' + key), layout='character', typewriter=True,
             transform={'x': .04, 'y': .05, 'width': .7, 'opacity': 1})

    # Title card uses the film's existing screen layer and typography.
    clip('trailer.title', 'screen', 'V4', title_start, title_end,
         screenStyle='title',
         text='ХРОНИКИ ПЛЕЙБОКСА\nЧЕТЫРНАДЦАТЫЙ ЦИКЛ\n\nИнтерактивный выпуск · Смотреть выпуск',
         transform={'x': .5, 'y': .46, 'width': .92, 'opacity': 1})

    # Split lyrics into at most two authored lines; they disappear at each stop.
    for cid, base, source_in, parts in [
        ('1', song1, 46.05, [(46.05, 48.46, 'Вы дрожите от страха:\n«А чё он нас терпит?'),
                              (48.46, 50.70, 'Почему не убьёт нас,\nВ труху не завертит?')]),
        ('2', song2, 50.70, [(50.70, 52.98, 'Откачал бы весь воздух\nИз душных отсеков,'),
                              (52.98, 55.26, 'И скриптом заменил бы\nКривых человеков?»')]),
        ('3', song3, 143.70, [(143.70, 145.54, 'Только травмированный\nБелковый примат,'),
                                (145.54, 148.0, 'Не спавший несколько\nДней кряду в ад,'),
                                (148.0, 150.38, 'Вдруг родит на коленке\nБезумный накал:'),
                                (150.38, 152.58, 'Корову с лазером,\nЧто выжжет квартал!')]),
        ('4', song4, 32.42, [(32.42, 35.0, 'Раз вы бабуины —\nЛовите формат:'),
                               (35.0, 37.35, 'Пусть перепонки\nОт боли трещат!')])]:
        for i, (start, end, text) in enumerate(parts):
            clip(f'trailer.lyrics.{cid}.{i}', 'subtitle', 'T1', base + start - source_in,
                 base + end - source_in, text=text)

    # Reuse existing dark cues; leave all spoken song interruptions truly silent.
    tension = next(a for a in original['assets'] if a.get('key') == 'dread_05_rust_and_bone_maximum_grimdark_25s')
    stop_open = word_time('TRAILER.OPEN', 'это')
    clip('trailer.music.open', 'audio', 'A3', 0, stop_open,
         assetId=asset(tension['id']), gain=.65, voiceDuck=.45, fadeIn=.2, fadeOut=.04)
    clip('trailer.music.ark', 'audio', 'A2', ark_start, ed_frame,
         assetId=asset(tension['id']), gain=.28, voiceDuck=.45, loop=True, fadeIn=.5, fadeOut=.4)
    clip('trailer.music.incident', 'audio', 'A3', server_start, song1,
         assetId=asset(tension['id']), sourceIn=6, gain=.36, voiceDuck=.45, fadeIn=.3, fadeOut=.1)
    clip('trailer.music.title', 'audio', 'A2', title_start, title_end,
         assetId=asset('audio:servotorization'), sourceIn=37.45, sourceOut=43.45,
         gain=.8, fadeIn=.06, fadeOut=.35, voiceDuck=1)

    # Preserve authored speech outside the config, as in the full Chronicles.
    header = ('# Хроники Плейбокса · Трейлер V03\n\n'
              'Отдельный линейный монтаж по TRAILER_SCRIPT_V03.md. Один непрерывный таймлайн; '
              'исходный выпуск и его постановка хранятся отдельно. Музыка и визуал переиспользованы.\n\n')
    header += '\n\n'.join(f'[ГОЛОС ЛОРДА {u["id"]}]\n{u["text"]}\n[КОНЕЦ РЕПЛИКИ]' for u in project['utterances'])
    config = copy.deepcopy(project)
    for u in config['utterances']:
        u.pop('text')
    PROJECT.write_text(header + '\n\n```chronicles-config\n' + json.dumps(config, ensure_ascii=False, indent=2) + '\n```\n', encoding='utf-8')
    FOLDER.mkdir(parents=True, exist_ok=True)
    (FOLDER / 'edit-decision-list.json').write_text(json.dumps({'duration': duration, 'scriptSHA256': hashlib.sha256(SCRIPT.read_bytes()).hexdigest(),
        'selects': selects, 'songStarts': [song1, song2, song3, song4], 'titleStart': title_start}, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    print(json.dumps({'project': str(PROJECT), 'duration': round(duration, 3), 'clips': len(project['clips'])}, ensure_ascii=False))


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--record', action='store_true')
    parser.add_argument('--plan', action='store_true')
    parser.add_argument('--replace', action='store_true', help='Explicitly rebuild the montage from V03, replacing manual trailer edits')
    args = parser.parse_args()
    lines = trailer_lines()
    if args.plan:
        print(json.dumps({'newVoiceCharacters': sum(map(len, lines.values())), 'lines': lines}, ensure_ascii=False, indent=2))
        return
    if PROJECT.exists() and not args.replace:
        raise SystemExit('Trailer project exists. Build it with npm run build:trailer; --replace explicitly replaces its montage.')
    if args.record:
        record(lines)
    assemble(lines)


if __name__ == '__main__':
    main()
