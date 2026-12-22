"""Production gates must reject plausible but stale or broken authoring data."""
import copy
import importlib.util
import json
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import unittest

HERE = Path(__file__).resolve().parent
SPEC = importlib.util.spec_from_file_location('chronicles_validator', HERE / 'validate_project.py')
validator = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(validator)


class ProductionValidationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.markdown = validator.PROJECT.read_text(encoding='utf-8-sig')
        cls.config = json.loads(re.search(r'```chronicles-config\n([\s\S]*?)\n```', cls.markdown)[1])

    def validate_changed(self, change):
        config = copy.deepcopy(self.config)
        change(config)
        text = re.sub(r'(```chronicles-config\n)[\s\S]*?(\n```)', lambda m: m[1] + json.dumps(config, ensure_ascii=False) + m[2], self.markdown)
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / 'project.md'
            path.write_text(text, encoding='utf-8')
            return validator.validate(path)

    def test_complete_authored_project_is_production_ready(self):
        info, pending = validator.validate()
        self.assertEqual(info['errors'], [])
        self.assertEqual(pending, [])
        self.assertEqual(info['status'], 'production_ready')

    def test_stale_voice_and_missing_alignment_block_production(self):
        def change(config):
            config['utterances'][0]['audioTextHash'] = '0' * 64
            config['utterances'][0]['words'] = []
        info, pending = self.validate_changed(change)
        self.assertEqual(info['status'], 'draft')
        self.assertTrue(any('stale voice' in problem for problem in pending))
        self.assertTrue(any('missing word alignment' in problem for problem in pending))

    def test_silent_lines_pass_only_with_the_explicit_flag(self):
        project = HERE.parents[1] / 'repo/src/chronicles/new-year-project.md'
        text = project.read_text(encoding='utf-8')
        # A new text over an old recording, and a line without any recording.
        config = json.loads(re.search(r'```chronicles-config\n([\s\S]*?)\n```', text)[1])
        changed = next(u for u in config['utterances'] if u['id'] == 'R1.ВЕРНО')
        changed['textHash'] = validator.hashlib.sha256('Верно.'.encode()).hexdigest()
        missing = next(u for u in config['utterances'] if u['id'] == 'R1.ПУСТО')
        for field in ('audioAssetId', 'words', 'duration'):
            del missing[field]
        text = re.sub(r'(\[ГОЛОС ЛОРДА R1.ВЕРНО\]\n)[\s\S]*?(\n\[КОНЕЦ РЕПЛИКИ\])', r'\1Верно.\2', text)
        text = re.sub(r'(```chronicles-config\n)[\s\S]*?(\n```)', lambda m: m[1] + json.dumps(config, ensure_ascii=False) + m[2], text)
        with tempfile.TemporaryDirectory() as folder:
            path, manifest = Path(folder) / 'project.md', Path(folder) / 'manifest.json'
            path.write_text(text, encoding='utf-8')
            run = lambda *flags: subprocess.run([sys.executable, HERE / 'validate_project.py', '--project', path, '--manifest', manifest, *flags],
                                                capture_output=True, text=True, encoding='utf-8')
            self.assertNotEqual(run().returncode, 0)
            silent = run('--allow-silent')
            self.assertEqual(silent.returncode, 0, silent.stderr)
            self.assertIn('Реплики без озвучки пойдут субтитрами (2):\n  R1.ВЕРНО\n  R1.ПУСТО', silent.stdout)
            self.assertEqual(json.loads(manifest.read_text(encoding='utf-8'))['status'], 'silent_lines')

    def test_management_cards_block_production_on_all_audience_channels(self):
        for kind in ('screen', 'subtitle', 'nameplate'):
            with self.subTest(kind=kind):
                def change(config):
                    clip = next(c for c in config['clips'] if c['kind'] == kind and c.get('enabled') is not False)
                    clip['text'] = '[ДИРЕКТИВА 2 // КОНТРОЛЬ]\n• Кому: Техлидам.\n• Пруф проверки: 500 МБ.'
                info, _ = self.validate_changed(change)
                self.assertTrue(any('Management homework in audience text' in e for e in info['errors']))

    def test_management_guard_preserves_story_orders_and_handoff(self):
        self.assertEqual(validator.audience_text_errors(self.config, {
            'HANDOFF-01': 'Толя, покажи новые билды и прошлую домашку.',
            'EPILOGUE.P008': 'За работу.',
        }), [])
        self.assertTrue(validator.audience_text_errors(self.config, {'bad': '• Что сделать: Ограничить очередь.'}))

    def test_client_labels_cannot_return_as_separate_banners(self):
        for name in ['Supercell', 'Royal Ark', 'Роял Арк']:
            with self.subTest(name=name):
                def change(config):
                    config['clips'].append({'id':'client-label-regression','kind':'screen','sceneId':'ROOM-IV',
                                            'trackId':'V4','text':name,'start':{'type':'scene','offset':0},'duration':5})
                info, _ = self.validate_changed(change)
                self.assertTrue(any('Client name belongs in subtitleText' in e for e in info['errors']))

    def test_invalid_real_word_timing_is_not_accepted_as_ready(self):
        def change(config):
            config['utterances'][0]['words'][0]['end'] = config['utterances'][0]['duration'] + 5
        info, _ = self.validate_changed(change)
        self.assertTrue(any('Invalid word interval' in error for error in info['errors']))

    def test_reversed_montage_and_unsafe_base_gain_are_rejected(self):
        def change(config):
            clip = config['clips'][0]
            clip['start'] = {'type': 'scene', 'offset': 5}
            clip['end'] = {'type': 'scene', 'offset': 1}
            clip['duckBaseTo'] = 2
        info, _ = self.validate_changed(change)
        self.assertTrue(any('Invalid clip interval' in error for error in info['errors']))
        self.assertTrue(any('Invalid duckBaseTo' in error for error in info['errors']))

    def test_voice_duck_must_be_a_finite_fraction(self):
        for value in (-.1, 1.1, 'half'):
            with self.subTest(value=value):
                info, _ = self.validate_changed(lambda c: c['clips'][0].update(voiceDuck=value))
                self.assertTrue(any('Invalid voiceDuck' in error for error in info['errors']))
        info, _ = self.validate_changed(lambda c: c['clips'][0].update(voiceDuck=.5))
        self.assertEqual(info['errors'], [])

    def test_broken_transition_and_cross_scene_navigation_are_rejected(self):
        def change(config):
            config['scenes'][0]['transition']={'type':'line_lr','duration':-2}
            config['navigation'][0]['at']={'type':'utterance','utteranceId':'VERDICT.P012','offset':0}
        info,_=self.validate_changed(change)
        self.assertTrue(any('Invalid transition' in e for e in info['errors']))
        self.assertTrue(any('Invalid navigation' in e for e in info['errors']))

    def test_broken_or_reaction_owned_option_reveal_blocks_production(self):
        for ref in ({'type': 'word', 'utteranceId': 'I-02.ВАРИАНТЫ', 'wordIndex': 9999, 'offset': 0},
                    {'type': 'utterance', 'utteranceId': 'I-02.РАСКРЫТИЕ', 'edge': 'start', 'offset': 0}):
            with self.subTest(ref=ref):
                def change(config):
                    game = next(s['game'] for s in config['stops'] if s['game']['id'] == 'I-02')
                    game['options'][0]['revealAt'] = ref
                info, _ = self.validate_changed(change)
                self.assertTrue(any('Invalid option reveal' in e for e in info['errors']))


if __name__ == '__main__':
    unittest.main()
