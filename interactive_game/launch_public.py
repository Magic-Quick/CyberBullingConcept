"""
Запуск лайв-игры ИИ-Лорда с публичной HTTPS-ссылкой (Cloudflare Quick Tunnel)
для 30-50 участников + 1 ведущего.
"""
import os
import re
import sys
import time
import subprocess
import webbrowser

def main():
    if sys.stdout.encoding and sys.stdout.encoding.lower() != 'utf-8':
        try:
            sys.stdout.reconfigure(encoding='utf-8')
        except Exception:
            pass

    game_dir = os.path.dirname(os.path.abspath(__file__))
    root_dir = os.path.abspath(os.path.join(game_dir, ".."))
    cf_bin = os.path.join(root_dir, "tools", "internal", "cloudflared.exe")
    port = 8890

    if not os.path.exists(cf_bin):
        print(f"[ОШИБКА] Не найден cloudflared.exe: {cf_bin}", flush=True)
        sys.exit(1)

    print("=" * 70, flush=True)
    print("  СЫГРАВШИЙ В ЯЩИК • ЛАЙВ-ИГРА (ПУБЛИЧНЫЙ ЗАПУСК ДЛЯ 30-50 ИГРОКОВ)", flush=True)
    print("=" * 70, flush=True)

    env = os.environ.copy()
    env["PORT"] = str(port)
    node_proc = subprocess.Popen(
        ["node", os.path.join(game_dir, "server.mjs")],
        cwd=root_dir,
        env=env,
    )
    time.sleep(1.2)

    cf_proc = subprocess.Popen(
        [cf_bin, "tunnel", "--url", f"http://127.0.0.1:{port}"],
        stderr=subprocess.PIPE,
        text=True,
        bufsize=1,
        encoding="utf-8",
        errors="replace",
    )

    tunnel_url = None
    t0 = time.time()
    while time.time() - t0 < 30:
        line = cf_proc.stderr.readline()
        if not line:
            break
        m = re.search(r"https://[a-zA-Z0-9-]+\.trycloudflare\.com", line)
        if m:
            tunnel_url = m.group(0)
            break

    if not tunnel_url:
        print("[ОШИБКА] Не удалось получить ссылку Cloudflare Tunnel.", flush=True)
        node_proc.terminate()
        cf_proc.terminate()
        sys.exit(1)

    host_url = f"{tunnel_url}/interactive_game/host.html"
    play_url = f"{tunnel_url}/interactive_game/play.html"

    print("", flush=True)
    print("  [ГОТОВО] ССЫЛКИ ДЛЯ ЭФИРА:", flush=True)
    print(f"  🌐 Сайт:       {tunnel_url}/index.html", flush=True)
    print(f"  🎬 Ведущий:    {host_url}", flush=True)
    print(f"  🎮 Участникам: {play_url}  (скопировано в буфер!)", flush=True)
    print("", flush=True)
    print("  Не закрывайте это окно до окончания игры (Ctrl+C для выхода).", flush=True)
    print("=" * 70, flush=True)

    try:
        subprocess.run(
            ["powershell", "-NoProfile", "-Command", f'Set-Clipboard -Value "{play_url}"'],
            capture_output=True,
        )
    except Exception:
        pass

    if "--no-browser" not in sys.argv:
        webbrowser.open(host_url)

    try:
        node_proc.wait()
    except KeyboardInterrupt:
        pass
    finally:
        cf_proc.terminate()
        node_proc.terminate()

if __name__ == "__main__":
    main()
