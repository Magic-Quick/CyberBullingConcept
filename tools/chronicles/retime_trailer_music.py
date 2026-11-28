"""Apply the approved 120s trailer music edit through versioned project storage.

Local media only. Keeps every spoken recording and the full Chronicles intact.
The source snapshot and previous music edit remain in scratch for review/restore.
"""
from pathlib import Path
import copy
import hashlib
import json
import re
import shutil
import sys
import urllib.request

import av
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'scratch/trailer-music-20261126'
MEDIA = ROOT / 'media/interactive/chronicles-trailer/music'
API = 'http://127.0.0.1:8878/api/chronicles/project'
RATE = 44100


def decode(path):
    resampler = av.AudioResampler(format='fltp', layout='stereo', rate=RATE)
    arrays = []
    with av.open(str(path)) as source:
        for frame in source.decode(audio=0):
            arrays.extend(f.to_ndarray() for f in resampler.resample(frame))
        arrays.extend(f.to_ndarray() for f in resampler.resample(None))
    return np.concatenate(arrays, axis=1)


def encode(path, pcm):
    with av.open(str(path), 'w') as target:
        stream = target.add_stream('libmp3lame', rate=RATE)
        stream.layout = 'stereo'
        stream.bit_rate = 256000
        for offset in range(0, pcm.shape[1], 1152):
            frame = av.AudioFrame.from_ndarray(np.ascontiguousarray(pcm[:, offset:offset + 1152], dtype=np.float32), format='fltp', layout='stereo')
            frame.sample_rate = RATE
            frame.pts = offset
            for packet in stream.encode(frame):
                target.mux(packet)
        for packet in stream.encode():
            target.mux(packet)


def ref(time):
    return {'type': 'scene', 'offset': round(time, 4)}


def envelope(start, end, speech, depth):
    # A timeline envelope also previews/seeks exactly. Disable instantaneous
    # runtime ducking for these two clips with voiceDuck: 1.
    points = [{'time': 0, 'value': 1}]
    for left, right in sorted(speech):
        if right <= start or left >= end:
            continue
        points.extend([
            {'time': max(0, left - .16 - start), 'value': 1},
            {'time': max(0, left - start), 'value': depth},
            {'time': min(end, right + .07) - start, 'value': depth},
            {'time': min(end, right + .48) - start, 'value': 1},
        ])
    # Sorted unique times, last value wins at a boundary.
    unique = {round(p['time'], 4): p['value'] for p in points}
    return [{'time': t, 'value': v} for t, v in sorted(unique.items())]


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    OUT.mkdir(exist_ok=True)
    MEDIA.mkdir(parents=True, exist_ok=True)
    snapshot = json.load(urllib.request.urlopen(API))
    markdown = snapshot['markdown']
    match = re.search(r'```chronicles-config\s*\n([\s\S]*?)\n```', markdown)
    project = json.loads(match[1])
    if any(c['id'] == 'trailer.music.death-star-riff' for c in project['clips']):
        raise SystemExit('This edit is already present. Refusing to replace later manual changes.')
    (OUT / 'trailer-project-before.md').write_text(markdown, encoding='utf-8')
    original = copy.deepcopy(project)
    protected = ['game.html', 'repo/dist/index.html', 'repo/src/chronicles/default-project.md']
    hashes = {p: hashlib.sha256((ROOT / p).read_bytes()).hexdigest() for p in protected}
    (OUT / 'full-film-before.json').write_text(json.dumps(hashes, indent=2), encoding='utf-8')

    riff_path = MEDIA / 'death_star_riff_20261126.mp3'
    shutil.copyfile(ROOT / 'Трейлер/Death Star Riff.mp3', riff_path)
    song_source = decode(ROOT / 'media/audio/tracks/Сервоторизация_приматов_HD_WSOLA_TimeDomain.mp3')
    # Preserve all four existing lyrical selects, joining their first two
    # contiguous passages. A 30ms overlap removes clicks without speech stops.
    selections = [(46.05, 55.26), (143.70, 152.58), (32.42, 37.35), (37.45, 44.52)]
    overlap = round(.03 * RATE)
    song = np.empty((2, 0), dtype=np.float32)
    edits = []
    for source_in, source_out in selections:
        part = song_source[:, round(source_in * RATE):round(source_out * RATE)].copy()
        at = song.shape[1] / RATE - (.03 if song.shape[1] else 0)
        edits.append({'timelineStart': round(90 + at, 4), 'sourceIn': source_in, 'sourceOut': source_out})
        if song.shape[1]:
            ramp = np.linspace(0, 1, overlap, dtype=np.float32)
            song[:, -overlap:] = song[:, -overlap:] * (1 - ramp) + part[:, :overlap] * ramp
            part = part[:, overlap:]
        song = np.concatenate([song, part], axis=1)
    assert song.shape[1] == RATE * 30, song.shape
    # The existing song master is approximately 7 dB below the new score.
    # Match the finale in PCM, retaining headroom for the spoken mix.
    song *= 2.25
    final_path = MEDIA / 'servotorization_trailer_continuous_30s_matched_20261126.mp3'
    encode(final_path, song)

    # Speech stays at its natural speed and keeps its original word alignment.
    starts = {'TRAILER.OPEN': 0, 'TRAILER.ARK': 8,
              'TRAILER.REQUEST': 35.9789, 'TRAILER.SERVER': 42.7478,
              'TRAILER.FLEET': 53.6496, 'TRAILER.MAMUSIN': 61.6451,
              'TRAILER.KRISTIAN': 74.7644, 'TRAILER.RESPONSE': 108.18,
              'TRAILER.END': 119.1}
    clips = []
    for clip in original['clips']:
        uid = clip.get('utteranceId')
        if uid not in starts:
            continue
        duration = clip['end']['offset'] - clip['start']['offset']
        clip = copy.deepcopy(clip)
        clip['start'], clip['end'] = ref(starts[uid]), ref(starts[uid] + duration)
        clips.append(clip)

    def add_frame(name, start, end, asset, scale=1, clean=0):
        clip = {'id': 'trailer.frame.' + name, 'sceneId': 'TRAILER', 'trackId': 'V1', 'kind': 'frame',
                'start': ref(start), 'end': ref(end), 'assetId': 'image:' + asset, 'cleanExposure': clean}
        if scale != 1:
            clip['transform'] = {'scale': scale, 'x': .5, 'y': .5}
        clips.append(clip)

    ark = 'kovcheg_ark_ship_exterior_cistam'
    lord = 'ai_lord_face_closeup_canonical_1080p'
    playrium = 'retro_film_playrium_trap_conveyor_v1'
    mold = 'retro_film_server_mold_human_teeth_4'
    fleet = 'retro_film_clientarch_fleet_revisions_volley_v1'
    concert = 'ai_lord_concert_extreme_low_angle'
    edik = 'retro_warhammer_eduard_levin_gpt_v3'
    frames = [
        ('space', 0, 3.622, 'trailer-existing-starfield', 1, 0),
        ('lord-intro', 3.622, 9.54, lord, 1, 0),
        ('ark', 9.54, 14.861, ark, 1, 3),
        ('ark-office', 14.861, 22.547, ark, 1.14, 0),
        ('playrium', 22.547, 28.8624, playrium, 1, 3),
        ('playrium-detail', 28.8624, 34.7289, playrium, 1.12, 0),
        ('request', 34.7289, 42.7478, edik, 1, 0),
        ('lord-server', 42.7478, 45.1628, lord, 1, 0),
        ('mold', 45.1628, 50.1667, mold, 1, 3),
        ('mold-detail', 50.1667, 55.1706, mold, 1.10, 0),
        ('fleet', 55.1706, 60.3951, fleet, 1, 3),
        ('mamusin', 60.3951, 65.1784, 'retro_film_maksim_mamusin_android_coding_gemini_pro_v8', 1, 0),
        ('fleet-return', 65.1784, 68.5105, fleet, 1.08, 0),
        ('mold-return', 68.5105, 73.5144, mold, 1.06, 0),
        ('kristian', 73.5144, 76.8464, 'retro_film_kristian_repository_guardian_v2', 1, 0),
        ('mold-reprise', 76.8464, 80.1785, mold, 1.12, 0),
        ('ark-reprise', 80.1785, 83.5106, ark, 1.08, 0),
        ('playrium-reprise', 83.5106, 86.8427, playrium, 1.06, 0),
        ('fleet-reprise', 86.8427, 90, fleet, 1, 0),
        ('concert-1', 90, 92.41, concert, 1, 0),
        ('concert-wide', 92.41, 94.65, 'ai_lord_concert_arena_wide', 1, 0),
        ('concert-2', 94.65, 96.93, concert, 1.04, 0),
        ('song-ark', 96.93, 99.18, ark, 1, 0),
        ('concert-3', 99.18, 103.48, concert, 1, 0),
        ('concert-close', 103.48, 105.86, concert, 1.09, 0),
        ('result', 105.86, 108.18, 'retro_film_space_cyber_cow_lasers_gemini_v1', 1, 2.32),
        ('response', 108.18, 112.93, edik, 1, 0),
        ('title-background', 112.93, 118.95, 'trailer-existing-starfield', 1, 0),
        ('lord-end', 118.95, 120, lord, 1, 0),
    ]
    for values in frames:
        add_frame(*values)

    identities = {'request': (34.7289, 42.7478), 'mamusin': (60.3951, 65.1784),
                  'kristian': (73.5144, 76.8464), 'response': (108.18, 112.93)}
    for old in original['clips']:
        if old['id'].startswith('trailer.identity.'):
            clip = copy.deepcopy(old)
            start, end = identities[clip['id'].split('.')[-1]]
            clip['start'], clip['end'] = ref(start), ref(end)
            clips.append(clip)
        if old['id'] == 'trailer.title':
            clip = copy.deepcopy(old)
            clip['start'], clip['end'] = ref(112.93), ref(118.95)
            clips.append(clip)
        if old['id'].startswith('trailer.lyrics.'):
            clip = copy.deepcopy(old)
            number = int(clip['id'].split('.')[2])
            # The fourth passage lives under Edik's dialogue. Keep the speech
            # captions readable instead of flashing a 150ms lyric fragment.
            if number == 4:
                continue
            previous = {1: 52, 2: 61.6257, 3: 69.9078, 4: 84.8315}[number]
            current = {1: 90, 2: 94.65, 3: 99.18, 4: 108.03}[number]
            clip['start'] = ref(current + old['start']['offset'] - previous)
            clip['end'] = ref(current + old['end']['offset'] - previous)
            clips.append(clip)

    speech = [(c['start']['offset'], c['end']['offset']) for c in clips if c['kind'] == 'voice']
    music_assets = []
    for id, path, duration in [('death-star-riff', riff_path, 204.8135), ('continuous-finale', final_path, 30)]:
        aid = 'audio:trailer-' + id
        music_assets.append({'id': aid, 'kind': 'audio', 'path': path.relative_to(ROOT).as_posix(),
                             'duration': duration, 'sha256': hashlib.sha256(path.read_bytes()).hexdigest()})
    for id, aid, start, end, gain, fade_in, fade_out, depth in [
        ('death-star-riff', music_assets[0]['id'], 0, 90.15, .95, .15, .15, .14),
        ('continuous-finale', music_assets[1]['id'], 90, 120, 1, .12, .45, .18),
    ]:
        clips.append({'id': 'trailer.music.' + id, 'sceneId': 'TRAILER', 'trackId': 'A2', 'kind': 'audio',
                      'label': 'Death Star Riff' if start == 0 else 'Сервоторизация приматов · непрерывный финал',
                      'assetId': aid, 'start': ref(start), 'end': ref(end), 'sourceIn': 0, 'sourceOut': end - start,
                      'gain': gain, 'voiceDuck': 1, 'fadeIn': fade_in, 'fadeOut': fade_out,
                      'envelope': envelope(start, end, speech, depth)})
    project['clips'] = clips
    used = {c.get('assetId') for c in clips} | {c.get('avatarAssetId') for c in clips}
    project['assets'] = [a for a in original['assets'] if a['id'] in used] + music_assets
    project['scenes'][0]['duration'] = 120
    project['tracks'] = [dict(t, label='Музыка трейлера') if t['id'] == 'A2' else t for t in project['tracks']]
    updated = markdown[:match.start(1)] + json.dumps(project, ensure_ascii=False, indent=2) + markdown[match.end(1):]
    updated = updated.replace('Трейлер V03', 'Трейлер V04 · музыкальный монтаж', 1)
    updated = updated.replace('Музыка и визуал переиспользованы.', 'Длительность 2:00. Death Star Riff до 1:30, затем 30 секунд существующей финальной песни. Музыка непрерывна и плавно приглушается под речь.')
    (OUT / 'trailer-project-candidate.md').write_text(updated, encoding='utf-8')
    (OUT / 'finale-source-edl.json').write_text(json.dumps(edits, ensure_ascii=False, indent=2), encoding='utf-8')
    body = json.dumps({'markdown': updated, 'expectedVersion': snapshot['version']}).encode('utf-8')
    request = urllib.request.Request(API, data=body, method='POST', headers={'Content-Type': 'application/json', 'Origin': 'http://127.0.0.1:8878'})
    saved = json.load(urllib.request.urlopen(request))
    actual = json.load(urllib.request.urlopen(API))
    assert actual['markdown'] == updated and actual['version'] == saved['version']
    assert all(hashlib.sha256((ROOT / p).read_bytes()).hexdigest() == v for p, v in hashes.items())
    (OUT / 'save-verification.json').write_text(json.dumps(saved, indent=2), encoding='utf-8')
    print(json.dumps({'saved': saved, 'duration': 120, 'clips': len(clips), 'frames': len(frames), 'speech': len(speech), 'finaleEdits': edits, 'fullFilmUnchanged': True}, ensure_ascii=False))


if __name__ == '__main__':
    main()
