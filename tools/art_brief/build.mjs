// «ТЗ на арт»: what the Lord says and the picture on screen at that moment,
// taken from the built Oscar project. Run: node tools/art_brief/build.mjs
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { parseMarkdown } from '../chronicles/apply_questions.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const out = path.join(root, 'game-portal/art-brief');
const films = path.join(root, 'repo/dist-new-year/assets');
const EPS = .05;

export function buildSections(p) {
  const assets = new Map(p.assets.map(a => [a.id, a]));
  const utterances = new Map(p.utterances.map(u => [u.id, u]));
  const scenes = new Map(p.scenes.map(s => [s.id, s]));
  const stops = new Map(p.stops.map(s => [s.id, s]));

  function shots(sceneId, stop) {
    const game = stop?.game;
    const clips = p.clips.filter(c => c.sceneId === sceneId);
    const voice = new Map(clips.filter(c => c.kind === 'voice').map(c => [c.utteranceId, c]));
    const words = id => utterances.get(id).text.match(/\S+/g) ?? [];
    const time = at => {
      if (at.type === 'scene') return at.offset;
      const v = voice.get(at.utteranceId);
      if (!v) throw Error('Нет реплики для кадра: ' + at.utteranceId);
      const base = v.start.offset;
      const share = at.type === 'word' ? at.wordIndex / words(at.utteranceId).length : at.edge === 'end' ? 1 : 0;
      return base + v.duration * share + (at.offset ?? 0);
    };
    const pictures = clips.filter(c => ['frame', 'image', 'video'].includes(c.kind))
      .map(c => ({ clip: c, from: time(c.start), to: c.end ? time(c.end) : c.duration ? time(c.start) + c.duration : Infinity }))
      .sort((a, b) => a.from - b.from);
    // A film between the lines is never the background of the next line.
    const isFilm = x => x.clip.id.startsWith('oscar.videobreak.');
    const at = (t, overlay) => pictures.filter(x => !isFilm(x) && (x.clip.kind === 'image') === overlay && x.from <= t + EPS && x.to > t + EPS).at(-1);

    const result = [];
    const push = (t, line, screen) => {
      const base = at(t, false), over = at(t, true), top = over ?? base;
      // Game moments: the question, the groups or the answer cover the picture, so no art is needed.
      if (!screen && !top) screen = 'black';
      if (screen) {
        const id = screen === 'drawing' ? top.clip.id : sceneId + '.' + screen;
        if (result.at(-1)?.id !== id) result.push({ id, status: 'none', screen, source: '', label: '', lines: [] });
        if (line) result.at(-1).lines.push(line);
        return;
      }
      const id = top.clip.id;
      if (result.at(-1)?.id !== id) {
        const asset = assets.get(top.clip.assetId);
        if (!asset?.path) throw Error('Нет файла картинки: ' + top.clip.assetId);
        const sourcePath = asset.kind === 'video' && asset.poster ? asset.poster : asset.path;
        const status = sourcePath.includes('/storyboards/') ? 'sketch' : over ? 'overlay' : 'ready';
        result.push({ id, status, source: sourcePath, video: asset.kind === 'video' ? asset.path : undefined, label: status === 'sketch' || status === 'overlay' ? '' : asset.label ?? '',
          under: over && base ? assets.get(base.clip.assetId).label : undefined, lines: [] });
      }
      if (line) result.at(-1).lines.push(line);
    };
    const said = scenes.get(sceneId).utteranceIds.filter(id => voice.has(id))
      .sort((a, b) => voice.get(a).start.offset - voice.get(b).start.offset);
    // Full-screen films between the lines. One film may follow several answers: it gets one place, after the last of them.
    const films = new Map();
    for (const { clip, from } of pictures.filter(isFilm)) {
      const after = said.filter(id => voice.get(id).start.offset + voice.get(id).duration <= from + EPS).at(-1);
      if (!after) throw Error('Ролик стоит до первой реплики: ' + clip.id);
      const film = films.get(clip.assetId) ?? { id: clip.id, asset: assets.get(clip.assetId), after: [] };
      film.after.push(after);
      films.set(clip.assetId, film);
    }
    for (const id of said) {
      const v = voice.get(id), all = words(id), from = v.start.offset;
      const cuts = pictures.filter(x => x.clip.start.type === 'word' && x.clip.start.utteranceId === id && x.clip.start.wordIndex > 0);
      const bounds = [0, ...cuts.map(x => x.clip.start.wordIndex), all.length];
      bounds.slice(0, -1).forEach((first, i) => push(from + v.duration * first / all.length,
        { note: note(id, game), text: cuts.length ? all.slice(first, bounds[i + 1]).join(' ') : utterances.get(id).text }, screenOf(id)));
      if (game && id.endsWith('.ВОПРОС')) result.at(-1).game = board(game, at(from, false).clip.assetId);
      for (const film of films.values()) if (film.after.at(-1) === id)
        result.push({ id: film.id, status: 'video', source: film.asset.poster, video: film.asset.path, label: film.asset.label,
          after: film.after.map(x => note(x, game)).filter(Boolean), lines: [] });
    }
    if (sceneId === 'NY-CONCERT' || sceneId.startsWith('NY-INSERT-')) for (const picture of pictures) push(picture.from);
    if (sceneId === 'NY-DISCLAIMER') for (const { clip } of pictures) {
      const { poster, path: video, label } = assets.get(clip.assetId);
      result.push({ id: clip.id, status: 'video', source: poster, video, label, lines: [] });
    }
    if (!said.length && pictures.length && /Пиксель-арт/.test(stop?.hostCue ?? ''))
      push(pictures[0].from, undefined, assets.get(pictures[0].clip.assetId)?.path.includes('/storyboards/') ? 'drawing' : undefined);
    // A tie-break can split the same screen or background into separate appearances.
    const counts=new Map();
    for(const shot of result){
      const count=(counts.get(shot.id)??0)+1;
      counts.set(shot.id,count);
      if(count>1) shot.id+='.'+count;
    }
    return result;
  }

  // The question as the players see it, over the same picture, with the right answer.
  function board(game, back) {
    const file = id => { const a = assets.get(id); return a.kind === 'video' && a.poster ? a.poster : a.path; };
    const { question, answer, correct, tile } = game.graphics;
    return { show: game.groups ? 'poll' : game.show, question: game.question,
      options: game.options?.map(o => ({ id: o.id, text: o.text, correct: o.correct || undefined })),
      answer: game.kind === 'choice' ? undefined : game.answer,
      pictures: Object.fromEntries(Object.entries({ back, context: game.contextAssetId, ...game.groups ? {} : { question, answer, correct, tile } })
        .filter(([, id]) => id).map(([name, id]) => [name, file(id)])) };
  }

  const sections = [];
  const add = (id, title, ids, stop) => {
    const list = ids.filter(Boolean).flatMap(x => shots(x, stop));
    if (list.length) sections.push({ id, title, shots: list });
  };
  for (const node of p.sequence) {
    if (node.kind === 'stop') {
      const stop = stops.get(node.stopId);
      add(stop.id, stop.label + ' · ' + stop.topic, [stop.handoffSceneId, stop.gameSceneId], stop);
    } else add(node.sceneId, sceneTitle(node, scenes.get(node.sceneId), p.stops), [node.sceneId]);
  }
  // Films between the lines are counted apart, so the frame numbers people already use stay the same.
  let n = 0, film = 0;
  const seen = new Set();
  for (const shot of sections.flatMap(s => s.shots)) {
    if (seen.has(shot.id)) throw Error('Повтор кадра: ' + shot.id);
    seen.add(shot.id);
    if (shot.status === 'video') shot.film = ++film;
    else if (!shot.screen) shot.n = ++n;
  }
  return sections;
}

// What the players see instead of a picture while this line is spoken.
function screenOf(id) {
  const kind = id.match(/^R\d+\.([^.]+)/)?.[1];
  if (['ВОПРОС', 'ВАРИАНТЫ'].includes(kind)) return 'question';
  if (kind === 'ГРУППА') return 'groups';
  if (['ВЕРНО', 'ОШИБКА', 'ЛИМИТ', 'РАСКРЫТИЕ_ОТВЕТА'].includes(kind)) return 'answer';
}

function note(id, game) {
  const [, kind, option] = id.match(/^R\d+\.([^.]+)(?:\.(.+))?$/) ?? [];
  const label = game?.options?.find(o => o.id === option)?.text;
  if (kind === 'ВОПРОС') return 'Вопрос';
  if (kind === 'ВАРИАНТЫ') return 'Варианты';
  if (kind === 'ГРУППА') return 'Группа ' + option + (label ? ' · ' + label : '');
  if (kind === 'ВЕРНО') return 'Если ответ верный';
  if (kind === 'ОШИБКА') return 'Если ошиблись' + (option ? ' · ' + option : '');
  if (kind === 'ЛИМИТ') return 'Если попытки кончились';
  if (kind === 'РАСКРЫТИЕ_ОТВЕТА') return 'Если открыли ответ';
  return '';
}

function sceneTitle(node, scene, stops) {
  const fixed = { 'NY-END-GOOD': 'Вручение · если счёт высокий', 'NY-END-NEUTRAL': 'Вручение · если счёт средний', 'NY-END-BAD': 'Вручение · если счёт низкий' };
  if (fixed[scene.id]) return fixed[scene.id];
  if (node.verdictFor) return 'Итоги при пропуске вопросов · ' + { ZERO: 'ни одного верного', LOW: 'мало', NEAR: 'не хватило одного', EXACT: 'ровно на Оскар', OVER: 'с запасом', FULL: 'всё верно' }[node.verdictFor];
  if (node.scoreFor !== undefined) return 'Итоги · если правильных ответов ' + node.scoreFor;
  if (scene.id.startsWith('NY-PERSONAL-')) return 'Персональная премия Киноакадемии Playbox';
  const stop = stops.find(s => scene.id === s.id + '-STORY');
  if (stop) return 'После рубрики · ' + stop.topic;
  if (scene.id === 'NY-INTRO') return 'Вступление';
  return scene.title;
}

export const pictureName = (source, bytes) => path.parse(source).name + '-' +
  createHash('sha256').update(bytes).digest('hex').slice(0, 8) + (source.endsWith('.svg') ? '.svg' : '.webp');

// The page plays the very files the game ships, so nothing is stored twice.
export function filmUrl(source) {
  const bytes = fs.readFileSync(path.join(root, source)), { name, ext } = path.parse(source);
  const built = fs.readdirSync(films).find(f => f.startsWith(name + '-') && f.length === name.length + 9 + ext.length && f.endsWith(ext) &&
    bytes.equals(fs.readFileSync(path.join(films, f))));
  if (!built) throw Error('Ролика нет в собранной игре: ' + source + '. Сначала соберите Оскар: npm run build:oscar');
  return '../repo/dist-new-year/assets/' + built;
}

async function main() {
  const sharp = createRequire(path.join(root, 'repo/package.json'))('sharp');
  const file = path.join(root, 'repo/src/chronicles/oscar-project.md');
  const { project } = parseMarkdown(fs.readFileSync(file, 'utf8'));
  const sections = buildSections(project);
  fs.mkdirSync(out, { recursive: true });
  const made = new Map();
  const make = async source => {
    if (!made.has(source)) {
      const input = fs.readFileSync(path.join(root, source));
      const svg = source.endsWith('.svg');
      const data = svg ? input : await sharp(input).resize({ width: 1280, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
      const name = pictureName(source, input);
      const { width, height } = await sharp(data).metadata();
      fs.writeFileSync(path.join(out, name), data);
      made.set(source, { file: 'art-brief/' + name, width, height });
    }
    return made.get(source);
  };
  for (const shot of sections.flatMap(s => s.shots)) {
    for (const [name, source] of Object.entries(shot.game?.pictures ?? {})) shot.game.pictures[name] = (await make(source)).file;
    if (!shot.source) continue;
    shot.image = await make(shot.source);
    shot.source = path.basename(shot.source);
    if (shot.video) shot.video = filmUrl(shot.video);
  }
  fs.writeFileSync(path.join(out, 'script.json'), JSON.stringify({ title: project.title, sections }, null, 1) + '\n');
  // Only this generator writes here; drop pictures the script no longer uses.
  const keep = new Set(['script.json', ...[...made.values()].map(x => path.basename(x.file))]);
  for (const name of fs.readdirSync(out)) if (/-[0-9a-f]{8}\.(svg|webp)$/.test(name) && !keep.has(name)) fs.unlinkSync(path.join(out, name));
  const all = sections.flatMap(s => s.shots);
  console.log('ТЗ на арт:', sections.length, 'сцен,', all.filter(s => s.n).length, 'кадров, роликов —', all.filter(s => s.video).length + ', без арта —', all.filter(s => s.screen).length + ', набросков —', all.filter(s => s.status === 'sketch').length);
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
