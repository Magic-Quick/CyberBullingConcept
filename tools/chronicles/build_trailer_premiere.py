"""Export the trailer animatic as a Premiere-ready Final Cut Pro XML (xmeml v4) with text images and the three tracks.

Output: media/interactive/chronicles-trailer/premiere/
  Trailer_V10_Premiere.xml  — import in Premiere Pro: File → Import (or drag into the Project panel)
  titles/*.tif              — one transparent 1920×1080 image per caption line (TIFF keeps it out of the player build)

Video: every caption line of trailer-animatic-project.md is its own clip, at the same time and height as in
the player. Audio: three tracks — the original song («хит»), the Suno cover and Death Star Riff — cut as in V09
(MUSIC in build_trailer_animatic.py); the full source files stay in the project bin for further cutting.

Usage:  python tools/chronicles/build_trailer_premiere.py
"""
from __future__ import annotations

import json
import re
import sys
import textwrap
from pathlib import Path
from urllib.parse import quote
from xml.sax.saxutils import escape

import av
from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build_trailer_animatic as animatic  # noqa: E402

PROJECT = ROOT / 'repo/src/chronicles/trailer-animatic-project.md'
OUT = ROOT / 'media/interactive/chronicles-trailer/premiere'
W, H, FPS = 1920, 1080, 25
FONT = Path('C:/Windows/Fonts/arial.ttf')
FONT_ITALIC = Path('C:/Windows/Fonts/ariali.ttf')
TRACK_NAMES = {'hit': 'Хит — оригинал «Сервоторизации»', 'cover': 'Кавер Suno', 'riff': 'Death Star Riff'}

LIBRARY_START = 135.0  # старт библиотеки после основной двухминутки (130.7 с)
LIBRARY_GAP = 1.0

LIBRARY_TRACKS: list[tuple[str, str, list[tuple[str, str]]]] = [
    ('lib_cyber', 'Кибербуллинг — треки (последняя версия)', [
        ('Сервоторизация приматов (Мастер)', 'repo/src/assets/audio/servotorization.mp3'),
        ('Сервоторизация HD SubHarmonic', 'repo/src/assets/audio/servotorization_hd_subharmonic.mp3'),
        ('Чистый Плейриум', 'repo/src/assets/audio/clean_playrium.mp3'),
        ('Chronicles Ambient (Соборный хор)', 'repo/src/assets/audio/chronicles_ambient.mp3'),
        ('Rust and Bone (Гримдарк)', 'repo/src/assets/audio/rust_and_bone_1.mp3'),
        ('Titan Forge (Горн)', 'repo/src/assets/audio/titan_forge.mp3'),
        ('Desolate Cry (Одинокий вой)', 'repo/src/assets/audio/desolate_cry_ambient.mp3'),
        ('Absolute Blackout (Блэкаут)', 'repo/src/assets/audio/absolute_blackout_fx.mp3'),
        ('Женский вокализ интро', 'media/audio/ambient/Женский_вокализ_интро.wav'),
        ('Cinematic Dark Score', 'media/audio/tracks/cinematic_dark_score.wav'),
        ('Dark Ambient Citadel', 'media/audio/tracks/dark_ambient_citadel.wav'),
    ]),
    ('lib_peace', 'Добрая музыка (Peace)', [
        ('Peace 01 — Чистый покой (25с)', 'repo/src/assets/audio/peace_01_pin_drop_silence_pure_calm_25s.mp3'),
        ('Peace 02 — Тёплая мелодия (30с)', 'repo/src/assets/audio/peace_02_pin_drop_silence_warm_melody_30s.mp3'),
        ('Peace 03 — Мягкое разрешение (25с)', 'repo/src/assets/audio/peace_03_pin_drop_silence_gentle_resolution_25s.mp3'),
        ('Peace 04 — Небесный вокализ (30с)', 'repo/src/assets/audio/peace_04_chronicles_playbox_heavenly_vocalise_30s.mp3'),
        ('Peace 05 — Возвышенные пэды (30с)', 'repo/src/assets/audio/peace_05_chronicles_playbox_uplifting_pads_30s.mp3'),
        ('Peace 06 — Тёплая кульминация (25с)', 'repo/src/assets/audio/peace_06_chronicles_playbox_warm_culmination_25s.mp3'),
        ('Peace 08 — Печенька Благодати (60с)', 'repo/src/assets/audio/peace_08_pin_drop_silence_reward_grace_60s.mp3'),
    ]),
    ('lib_dread', 'Нагнетающая музыка (Dread)', [
        ('Dread 03 — Predator Terror Drop (25с)', 'repo/src/assets/audio/dread_03_predator_instant_terror_drop_25s.mp3'),
        ('Dread 04 — Predator Chittering (25с)', 'repo/src/assets/audio/dread_04_predator_chittering_nightmare_25s.mp3'),
        ('Dread 05 — Rust and Bone Grimdark (25с)', 'repo/src/assets/audio/dread_05_rust_and_bone_maximum_grimdark_25s.mp3'),
        ('Dread 08 — Predator Guttural Roar (25с)', 'media/audio/ambient/cinematic_cues/01_жесткие_нагнетания/Dread_08_Predator_Guttural_Roar_Instant_25s.mp3'),
        ('Dread 09 — Rust and Bone Punishment (52с)', 'media/audio/ambient/cinematic_cues/01_жесткие_нагнетания/Dread_09_Rust_and_Bone_Full_Punishment_52s.mp3'),
        ('Dread 10 — Predator Nightmare Drop (52с)', 'repo/src/assets/audio/dread_10_predator_nightmare_drop_52s.mp3'),
        ('Dread 11 — Morlock War March Climax (50с)', 'repo/src/assets/audio/dread_11_morlock_war_march_climax_50s.mp3'),
        ('Dread 12 — Predator Digital Drug (28с)', 'repo/src/assets/audio/dread_12_predator_digital_drug_28s.mp3'),
        ('Dread Morlock War March Intro (90с)', 'media/audio/ambient/cinematic_cues/01_жесткие_нагнетания/Dread_Morlock_War_March_90s_Intro_Build.mp3'),
        ('Dread Morlock War March Warforge (90с)', 'media/audio/ambient/cinematic_cues/01_жесткие_нагнетания/Dread_Morlock_War_March_90s_Warforge_Climax.mp3'),
    ]),
    ('lib_screams', 'Эффекты — шорохи и скримеры', [
        ('Шорохи — Шёпот роя и перестук лап', 'media/audio/sfx/chaos_monsters/chaos_monster_hive_whispers.mp3'),
        ('Шорохи — Дыхание мутанта', 'media/audio/sfx/chaos_monsters/chaos_monster_mutant_breathing.mp3'),
        ('Монстр — Утробный рык', 'media/audio/sfx/chaos_monsters/chaos_monster_visceral_gut_growl.mp3'),
        ('Скример — Варп-визг твари', 'media/audio/sfx/chaos_monsters/chaos_monster_warp_screech.mp3'),
        ('Глитч — Электро-контакт', 'repo/src/assets/audio/electric_contact_glitch.mp3'),
    ]),
    ('lib_sfx', 'Эффекты — браамы, стингеры и удары', [
        ('Резкий райзер к обрыву', 'repo/src/assets/audio/trailer_tension_riser_to_brutal_cut.mp3'),
        ('Диссонирующий варп-стингер', 'repo/src/assets/audio/trailer_dissonant_warp_stinger.mp3'),
        ('Саб-дроп браам', 'repo/src/assets/audio/trailer_braam_sub_drop.mp3'),
        ('Индустриальная наковальня', 'repo/src/assets/audio/trailer_industrial_anvil_slam.mp3'),
        ('Пневмошлюз (краш)', 'repo/src/assets/audio/trailer_pneumatic_gate_crush.mp3'),
        ('Перегруженный рис-бас хит', 'repo/src/assets/audio/trailer_reese_bass_distortion_hit.mp3'),
        ('Аналоговый синт (питч-дроп)', 'repo/src/assets/audio/braam_analog_synth_pitch_drop.mp3'),
        ('Инфернальный хор браам', 'repo/src/assets/audio/braam_choir_infernal_drone.mp3'),
        ('Турбина реактора (взвыв)', 'repo/src/assets/audio/braam_reactor_turbine_overdrive.mp3'),
        ('Сейсмический грохот', 'repo/src/assets/audio/braam_seismic_tectonic_rumble.mp3'),
        ('Титанический вархорн', 'repo/src/assets/audio/braam_titan_warhorn_doom.mp3'),
        ('Тройной пульс стаккато', 'repo/src/assets/audio/braam_triple_pulse_staccato.mp3'),
        ('Blade Runner синт-дроп', 'repo/src/assets/audio/melodic_tension_blade_runner_synth_drop.mp3'),
        ('Соборный колокол дрон', 'repo/src/assets/audio/melodic_tension_cathedral_bell_drone.mp3'),
        ('Темный бенд виолончели', 'repo/src/assets/audio/melodic_tension_dark_cello_bend_braam.mp3'),
        ('Трагический аккорд валторн', 'repo/src/assets/audio/melodic_tension_french_horn_minor_swell.mp3'),
        ('Заупокойный вокализ дрон', 'repo/src/assets/audio/melodic_tension_mournful_vocal_drone.mp3'),
        ('Одинокая нота рояля и саспенс', 'repo/src/assets/audio/melodic_tension_piano_decay_sub_swell.mp3'),
    ]),
]


def probe_audio(path: Path) -> tuple[float, int, int]:
    """Return (duration_sec, sample_rate, channels) via PyAV."""
    with av.open(str(path)) as container:
        stream = next(s for s in container.streams if s.type == 'audio')
        dur = float(container.duration / av.time_base) if container.duration else float(stream.duration * stream.time_base)
        return dur, stream.rate or 48000, stream.channels or 2


def srt_time(seconds: float) -> str:
    ms = int(round(seconds * 1000))
    h, ms = divmod(ms, 3_600_000)
    m, ms = divmod(ms, 60_000)
    s, ms = divmod(ms, 1000)
    return f'{h:02d}:{m:02d}:{s:02d},{ms:03d}'


def write_srt(lines: list[dict], target: Path) -> int:
    """Flatten overlapping caption lines into non-overlapping SRT blocks for Premiere Pro Subtitles."""
    pts = sorted({t for c in lines for t in (c['start']['offset'], c['end']['offset'])})
    blocks: list[str] = []
    idx = 0
    for t0, t1 in zip(pts, pts[1:]):
        if t1 - t0 < 0.04:
            continue
        active = [
            c['text'].strip()
            for c in sorted(lines, key=lambda x: (x['transform']['y'], x['start']['offset']))
            if c['start']['offset'] <= t0 + 1e-6 and c['end']['offset'] >= t1 - 1e-6 and c.get('text', '').strip()
        ]
        if not active:
            continue
        idx += 1
        blocks.append(f'{idx}\n{srt_time(t0)} --> {srt_time(t1)}\n' + '\n'.join(active))
    target.write_text('\n\n'.join(blocks) + '\n', encoding='utf-8')
    return idx


def frames(seconds: float) -> int:
    return int(round(seconds * FPS))


def pathurl(path: Path) -> str:
    posix = path.resolve().as_posix()  # H:/PLBX/...
    return 'file://localhost/' + quote(posix, safe='/')


def load_lines() -> list[dict]:
    text = PROJECT.read_text(encoding='utf-8-sig')
    project = json.loads(re.search(r'```chronicles-config\s*\n(.*?)```', text, re.S).group(1))
    lines = [c for c in project['clips'] if c['kind'] == 'screen' and c.get('screenStyle') in ('trailer', 'trailer-line')]
    return sorted(lines, key=lambda c: (c['start']['offset'], c['transform']['y']))


def render(line: dict, target: Path) -> None:
    """White text on transparent 1920×1080, sized and placed like the player (font = 3.3 % / 2.4 % of the width)."""
    spoken = line['screenStyle'] == 'trailer-line'
    scale = line['transform'].get('scale', 1)
    size = max(12, round(W * (0.024 if spoken else 0.033) * scale))
    font = ImageFont.truetype(str(FONT_ITALIC if spoken else FONT), size)
    text = line['text'] if spoken else line['text'].upper()
    rows = [text]
    if spoken and font.getlength(text) > W * 0.9:
        width = max(10, int(len(text) * W * 0.9 / font.getlength(text)))
        rows = textwrap.wrap(text, width)
    image = Image.new('RGBA', (W, H), (0, 0, 0, 0))
    draw = ImageDraw.Draw(image)
    step = size * 1.12
    top = line['transform']['y'] * H - step * len(rows) / 2
    for n, row in enumerate(rows):
        x = (W - font.getlength(row)) / 2
        y = top + n * step + (step - size) / 2 - size * 0.08
        draw.text((x, y), row, font=font, fill=(216, 216, 216, 255) if spoken else (244, 244, 244, 255))
    image.save(target, compression='tiff_lzw')


def rate() -> str:
    return f'<rate><timebase>{FPS}</timebase><ntsc>FALSE</ntsc></rate>'


def assign_tracks(items: list[tuple[int, int]]) -> list[int]:
    """Greedy: put every clip on the lowest track that is free at its start."""
    ends: list[int] = []
    result = []
    for start, end in items:
        for i, busy_until in enumerate(ends):
            if busy_until <= start:
                ends[i] = end
                result.append(i)
                break
        else:
            ends.append(end)
            result.append(len(ends) - 1)
    return result


def build() -> Path:
    (OUT / 'titles').mkdir(parents=True, exist_ok=True)
    for old in (OUT / 'titles').glob('*.tif'):
        old.unlink()  # только картинки, которые этот же скрипт и создаёт
    lines = load_lines()
    total = frames(animatic.DURATION)
    video_items = []
    for n, line in enumerate(lines, 1):
        name = f'{n:03d}_{"line" if line["screenStyle"] == "trailer-line" else "caption"}.tif'  # латиница: пути в XML без кириллицы
        target = OUT / 'titles' / name
        render(line, target)
        video_items.append((frames(line['start']['offset']), frames(line['end']['offset']), line, target))
    tracks = assign_tracks([(s, e) for s, e, *_ in video_items])

    files_done: set[str] = set()

    def still_file(fid: str, target: Path) -> str:
        if fid in files_done:
            return f'<file id="{fid}"/>'
        files_done.add(fid)
        return (f'<file id="{fid}"><name>{escape(target.name)}</name><pathurl>{pathurl(target)}</pathurl>{rate()}'
                f'<duration>{total}</duration><media><video><samplecharacteristics><width>{W}</width><height>{H}</height>'
                f'</samplecharacteristics></video></media></file>')

    video_tracks: list[list[str]] = [[] for _ in range(max(tracks) + 1)]
    for n, ((start, end, line, target), track) in enumerate(zip(video_items, tracks), 1):
        kind = 'Реплика' if line['screenStyle'] == 'trailer-line' else 'Надпись'
        video_tracks[track].append(
            f'<clipitem id="v{n:03d}"><name>{escape(f"{kind}: {line["text"]}")}</name><enabled>TRUE</enabled>'
            f'<duration>{total}</duration>{rate()}<start>{start}</start><end>{end}</end><in>0</in><out>{end - start}</out>'
            f'{still_file(f"img{n:03d}", target)}</clipitem>')

    audio_tracks: dict[str, list[str]] = {key: [] for key in animatic.MUSIC_ASSETS}
    for n, (start, key, src_in, src_out, gain, _fade_in, _fade_out, label) in enumerate(animatic.MUSIC, 1):
        file_name, duration = animatic.MUSIC_ASSETS[key]
        source = ROOT / animatic.MUSIC_DIR / file_name
        fid = f'audio-{key}'
        if fid in files_done:
            file_xml = f'<file id="{fid}"/>'
        else:
            files_done.add(fid)
            file_xml = (f'<file id="{fid}"><name>{escape(file_name)}</name><pathurl>{pathurl(source)}</pathurl>{rate()}'
                        f'<duration>{frames(duration)}</duration><media><audio><samplecharacteristics><depth>16</depth>'
                        f'<samplerate>48000</samplerate></samplecharacteristics><channelcount>2</channelcount></audio></media></file>')
        s, length = frames(start), frames(src_out - src_in)
        level = (f'<filter><effect><name>Audio Levels</name><effectid>audiolevels</effectid><effectcategory>audiolevels'
                 f'</effectcategory><effecttype>audiolevels</effecttype><mediatype>audio</mediatype><parameter>'
                 f'<parameterid>level</parameterid><name>Level</name><valuemin>0</valuemin><valuemax>3.98109</valuemax>'
                 f'<value>{gain:.3f}</value></parameter></effect></filter>') if gain != 1 else ''
        audio_tracks[key].append(
            f'<clipitem id="a{n:02d}"><name>{escape(label)}</name><enabled>TRUE</enabled><duration>{frames(duration)}</duration>'
            f'{rate()}<start>{s}</start><end>{s + length}</end><in>{frames(src_in)}</in><out>{frames(src_in) + length}</out>'
            f'{file_xml}<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack>{level}</clipitem>')

    track_labels = dict(TRACK_NAMES)
    clip_idx = len(animatic.MUSIC)
    max_frame = total
    for key, title, items in LIBRARY_TRACKS:
        track_labels[key] = title
        audio_tracks[key] = []
        cursor = LIBRARY_START
        for item_idx, (label, rel_path) in enumerate(items, 1):
            source = ROOT / rel_path
            if not source.exists():
                raise FileNotFoundError(f'Missing audio asset: {source}')
            duration, sr, ch = probe_audio(source)
            dur_f = max(1, frames(duration))
            s = frames(cursor)
            e = s + dur_f
            max_frame = max(max_frame, e)
            clip_idx += 1
            fid = f'audio-{key}-{item_idx:02d}'
            files_done.add(fid)
            file_xml = (f'<file id="{fid}"><name>{escape(source.name)}</name><pathurl>{pathurl(source)}</pathurl>{rate()}'
                        f'<duration>{dur_f}</duration><media><audio><samplecharacteristics><depth>16</depth>'
                        f'<samplerate>{sr}</samplerate></samplecharacteristics><channelcount>{ch}</channelcount></audio></media></file>')
            audio_tracks[key].append(
                f'<clipitem id="a{clip_idx:03d}"><name>{escape(label)}</name><enabled>TRUE</enabled><duration>{dur_f}</duration>'
                f'{rate()}<start>{s}</start><end>{e}</end><in>0</in><out>{dur_f}</out>'
                f'{file_xml}<sourcetrack><mediatype>audio</mediatype><trackindex>1</trackindex></sourcetrack></clipitem>')
            cursor += duration + LIBRARY_GAP

    video_xml = ''.join(f'<track>{"".join(items)}<enabled>TRUE</enabled><locked>FALSE</locked></track>' for items in video_tracks)
    audio_xml = ''.join(f'<track>{"".join(items)}<enabled>TRUE</enabled><locked>FALSE</locked><outputchannelindex>1</outputchannelindex></track>'
                        for items in audio_tracks.values())
    sequence = (
        f'<sequence id="trailer-v10"><name>Трейлер V10 — текст, треки и библиотека</name><duration>{max_frame}</duration>{rate()}'
        f'<timecode>{rate()}<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>'
        f'<media><video><format><samplecharacteristics>{rate()}<width>{W}</width><height>{H}</height>'
        f'<anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance>'
        f'<colordepth>24</colordepth></samplecharacteristics></format>{video_xml}</video>'
        f'<audio><numOutputChannels>2</numOutputChannels><format><samplecharacteristics><depth>16</depth>'
        f'<samplerate>48000</samplerate></samplecharacteristics></format>{audio_xml}</audio></media></sequence>')
    xml = ('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="4"><project>'
           '<name>Хроники Плейбокса — трейлер</name><children>' + sequence + '</children></project></xmeml>\n')
    target = OUT / 'Trailer_V10_Premiere.xml'
    target.write_text(xml, encoding='utf-8')
    srt_target = OUT / 'Trailer_V10_Subtitles.srt'
    srt_count = write_srt(lines, srt_target)
    names = ', '.join(f'A{i} {track_labels[k]} ({len(audio_tracks[k])})' for i, k in enumerate(audio_tracks, 1))
    print(f'written {target.relative_to(ROOT)} & {srt_target.name} ({srt_count} SRT blocks): {len(video_items)} text clips on {len(video_tracks)} video tracks; total {max_frame / FPS:.1f}s; {names}')
    return target


if __name__ == '__main__':
    build()
