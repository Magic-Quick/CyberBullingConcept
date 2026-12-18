"""Package the public presentation and its exact existing media, without re-encoding.

The archive/editor/source library stays local. Both public film versions keep all
their emitted URLs, including URLs stored in bundled asset dictionaries.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import shutil

ROOT = Path(__file__).resolve().parents[1]
ENTRIES = (
    'index.html',
    'game.html',
    'game-previous.html',
    'teaser.html',
    'interactive_game/host.html',
    'interactive_game/play.html',
    'game-portal/index.html',
)
LIVE_GAME_PUBLIC_EXTS = {'.html', '.css', '.js', '.mjs', '.json', '.png', '.webp'}
LIVE_GAME_EXCLUDED = {'server.mjs', 'session_db.json'}

def build_package(output: Path) -> dict:
    output = output.resolve()
    if output != ROOT / '_site':
        raise ValueError('The release output must be the project-local _site directory')
    candidates = [path for directory in ('assets', 'web_assets') for path in (ROOT / directory).rglob('*') if path.is_file()]
    live_game_dir = ROOT / 'interactive_game'
    if live_game_dir.is_dir():
        for path in live_game_dir.rglob('*'):
            if path.is_file() and path.suffix.lower() in LIVE_GAME_PUBLIC_EXTS and path.name not in LIVE_GAME_EXCLUDED:
                candidates.append(path)
    portal_dir = ROOT / 'game-portal'
    if portal_dir.is_dir():
        candidates.extend(path for path in portal_dir.rglob('*') if path.is_file())
    new_year_dir = ROOT / 'repo' / 'dist-new-year'
    if new_year_dir.is_dir():
        candidates.extend(path for path in new_year_dir.rglob('*') if path.is_file())
    for path in candidates:
        if not path.resolve().is_relative_to(ROOT):
            raise ValueError('Asset resolves outside the project')
    selected = {ROOT / name for name in ENTRIES}
    selected.add(ROOT / '.nojekyll')
    # Host verdicts use runtime IDs, independent of the developer page.
    for index in range(10):
        voice = portal_dir / 'assets' / 'verdict' / f'{index}.mp3'
        if not voice.is_file():
            raise FileNotFoundError(voice)
        selected.add(voice)
    queue = [ROOT / name for name in ENTRIES]
    inspected = set()
    while queue:
        source = queue.pop()
        if source in inspected:
            continue
        inspected.add(source)
        text = source.read_text(encoding='utf-8-sig')
        for candidate in candidates:
            relative = candidate.relative_to(ROOT).as_posix()
            # Vite sometimes emits new URL('hashed-name', document.baseURI).
            referenced = relative in text or (candidate.parent in (ROOT / 'assets', portal_dir) and candidate.name in text)
            if not referenced and candidate.is_relative_to(live_game_dir):
                rel_live = candidate.relative_to(live_game_dir).as_posix()
                referenced = rel_live in text or candidate.name in text
            if not referenced and candidate.is_relative_to(portal_dir):
                referenced = candidate.relative_to(portal_dir).as_posix() in text
            if referenced and candidate not in selected:
                selected.add(candidate)
                if candidate.suffix.lower() in ('.css', '.js', '.mjs', '.json', '.html', '.svg'):
                    queue.append(candidate)
    if output.exists():
        # Remove only this verified, dedicated package folder; never source media.
        shutil.rmtree(output)
    output.mkdir()
    files = []
    # Publish both players against one content-hashed asset directory.
    ny_index = new_year_dir / 'index.html'
    ny_assets = new_year_dir / 'assets'
    if ny_index in selected:
        for asset in ny_assets.iterdir():
            if asset.is_file() and (ROOT / 'assets' / asset.name) not in selected:
                selected.add(asset)
    for source in sorted(selected):
        if not source.is_file():
            raise FileNotFoundError(source)
        relative = source.relative_to(ROOT)
        if source.parent == ny_assets:
            relative = Path('assets') / source.name
        target = output / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        data = source.read_bytes()
        if source == portal_dir / 'developer.html':
            data = data.replace(b'../repo/dist-new-year/assets/', b'../assets/')
        if source == ny_index:
            data = data.replace(b'<head>', b'<head><base href="../../">', 1)
        target.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        if hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise RuntimeError('Package changed bytes: ' + str(relative))
        files.append({'path': relative.as_posix(), 'bytes': len(data), 'sha256': digest})
    report = {'entries': ENTRIES, 'files': files, 'fileCount': len(files), 'bytes': sum(row['bytes'] for row in files), 'mediaReencoded': False}
    (output / 'release-manifest.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / '_site')
    args = parser.parse_args()
    report = build_package(args.output)
    print(json.dumps({key: value for key, value in report.items() if key != 'files'}, ensure_ascii=False, indent=2))
