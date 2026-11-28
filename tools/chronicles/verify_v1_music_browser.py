"""Check the rebuilt player against V1 music cues using real browser media elements."""
import argparse
import json
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--url', default='http://127.0.0.1:8877/game.html')
    parser.add_argument('--output', type=Path, default=ROOT / 'scratch/music-v1-parity-20261119/browser')
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    reference = json.loads((ROOT / 'data/director/v1_music_parity.json').read_text(encoding='utf-8'))
    errors, checks = [], []
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, args=['--autoplay-policy=no-user-gesture-required'])
        page = browser.new_page(viewport={'width': 1280, 'height': 720})
        page.on('pageerror', lambda error: errors.append(str(error)))
        page.goto(args.url, wait_until='domcontentloaded')
        page.wait_for_function('window.__movieAppReady === true', timeout=60000)
        for cue in reference['restored']:
            clip_id = 'legacyMusic.' + cue['sourceId']
            page.evaluate('''({scene,time}) => {
                const app=window.__movieApp;
                app.seekScene(scene,time);app.audio.resetSfx();app.overlay.hidden=true;app.play();
            }''', {'scene': cue['scene'], 'time': cue['start'] + .75})
            page.wait_for_function('''id => {
                const s=[...window.__movieApp.audio.sounds.values()].find(s=>s.clip.id===id);
                return s && !s.failed && !s.audio.paused && s.audio.readyState>=2 && s.audio.volume>.01;
            }''', arg=clip_id, timeout=15000)
            result = page.evaluate('''id => {
                const app=window.__movieApp,s=[...app.audio.sounds.values()].find(s=>s.clip.id===id);
                return {id,scene:app.sceneId,time:app.time,source:s.audio.currentSrc,
                    sample:s.audio.currentTime,volume:s.audio.volume,readyState:s.audio.readyState,
                    voices:[...app.audio.sounds.values()].filter(s=>s.clip.kind==='voice').map(s=>({paused:s.audio.paused,error:s.audio.error?.code})),
                    failed:[...app.audio.failedKeys]};
            }''', clip_id)
            assert cue['key'] in result['source'], result
            assert not result['failed'], result
            assert all(not voice.get('error') for voice in result['voices']), result
            checks.append(result)
            page.evaluate('window.__movieApp.pause()')
            if cue['sourceId'] in ('cue_act4_khukhro_peace', 'cue_act6_cookie_grace', 'cue_act6_needle_drop'):
                page.screenshot(path=str(args.output / (cue['sourceId'] + '.png')))
        # User seeks both ways across the dramatic turn: no previous music remains.
        for uid, wanted, forbidden in [
            ('VERDICT.P012', 'peace_08', 'dread_'),
            ('VERDICT.P019', 'dread_03', 'peace_'),
            ('VERDICT.P012', 'peace_08', 'dread_'),
        ]:
            page.evaluate('''uid=>{const a=window.__movieApp;
                const c=a.project.clips.find(c=>c.kind==='voice'&&c.utteranceId===uid);
                a.seekScene('VERDICT',c.start.offset+1);a.play();}''', uid)
            page.wait_for_function('''part=>[...window.__movieApp.audio.sounds.values()].some(s=>s.audio.currentSrc.includes(part)&&!s.audio.paused&&s.audio.volume>.01)''', arg=wanted)
            assert not page.evaluate('''part=>[...window.__movieApp.audio.sounds.values()].some(s=>s.audio.currentSrc.includes(part)&&!s.audio.paused)''', forbidden)
            page.evaluate('window.__movieApp.pause()')
        page.screenshot(path=str(args.output / 'grace-after-reverse-seek.png'))
        browser.close()
    result = {'checkedCues': len(checks), 'reverseSeek': 'passed', 'pageErrors': errors, 'checks': checks}
    (args.output / 'results.json').write_text(json.dumps(result, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    assert not errors, errors
    print(json.dumps({'checkedCues': len(checks), 'reverseSeek': 'passed', 'pageErrors': errors}))


if __name__ == '__main__':
    main()
