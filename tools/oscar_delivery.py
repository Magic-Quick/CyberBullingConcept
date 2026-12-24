"""Extra delivery profiles for the Oscar film, after general site compression."""
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import hashlib
import re
import subprocess

from optimize_package import _ffmpeg


def optimize_oscar(output: Path, cache: Path) -> dict:
    film = output / 'repo/dist-new-year/index.html'
    ffmpeg = _ffmpeg()
    if not film.exists() or not ffmpeg:
        return {}
    text = film.read_text(encoding='utf8')
    folder = output / 'assets'
    splash = output / 'interactive_game/shared/theme-newyear/intro-sleigh-loop.mp4'
    sources = [p for p in folder.iterdir() if p.name in text and p.suffix in ('.mp4', '.mp3')]
    if splash.exists():
        sources.append(splash)

    def convert(source):
        size = source.stat().st_size
        if source.suffix == '.mp4':
            if size < 1_800_000:
                return 0
            args = ['-c:v', 'libx264', '-threads', '3', '-preset', 'medium', '-crf', '24',
                    '-maxrate', '1450k', '-bufsize', '2000k', '-pix_fmt', 'yuv420p',
                    '-c:a', 'copy', '-movflags', '+faststart', '-f', 'mp4']
        else:
            voice = re.fullmatch(r'[0-9a-f]{24}-[\w-]{8}\.mp3', source.name)
            if not voice and size < 500_000:
                return 0
            args = ['-map', '0:a:0', '-map_metadata', '-1', '-c:a', 'libmp3lame',
                    '-b:a', '80k' if voice else '128k', '-f', 'mp3']
        key = hashlib.sha256(str(args).encode() + source.read_bytes()).hexdigest()
        result = cache / (key + source.suffix)
        skip = result.with_suffix('.skip')
        if skip.exists():
            return 0
        if not result.exists():
            if source.suffix == '.mp3':
                probe = subprocess.run([ffmpeg, '-hide_banner', '-i', str(source)], capture_output=True)
                info = re.search(rb'Audio: mp3.*?, (mono|stereo).*?, (\d+) kb/s', probe.stderr)
                if not info or info[1] != (b'mono' if voice else b'stereo') or int(info[2]) < (112 if voice else 151):
                    skip.touch()
                    return 0
            part = result.with_suffix('.part')
            subprocess.run([ffmpeg, '-v', 'error', '-xerror', '-y', '-i', str(source), *args, str(part)], check=True)
            if part.stat().st_size >= size * .85:
                part.unlink()
                skip.touch()
                return 0
            part.replace(result)
        source.write_bytes(result.read_bytes())
        return size - result.stat().st_size

    with ThreadPoolExecutor(4) as pool:
        savings = list(pool.map(convert, sources))
    return {'oscarFiles': sum(bool(n) for n in savings), 'oscarSavedBytes': sum(savings)}
