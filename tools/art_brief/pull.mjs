// Download pictures proposed on «ТЗ на арт». Originals, byte for byte.
// Run: node tools/art_brief/pull.mjs [часть id кадра]
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fileName, imageType } from './variants.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const api = process.env.ART_API || fs.readFileSync(path.join(root, 'game-portal/art-brief.mjs'), 'utf8').match(/https:\/\/[\w.-]+\.workers\.dev/)[0];
const out = process.env.ART_OUT || path.join(root, 'media/visual/generated/art_brief');
const page = JSON.parse(fs.readFileSync(path.join(root, 'game-portal/art-brief/script.json'), 'utf8'));
const shots = new Map(page.sections.flatMap(s => s.shots).map(s => [s.id, s]));

const response = await fetch(api + '/api/art-variants', { headers: { Origin: 'https://magic-quick.github.io' } });
if (!response.ok) throw Error('Сервер ответил ' + response.status);
const { variants } = await response.json();
fs.mkdirSync(out, { recursive: true });
for (const v of variants.filter(v => v.shot.includes(process.argv[2] ?? ''))) {
  const file = path.join(out, fileName(v));
  if (!fs.existsSync(file)) {
    const got = await fetch(api + '/api/art-variants/' + v.id);
    if (!got.ok) throw Error(v.id + ': ' + got.status);
    const bytes = new Uint8Array(await got.arrayBuffer());
    if (bytes.length !== v.bytes || imageType(bytes) !== v.type) throw Error('Файл пришёл повреждённым: ' + v.id);
    fs.writeFileSync(file, bytes);
  }
  const shot = shots.get(v.shot);
  console.log(shot ? 'Кадр ' + shot.n : 'Прежний кадр', '·', v.author, '· вместо', v.image, '\n  ', file);
}
if (!variants.length) console.log('Вариантов пока нет.');
