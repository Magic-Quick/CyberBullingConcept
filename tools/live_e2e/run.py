"""Сквозная проверка конкурса рисунков: настоящие страницы ведущего и пультов,
остальные игроки — программные, связь — локальная копия cloud/worker.mjs.
Боевую комнату не трогает, звук выключен.

    python tools/live_e2e/run.py               # 4, 34 (через фильм) и 100 игроков, около 2 минут
    python tools/live_e2e/run.py small         # только 4 игрока, полминуты

Нужны Node 22+, pip-пакеты playwright и websockets, playwright install chromium.
Снимки и журналы: .tmp/live_e2e/
"""
import os
from pathlib import Path
import socket
import subprocess
import sys
import time

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
OUT = ROOT / '.tmp' / 'live_e2e'
GAMES = {'small': (0, 'lobby'), 'film': (30, 'film'), 'huge': (96, 'lobby')}   # программных игроков, откуда старт


def free_port():
    with socket.socket() as s:
        s.bind(('127.0.0.1', 0))
        return str(s.getsockname()[1])


def main():
    names = sys.argv[1:] or list(GAMES)
    OUT.mkdir(parents=True, exist_ok=True)
    env = {**os.environ, 'PYTHONIOENCODING': 'utf-8'}
    servers, games = [], []
    try:
        web = free_port()
        servers.append(subprocess.Popen(['node', str(HERE / 'web.mjs'), web]))
        relays = {}
        for name in names:
            relays[name] = free_port()
            servers.append(subprocess.Popen(['node', str(HERE / 'relay.mjs'), relays[name], str(ROOT / 'interactive_game/cloud/worker.mjs')], stdout=subprocess.DEVNULL))
        time.sleep(1.5)
        for name in names:
            bots, mode = GAMES[name]
            log = open(OUT / f'{name}.log', 'w', encoding='utf-8')
            games.append((name, subprocess.Popen([sys.executable, str(HERE / 'game.py'), name, relays[name], str(bots), mode, web, str(OUT)], stdout=log, stderr=log, env=env)))
        failed = []
        for name, game in games:
            try:
                code = game.wait(timeout=240)
            except subprocess.TimeoutExpired:
                code = 'время вышло'
            if code:
                failed.append(name)
            print(f'=== {name}', (OUT / f'{name}.log').read_text(encoding='utf-8'), sep='\n')
        print('НЕ ПРОШЛИ: ' + ', '.join(failed) if failed else 'ВСЕ ИГРЫ ПРОШЛИ')
        return 1 if failed else 0
    finally:
        for process in [g for _, g in games] + servers:
            process.kill()


if __name__ == '__main__':
    sys.stdout.reconfigure(encoding='utf-8')
    sys.exit(main())
