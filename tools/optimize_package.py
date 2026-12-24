"""Shrink the packaged site's shared media. Works on _site copies only; source media is never touched.

PNG and large JPG frames become WebP, stereo music above 160 kbit/s becomes 128 kbit/s MP3.
Voices, video and grayscale depth maps are left alone. Results are cached by content.
If an encoder is missing or a file fails, the original file ships unchanged.
"""
from __future__ import annotations
from concurrent.futures import ThreadPoolExecutor
import hashlib
import os
from pathlib import Path
import re
import shutil
import subprocess

VERSION = 'v1'
# Vite names carry a content hash, so a bare name is unique across the site and safe to rename.
HASHED = re.compile(r'[\w.-]+-[\w-]{8}\.(?:png|jpg|mp3)')
TEXT = {'.html', '.js', '.mjs', '.css', '.json', '.svg'}


def _ffmpeg() -> str | None:
    found = shutil.which('ffmpeg')
    if found:
        return found
    try:
        import imageio_ffmpeg
        return imageio_ffmpeg.get_ffmpeg_exe()
    except Exception:
        return None


def _picture(source: Path, target: Path) -> bool:
    from PIL import Image
    with Image.open(source) as image:
        if image.mode in ('L', 'I', 'I;16', '1') or image.info.get('icc_profile') and image.mode == 'CMYK':
            return False
        alpha = image.mode in ('RGBA', 'LA', 'PA') or 'transparency' in image.info
        image.convert('RGBA' if alpha else 'RGB').save(target, 'WEBP', quality=88, method=4, icc_profile=image.info.get('icc_profile', b''))
    return True


def _same_frame(first: Path, second: Path) -> bool:
    from PIL import Image
    try:
        with Image.open(first) as a, Image.open(second) as b:
            small = [image.convert('RGB').resize((32, 18)) for image in (a, b)]
            difference = sum(abs(x - y) for x, y in zip(small[0].tobytes(), small[1].tobytes())) / (32 * 18 * 3)
            return a.size == b.size and difference < 4
    except Exception:
        return False


def _music(source: Path, target: Path, ffmpeg: str) -> bool:
    probe = subprocess.run([ffmpeg, '-hide_banner', '-i', str(source)], capture_output=True).stderr.decode('utf-8', 'ignore')
    audio = re.search(r'Audio: mp3.*?, stereo.*?, (\d+) kb/s', probe)
    if not audio or int(audio[1]) <= 160:
        return False
    subprocess.run([ffmpeg, '-v', 'error', '-y', '-i', str(source), '-map', '0:a:0', '-map_metadata', '-1',
                    '-c:a', 'libmp3lame', '-b:a', '128k', '-f', 'mp3', str(target)], check=True)
    return True


def optimize(output: Path, cache: Path) -> dict:
    """Optimise output/assets in place and rewrite links; returns totals."""
    cache.mkdir(parents=True, exist_ok=True)
    ffmpeg = _ffmpeg()
    folder = output / 'assets'
    shipped = set(folder.iterdir())

    def work(source: Path):
        size = source.stat().st_size
        kind = source.suffix.lower()
        if not HASHED.fullmatch(source.name):
            return None
        if not (kind == '.png' and size > 40_000 or kind == '.jpg' and size > 200_000 or kind == '.mp3' and size > 500_000 and ffmpeg):
            return None
        twin = source.with_suffix('.webp')
        if kind != '.mp3' and twin in shipped:
            # An earlier release already converted this exact picture (same content hash in the name).
            if not _same_frame(source, twin):
                return None
            source.unlink()
            return source.name, twin.name, size
        suffix = '.mp3' if kind == '.mp3' else '.webp'
        key = cache / (hashlib.sha256(VERSION.encode() + source.read_bytes()).hexdigest() + suffix)
        skip = key.with_suffix('.skip')
        try:
            if not key.exists() and not skip.exists():
                part = key.with_name(f'{key.name}.{os.getpid()}.part')
                made = _music(source, part, ffmpeg) if kind == '.mp3' else _picture(source, part)
                if made and part.stat().st_size < size * .85:
                    part.replace(key)
                else:
                    part.unlink(missing_ok=True)
                    skip.touch()
            if skip.exists():
                return None
            target = source.with_suffix(suffix)
            shutil.copyfile(key, target)
            if target != source:
                source.unlink()
            return source.name, target.name, size - target.stat().st_size
        except Exception as error:  # A release must not fail because one file resisted compression.
            print(f'Kept original {source.name}: {error}')
            return None

    with ThreadPoolExecutor(max(2, min(8, os.cpu_count() or 2))) as pool:
        done = [row for row in pool.map(work, sorted(shipped)) if row]
    renamed = {old: new for old, new, _ in done if old != new}
    if renamed:
        names = re.compile(r'[\w.-]+\.(?:png|jpg)(?![\w-])')
        for page in output.rglob('*'):
            if page.is_file() and page.suffix.lower() in TEXT:
                data = page.read_bytes()
                text = data.decode('utf-8', 'surrogateescape')
                changed = names.sub(lambda m: renamed.get(m[0], m[0]), text)
                if changed != text:
                    page.write_bytes(changed.encode('utf-8', 'surrogateescape'))
    return {'optimizedFiles': len(done), 'savedBytes': sum(saved for *_, saved in done)}
