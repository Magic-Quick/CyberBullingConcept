"""Package the public presentation; heavy media is compressed in the package copy only.

The archive/editor/source library stays local. Both public film versions keep all
their emitted URLs, including URLs stored in bundled asset dictionaries.
"""
from __future__ import annotations
import argparse
import hashlib
import json
from pathlib import Path
import shutil

from optimize_package import optimize
from oscar_delivery import optimize_oscar

ROOT = Path(__file__).resolve().parents[1]
ENTRIES = (
    'index.html',
    'game.html',
    'game-previous.html',
    'teaser.html',
    'interactive_game/host.html',
    'interactive_game/play.html',
    'game-portal/index.html',
    'universe_explorer/index.html',
)
LIVE_GAME_PUBLIC_EXTS = {'.html', '.css', '.js', '.mjs', '.json', '.png', '.webp', '.svg', '.jpg', '.mp4', '.mp3', '.woff2'}
LIVE_GAME_EXCLUDED = {'server.mjs', 'session_db.json'}
UNIVERSE_EXPLORER_PUBLIC_EXTS = {'.html', '.css', '.js', '.mjs', '.json', '.png', '.webp', '.svg'}
UNIVERSE_EXPLORER_EXCLUDED = {'build_universe_explorer.mjs', 'build_scripts_data.mjs'}
UE_DIST_NAMES = (
    'dist-universe-explorer',
    'dist-ue-blue-light',
    'dist-ue-office-sitcom',
    'dist-ue-soviet-fairytale',
    'dist-ue-claude-profession',
)

def build_package(output: Path, compress: bool = True) -> dict:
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
    ue_dir = ROOT / 'universe_explorer'
    if ue_dir.is_dir():
        for path in ue_dir.rglob('*'):
            rel_ue_parts = path.relative_to(ue_dir).parts
            if rel_ue_parts and rel_ue_parts[0] in ('art', 'refs', 'scripts'):
                continue
            if path.is_file() and path.suffix.lower() in UNIVERSE_EXPLORER_PUBLIC_EXTS and path.name not in UNIVERSE_EXPLORER_EXCLUDED:
                candidates.append(path)
    ue_dist_dirs = [ROOT / 'repo' / name for name in UE_DIST_NAMES]
    for ue_dist_dir in ue_dist_dirs:
        if ue_dist_dir.is_dir():
            candidates.extend(path for path in ue_dist_dir.rglob('*') if path.is_file())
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
    # Contest voice paths are assembled from cue ids at runtime.
    selected.update((live_game_dir / 'contests/themes/neutral/voice').glob('*.mp3'))
    # The host page plays the award applause itself, outside the film's hashed assets.
    applause = ROOT / 'media' / 'interactive' / 'new_year_2027' / 'sfx' / 'blue_light_applause_short.mp3'
    if not applause.is_file():
        raise FileNotFoundError(applause)
    selected.add(applause)
    # The players' remote draws the «Миллионер» plates with the film's pictures (remote-shell-ny27.css).
    plates = ROOT / 'media' / 'interactive' / 'millionaire' / 'graphics'
    for name in ('question_blank', 'answer_blank', 'answer_selected', 'answer_correct', 'answer_wrong'):
        plate = plates / f'{name}.svg'
        if not plate.is_file():
            raise FileNotFoundError(plate)
        selected.add(plate)
    # Standalone HTML memory clips opened during live host breaks.
    clips_dir = ROOT / 'media' / 'interactive' / 'new_year_2027' / 'clips'
    if clips_dir.is_dir():
        for clip in sorted([*clips_dir.glob('*.html'), *clips_dir.glob('*.js')]):
            selected.add(clip)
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
            if not referenced and candidate.is_relative_to(ue_dir):
                rel_ue = candidate.relative_to(ue_dir).as_posix()
                referenced = rel_ue in text or candidate.name in text
            if referenced and candidate not in selected:
                selected.add(candidate)
                if candidate.suffix.lower() in ('.css', '.js', '.mjs', '.json', '.html', '.svg'):
                    queue.append(candidate)
    if output.exists():
        # Remove only this verified, dedicated package folder; never source media.
        shutil.rmtree(output)
    output.mkdir()
    files = []
    # Publish players against one content-hashed asset directory.
    ny_index = new_year_dir / 'index.html'
    ny_assets = new_year_dir / 'assets'
    if ny_index in selected:
        for asset in ny_assets.iterdir():
            if asset.is_file() and (ROOT / 'assets' / asset.name) not in selected:
                selected.add(asset)
    ue_index_files = set()
    ue_asset_dirs = []
    existing_asset_names = {p.name for p in selected if p.parent in (ROOT / 'assets', ny_assets)}
    for ue_dist_dir in ue_dist_dirs:
        ue_index = ue_dist_dir / 'index.html'
        ue_assets = ue_dist_dir / 'assets'
        if ue_index in selected and ue_assets.is_dir():
            ue_index_files.add(ue_index)
            ue_asset_dirs.append(ue_assets)
            for asset in ue_assets.iterdir():
                if asset.is_file() and asset.name not in existing_asset_names:
                    selected.add(asset)
                    existing_asset_names.add(asset.name)
    for source in sorted(selected):
        if not source.is_file():
            raise FileNotFoundError(source)
        relative = source.relative_to(ROOT)
        if source.parent == ny_assets or source.parent in ue_asset_dirs:
            relative = Path('assets') / source.name
        target = output / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        data = source.read_bytes()
        if source in (portal_dir / 'developer.html', portal_dir / 'art-brief' / 'script.json'):
            data = data.replace(b'../repo/dist-new-year/assets/', b'../assets/')
        if source == ny_index or source in ue_index_files:
            data = data.replace(b'<head>', b'<head><base href="../../">', 1)
        target.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        if hashlib.sha256(target.read_bytes()).hexdigest() != digest:
            raise RuntimeError('Package changed bytes: ' + str(relative))
    totals = optimize(output, ROOT / 'scratch' / 'site-media-cache') if compress else {}
    if compress:
        totals.update(optimize_oscar(output, ROOT / "scratch" / "site-media-cache"))
    for target in sorted(path for path in output.rglob('*') if path.is_file()):
        data = target.read_bytes()
        files.append({'path': target.relative_to(output).as_posix(), 'bytes': len(data), 'sha256': hashlib.sha256(data).hexdigest()})
    report = {'entries': ENTRIES, 'files': files, 'fileCount': len(files), 'bytes': sum(row['bytes'] for row in files), 'mediaReencoded': bool(totals), **totals}
    (output / 'release-manifest.json').write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--output', type=Path, default=ROOT / '_site')
    parser.add_argument('--no-compress', action='store_true', help='ship original media bytes')
    args = parser.parse_args()
    report = build_package(args.output, not args.no_compress)
    print(json.dumps({key: value for key, value in report.items() if key != 'files'}, ensure_ascii=False, indent=2))
