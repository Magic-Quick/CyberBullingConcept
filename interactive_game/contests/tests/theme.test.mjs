import test from 'node:test';
import assert from 'node:assert/strict';
import { validateTheme, loadTheme, themeConfig, reactionBucket } from '../core/theme.mjs';
import { messageFor } from '../core/messages.ru.mjs';
import placeholder from '../themes/placeholder/theme.mjs';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

test('placeholder theme follows the contract', async () => {
  assert.deepEqual(validateTheme(placeholder), []);
  const loaded = await loadTheme('placeholder');
  assert.equal(loaded.id, 'placeholder');
  assert.deepEqual(themeConfig(loaded, 'pixel'), { backgroundIndex: 1 });
});

test('an incomplete theme is reported field by field', () => {
  const broken = structuredClone(placeholder);
  broken.pixel.palette = broken.pixel.palette.slice(0, 12);
  broken.standup.rateLabels = ['a', 'b'];
  delete broken.standup.lines.reactions.high;
  broken.css['color'] = 'red';
  const errors = validateTheme(broken);
  assert.ok(errors.includes('pixel.palette (16 × #RRGGBB)'));
  assert.ok(errors.includes('standup.rateLabels (3)'));
  assert.ok(errors.includes('standup.lines.reactions.high'));
  assert.ok(errors.includes('css (keys start with --contest-)'));
});

test('messages: neutral defaults, theme can override', () => {
  assert.equal(messageFor('too_long', null, { max: 280 }), 'Слишком длинно: не больше 280 знаков.');
  assert.equal(messageFor('limit', { messages: { limit: 'Хватит.' } }), 'Хватит.');
  assert.equal(reactionBucket(2), 'high');
  assert.equal(reactionBucket(1), 'mid');
  assert.equal(reactionBucket(0.2), 'low');
});

// Guard for the core/theme split: no Cyrillic text outside the theme packs,
// the system messages and the tests.
test('core and contest rules hold no setting words', () => {
  const root = join(dirname(fileURLToPath(import.meta.url)), '..');
  // Everything except theme packs, the neutral system texts, the dev harness and tests.
  const files = ['core', 'pixel', 'standup']
    .flatMap(dir => readdirSync(join(root, dir)).filter(f => f.endsWith('.mjs')).map(f => `${dir}/${f}`))
    // form-csv.mjs matches Russian column headers of the Google Form, not setting words.
    .filter(f => f !== 'core/messages.ru.mjs' && f !== 'standup/form-csv.mjs');
  assert.ok(files.length >= 15, `only ${files.length} files checked`);
  for (const f of files) {
    const code = readFileSync(join(root, f), 'utf8')
      .split('\n').filter(line => !line.trim().startsWith('//')).join('\n');
    const words = code.match(/[А-Яа-яЁё]{3,}/g) || [];
    assert.deepEqual(words, [], `${f} contains words: ${words.join(', ')}`);
  }
  assert.ok(readdirSync(join(root, 'themes')).includes('placeholder'));
});
