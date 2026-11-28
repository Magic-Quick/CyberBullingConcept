"""Register the prepared local trailer launcher without changing other actions."""
import hashlib
import json
from pathlib import Path
import sys

ROOT = Path(__file__).resolve().parents[2]
CONFIG = Path('F:/AI/AI_Control_Hub_Portable/config.json')
ACTION = {
    'id': 'cyberbullying-trailer', 'playboxPreview': True,
    'title': 'Cyberbullying: Трейлер · Четырнадцатый цикл',
    'category': 'proj-cyberbullying', 'icon': '🎞️',
    'description': 'Отдельный трейлер V03 · единый таймлайн · просмотр и режиссёр',
    'kind': 'Service', 'executable': 'cmd.exe',
    'arguments': ['/d', '/c', 'call', str(ROOT / 'tools/START_CHRONICLES_TRAILER.bat')],
    'workingDirectory': str(ROOT), 'port': 8878,
    'url': 'http://127.0.0.1:8878/repo/dist-trailer/index.html',
    'explanation': 'Линейный трейлер по сценарию V03 с интерфейсом полной хроники. '
                   'Одна сцена, без игровых остановок. Режиссёр — клавиша D; '
                   'Ctrl+S сохраняет только trailer-project.md.'
}


def main():
    sys.stdout.reconfigure(encoding='utf-8')
    raw = CONFIG.read_bytes()
    config = json.loads(raw.decode('utf-8-sig'))
    actions = config['actions']
    existing = next((i for i, a in enumerate(actions) if a['id'] == ACTION['id']), None)
    if existing is not None:
        if actions[existing] == ACTION:
            print('Trailer action already registered.')
            return
        raise SystemExit('Existing trailer action differs; retained for review.')
    index = next(i for i, a in enumerate(actions) if a['id'] == 'cyberbullying-open-movie') + 1
    actions.insert(index, ACTION)
    backup = ROOT / 'scratch/trailer-20261126/hub-config-before.json'
    if not backup.exists():
        backup.write_bytes(raw)
    if CONFIG.read_bytes() != raw:
        raise SystemExit('Hub configuration changed concurrently; no update written.')
    CONFIG.write_text(json.dumps(config, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    verified = json.loads(CONFIG.read_text(encoding='utf-8'))
    without = {**verified, 'actions': [a for a in verified['actions'] if a['id'] != ACTION['id']]}
    original = json.loads(raw.decode('utf-8-sig'))
    if without != original:
        raise SystemExit('Configuration verification failed.')
    print(json.dumps({'registered': ACTION['id'], 'url': ACTION['url'],
                      'configSHA256': hashlib.sha256(CONFIG.read_bytes()).hexdigest()}, ensure_ascii=False))


if __name__ == '__main__':
    main()
