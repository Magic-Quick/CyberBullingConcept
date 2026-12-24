"""Record the Lord's lines of the New Year Oscar that have no recording of their present text.

Reads the texts from oscar-project.md, writes one mp3 per text plus oscar-voice.json;
build_oscar.mjs picks the recordings up by the hash of the text.
The screen keeps the authored text: SAY only changes what the voice is asked to read,
word by word, so every word on the screen still has its own time.

  python tools/chronicles/record_oscar_voice.py             # what is missing, no network
  python tools/chronicles/record_oscar_voice.py --approved  # record it (ElevenLabs credits)
"""
import argparse
import base64
from concurrent.futures import ThreadPoolExecutor, as_completed
import hashlib
import json
from pathlib import Path
import re
import sys
import threading
import time

import requests

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tools/chronicles'))
from generate_voice import RECIPE, duration, save_json  # noqa: E402
from sync_voice import MODEL_ID, VOICE_ID, parse_document  # noqa: E402

PROJECT = ROOT / 'repo/src/chronicles/oscar-project.md'
FOLDER = ROOT / 'media/interactive/new_year_2027/voice'
CACHE = FOLDER.parent / 'oscar-voice.json'

# (phrase on the screen, the same number of words for the voice; "_" inside a word is a space)
SAY = [
    ('60 секунд', 'шестьдесят секунд'),
    ('B — Slack в', 'Би — Слак в'), ('C — Slack.', 'Си — Слак.'), ('со Slack,', 'со Слака,'),
    ('лежит в Slack,', 'лежит в Слаке,'), ('в Slack,', 'в Слак,'), ('в Notion', 'в Ноушене'),
    ('с Playboy:', 'с Плейбоем:'), ('с Playboy', 'с Плейбоем'), ('Playbox.com.', 'Плейбокс_точка_ком.'), ('Playbox.com,', 'Плейбокс_точка_ком,'),
    ('HR,', 'Эйч-Ар,'), ('«финал_финал_точно».', '«финал_финал_точно».'), ('«финал_v7».', '«финал_вэ_семь».'),
    ('работаю......».', 'работаю».'), ('«-куклодинг».', '«куклодинг».'),
    ('23:59.', 'двадцать_три_пятьдесят_девять.'), ('18:01.', 'восемнадцать_ноль_одну.'),
    ('30 декабря', 'тридцатого декабря'), ('с F5,', 'с Эф_пять,'),
    ('2026 года', 'две_тысячи_двадцать_шестого года'),
    ('iPhone 17?»', 'айфоном семнадцать?»'), ('«Хз, на 17 про', '«Хэ_зэ, на семнадцатом про'),
    ('просил)) у', 'просил, у'), ('12 про', 'двенадцатый про'),
    ('А/Б-тестирование', 'А-Бэ-тестирование'), ('ПТСР', 'пэ-тэ-эс-эр'),
    ('команды Core!', 'команды Кор!'), ('дейлик?', 'дэйлик?'), ('дейлики', 'дэйлики'),
    ('спецэффекты — Иван', 'спецэффекты. — Иван'),  # with a bare dash the voice babbles here
    ('вышли «Ёлки последние»', 'вышли Ёлки последние'),  # the quotes made the voice babble too
    ('A —', 'Эй —'), ('B —', 'Би —'), ('C —', 'Си —'), ('D —', 'Ди —'),
    ('Shibo', 'Шибо'), ('Shibik', 'Шибик'), ('Doge', 'Доге'), ('Boxie', 'Бокси'), ('Booxie', 'Букси'),
    ('Toxie', 'Токси'), ('Poxie', 'Покси'), ('Prima Team', 'Прима Тим'), ('Space Team', 'Спейс Тим'),
    ('Dream Team', 'Дрим Тим'), ('Obfuscators', 'Обфускейторс'), ('Python', 'Пайтон'), ('ОПГ', 'о-пэ-гэ'),
    ('«Oops».', '«Упс».'), ('Ghbdtn,', 'Джи_эйч_би_ди_ти_эн,'), ('Playbox', 'Плейбокс'),
]


def digest(value):
    return hashlib.sha256(value.encode('utf-8') if isinstance(value, str) else value).hexdigest()


def spoken_words(text):
    """What the voice reads for every word on the screen."""
    said = ' '.join(text.split())
    for shown, voice in SAY:
        said = re.sub(r'(?<![\w])' + re.escape(shown), lambda _: voice, said)
    said = said.split(' ')
    if len(said) != len(text.split()):
        raise ValueError('Число слов изменилось: ' + text)
    said = [word.replace('_', ' ') for word in said]
    if re.search(r'[A-Za-z0-9]', ' '.join(said)):
        raise ValueError('Нет произношения: ' + ' '.join(said))
    return said


def word_times(shown, said, alignment):
    chars = alignment['characters']
    starts, ends = alignment['character_start_times_seconds'], alignment['character_end_times_seconds']
    if ''.join(chars) != ' '.join(said):
        return []
    words, at = [], 0
    for text, voice in zip(shown, said):
        words.append({'text': text, 'start': round(starts[at], 4), 'end': round(ends[at + len(voice) - 1], 4)})
        at += len(voice) + 1
    return words


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--approved', action='store_true', help='send the texts to ElevenLabs')
    parser.add_argument('--only', help='comma-separated line IDs: record them again even if they are ready')
    parser.add_argument('--limit', type=int)
    parser.add_argument('--workers', type=int, default=4)
    args = parser.parse_args()

    _, project, texts = parse_document(PROJECT.read_text(encoding='utf-8-sig'))
    cache = json.loads(CACHE.read_text(encoding='utf-8')) if CACHE.is_file() else {'clips': {}}
    again = set((args.only or '').split(',')) - {''}
    if again - set(texts):
        raise SystemExit('Нет таких реплик: ' + ', '.join(again - set(texts)))
    scene_of = {uid: s['utteranceIds'] for s in project['scenes'] for uid in s['utteranceIds']}
    recorded_before = {u['id'] for u in project['utterances']
                       if u.get('audioAssetId') and u.get('audioTextHash') == digest(texts[u['id']])}
    work, seen = [], set()
    for u in project['utterances']:
        uid, text = u['id'], texts[u['id']]
        key = digest(text)
        known = cache['clips'].get(key)
        ready = uid in recorded_before or known and (ROOT / known['file']).is_file()
        if key in seen or (uid not in again if again else ready):
            continue
        seen.add(key)
        item = {'id': uid, 'text': text, 'key': key, 'said': spoken_words(text)}
        # Neighbours of a story scene give a short line its intonation. Answers of a poll are alternatives, not neighbours.
        if uid.startswith('OSCAR.'):
            line, i = scene_of[uid], scene_of[uid].index(uid)
            if i: item['previous_text'] = ' '.join(spoken_words(texts[line[i - 1]]))
            if i + 1 < len(line): item['next_text'] = ' '.join(spoken_words(texts[line[i + 1]]))
        work.append(item)
    work = work[:args.limit]
    print(f"Записать: {len(work)} реплик, {sum(len(' '.join(w['said'])) for w in work)} знаков", flush=True)
    if not args.approved or not work:
        return

    sys.path.insert(0, str(ROOT / 'tools/audio_pipeline'))
    from generate_voiceover import get_api_key
    key = get_api_key()
    if not key:
        raise SystemExit('Ключ ElevenLabs не найден, запросов не было')
    stop = threading.Event()

    def record(item):
        body = {'text': ' '.join(item['said']), 'model_id': MODEL_ID, 'voice_settings': RECIPE,
                **{k: item[k] for k in ('previous_text', 'next_text') if k in item}}
        for attempt in range(5):
            if stop.is_set():
                return None
            response = requests.post(f'https://api.elevenlabs.io/v1/text-to-speech/{VOICE_ID}/with-timestamps',
                                     headers={'xi-api-key': key}, json=body, timeout=90)
            if response.status_code != 429:
                break
            time.sleep(2 * (attempt + 1))
        if not response.ok:
            stop.set()
            detail = response.json().get('detail', {}) if 'json' in response.headers.get('content-type', '') else {}
            raise RuntimeError(f"{response.status_code} {detail.get('status') if isinstance(detail, dict) else ''}")
        data = response.json()
        audio = base64.b64decode(data['audio_base64'], validate=True)
        path = FOLDER / (item['key'][:24] + '.mp3')
        path.write_bytes(audio)
        return {'text': item['text'], 'text_sha256': item['key'], 'file': path.relative_to(ROOT).as_posix(),
                'duration': duration(path), 'words': word_times(item['text'].split(), item['said'], data['alignment']),
                'audio_sha256': digest(audio), 'voice_id': VOICE_ID, 'model_id': MODEL_ID, 'tts_text': body['text']}

    FOLDER.mkdir(parents=True, exist_ok=True)
    errors = []
    with ThreadPoolExecutor(max_workers=args.workers) as pool:
        jobs = {pool.submit(record, item): item for item in work}
        for done, job in enumerate(as_completed(jobs), 1):
            item = jobs[job]
            try:
                meta = job.result()
            except Exception as error:  # the finished ones are already saved
                errors.append(f"{item['id']}: {error}")
                continue
            if not meta:
                continue
            cache['clips'][item['key']] = {'id': item['id'], **meta}
            save_json(CACHE, cache)
            print(f"{done}/{len(work)} {item['id']} {meta['duration']:.2f} с{'' if meta['words'] else ' НЕТ ВРЕМЕНИ СЛОВ'}", flush=True)
    if errors:
        raise SystemExit('Остановлено, готовое сохранено.\n' + '\n'.join(errors[:5]))


if __name__ == '__main__':
    main()
