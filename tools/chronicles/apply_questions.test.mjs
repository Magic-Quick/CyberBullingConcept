import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { decodeTable, parseCsv, readQuestions } from './questions_table.mjs';
import { convert, parseMarkdown } from './apply_questions.mjs';

const read = file => fs.readFileSync(new URL('../../' + file, import.meta.url));
const markdown = String(read('repo/src/chronicles/new-year-project.md'));
const table = decodeTable(read('docs/guardians_edition/NEW_YEAR_QUESTIONS_TABLE.csv'));
const example = decodeTable(read('tools/chronicles/testdata/questions_example_6.csv'));
const script = fileURLToPath(new URL('./apply_questions.mjs', import.meta.url));

const csv = rows => rows.map(row => row.map(cell => `"${cell.replace(/"/g, '""')}"`).join(',')).join('\n');
const HEAD = ['Раунд', 'Тип', 'Вопрос', 'Варианты', 'Ответ', 'Реакции ИИ-Лорда'];
const choice = (change = {}) => ({ round: '', type: 'Миллионер', question: 'Сколько будет два плюс два?', options: 'A) 3; B) 4; C) 5', answer: 'B', reactions: '', ...change });
const one = (...items) => csv([HEAD, ...items.map(i => [i.round, i.type, i.question, i.options, i.answer, i.reactions])]);
const word = answer => choice({ type: 'Поле чудес', options: '', answer });
const run = (source, input = markdown) => { const result = convert(input, source); assert.deepEqual(result.errors, []); return result; };
const many = n => one(...Array.from({ length: n }, (_, i) => [choice({ question: `Вопрос номер ${i + 1}?` }), { ...word('СЛОВО'), question: `Слово номер ${i + 1}?` }, choice({ type: 'ЧГК', options: '', answer: 'ответ ' + i, question: `Свободный номер ${i + 1}?` })][i % 3]));

test('нынешняя таблица ничего не меняет в фильме', () => {
  const result = run(table);
  assert.equal(result.changed, false);
  assert.equal(result.markdown, markdown);
  assert.deepEqual(result.silent, []);
  assert.deepEqual(result.report.map(q => q.state), ['same', 'same', 'same']);
});

test('грязная таблица: «;», BOM, CRLF, лишние пробелы, переносы, кавычки, пустые строки', () => {
  const dirty = '\uFEFF"Тип ";" вопрос";Варианты;ОТВЕТ;"Реакции ИИ-Лорда"\r\n;;;;\r\n'
    + '" Миллионер\u00A0(выбор) ";"  Кто сказал\r\n""Поехали!""?  ";"A) Гагарин;\r\nB)  Титов ; с переносом\r\nC) Леонов";" A)  гагарин. ";"Верно:  Да,\r\nэто он.\r\n\r\nПовтор: Уже было."\r\n';
  const { questions: [q], errors } = readQuestions(dirty);
  assert.deepEqual(errors, []);
  assert.equal(q.row, 3);
  assert.equal(q.question, 'Кто сказал "Поехали!"?');
  assert.deepEqual(q.options.map(o => o.text), ['Гагарин', 'Титов ; с переносом', 'Леонов']);
  assert.equal(q.answer, 'A');
  assert.deepEqual(q.reactions, { correct: ['Да, это он.'], repeat: ['Уже было.'] });
});

test('таблица из русского Excel в кодировке Windows-1251 и из «Текст Юникод»', () => {
  const plain = 'Тип;Вопрос;Ответ\nПоле чудес;Что это?;ёлка\n';
  const cp1251 = Uint8Array.from(plain, c => c === 'ё' ? 0xb8 : /[А-я]/.test(c) ? c.charCodeAt(0) - 0x350 : c.charCodeAt(0));
  assert.equal(readQuestions(decodeTable(cp1251)).questions[0].answer, 'ЁЛКА');
  const utf16 = Buffer.from('\uFEFF' + plain.replaceAll(';', '\t'), 'utf16le');
  assert.equal(readQuestions(decodeTable(utf16)).questions[0].answer, 'ЁЛКА');
  assert.deepEqual(parseCsv('a,b\n1,"2;3;4;5"').rows[1], ['1', '2;3;4;5']);
});

test('буквы вариантов: русская раскладка и А, Б, В, Г', () => {
  const at = item => { const { questions: [q], errors } = readQuestions(one(choice(item))); assert.deepEqual(errors, []); return [q.answer, Object.keys(q.reactions)]; };
  assert.deepEqual(at({ options: 'А) 3; В) 4; С) 5', answer: 'В', reactions: 'Ошибка (С): Нет.' }), ['B', ['wrong.C']]);
  assert.deepEqual(at({ options: 'А) 3; Б) 4; В) 5', answer: 'В', reactions: 'Ошибка (Б): Нет.' }), ['C', ['wrong.B']]);
  assert.deepEqual(at({ options: '3\n4', answer: '4' }), ['B', []]);
});

const BAD = {
  'нет правильного ответа': [choice({ answer: '' }), /^Строка 2: нет правильного ответа$/],
  'ответ не из вариантов': [choice({ answer: 'D' }), /^Строка 2: правильный ответ «D» не совпадает ни с одним вариантом$/],
  'буква и текст ответа расходятся': [choice({ answer: 'B) 5' }), /^Строка 2: правильный ответ «B\) 5» не совпадает/],
  'один вариант': [choice({ options: 'A) 4', answer: 'A' }), /^Строка 2: вариантов ответа 1, а нужно от 2 до 4/],
  'пять вариантов': [choice({ options: '1; 2; 3; 4; 5', answer: '4' }), /^Строка 2: вариантов ответа 5/],
  'варианты не по порядку': [choice({ options: 'A) 3; C) 4', answer: 'C' }), /^Строка 2: варианты идут не по порядку: A, C/],
  'пустой вариант': [choice({ options: 'A) 3; B) ; C) 4', answer: 'C' }), /^Строка 2: вариант B пустой$/],
  'одинаковые варианты': [choice({ options: 'A) 4; B) 4' }), /^Строка 2: два варианта ответа одинаковые$/],
  'длинный вариант': [choice({ options: `A) 3; B) ${'ы'.repeat(81)}` }), /^Строка 2: вариант B слишком длинный для пульта: 81 знаков, а помещается 80$/],
  'длинный вопрос': [choice({ question: 'ы'.repeat(221) }), /^Строка 2: вопрос слишком длинный для пульта: 221 знаков, а помещается 220$/],
  'нет вопроса': [choice({ question: ' ' }), /^Строка 2: нет текста вопроса$/],
  'нет типа': [choice({ type: '' }), /^Строка 2: не заполнен столбец «Тип»/],
  'чужой тип': [choice({ type: 'Угадай мелодию' }), /^Строка 2: непонятный тип «Угадай мелодию»/],
  'пробел в слове': [word('ДВА СЛОВА'), /^Строка 2: в слове «ДВА СЛОВА» есть пробел/],
  'латиница в слове': [word('KУКЛА'), /^Строка 2: в слове «KУКЛА» латинские буквы: K/],
  'знаки в слове': [word('КУ-КУ'), /^Строка 2: в слове «КУ-КУ» лишние знаки: -/],
  'длинное слово': [word('Ы'.repeat(17)), /^Строка 2: .* букв: 17, а на табло помещается от 2 до 16$/],
  'ответ без букв': [choice({ type: 'ЧГК', options: '', answer: '?!' }), /^Строка 2: в ответе «\?!» нет ни букв, ни цифр$/],
  'длинный ответ': [choice({ type: 'ЧГК', options: '', answer: 'ы'.repeat(81) }), /^Строка 2: ответ слишком длинный для пульта: 81/],
  'непонятная реакция': [choice({ reactions: 'Вернo: Да.' }), /^Строка 2: в столбце «Реакции ИИ-Лорда» непонятная подпись «Вернo: Да\.…»/],
  'реакция на верный вариант': [choice({ reactions: 'Ошибка (B): Нет.' }), /^Строка 2: реакция «Ошибка \(B\)» написана для правильного варианта$/],
  'реакция на лишний вариант': [choice({ reactions: 'Ошибка (D): Нет.' }), /^Строка 2: реакция с буквой \(D\) есть, а такого варианта нет$/],
};
for (const [name, [item, message]] of Object.entries(BAD)) test('ошибка в таблице: ' + name, () => {
  const { errors, questions } = readQuestions(one(item));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], message);
  assert.deepEqual(questions, []);
});

test('ошибки всей таблицы: повтор вопроса, лишние вопросы, нет столбца, кавычка, пусто, нет картинки', () => {
  const errors = source => readQuestions(source).errors;
  assert.deepEqual(errors(one(choice(), choice({ question: 'сколько будет  два плюс два' }))), ['Строка 3: такой же вопрос уже есть в строке 2']);
  assert.match(errors(many(33))[0], /^В таблице вопросов: 33\. Игра рассчитана не больше чем на 32$/);
  assert.match(errors('Тип,Вопрос\nЧГК,Где?')[0], /^Строка 1: нет столбца «Ответ»/);
  assert.match(errors('Тип,Вопрос,Ответ\nЧГК,"Где?,тут')[0], /^Строка 2: кавычка открыта/);
  assert.deepEqual(errors('\n\n'), ['Таблица пустая']);
  assert.deepEqual(errors('Тип,Вопрос,Ответ\n,,'), ['В таблице нет ни одного вопроса']);
  assert.match(convert(markdown, 'Тип,Вопрос,Ответ,Картинка\nЧГК,Где?,тут,нет.webp').errors[0], /^Строка 2: нет картинки «нет\.webp»/);
});

test('плохая таблица не трогает файл, проверка без записи тоже', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'questions-'));
  const project = path.join(folder, 'project.md'), bad = path.join(folder, 'bad.csv'), good = path.join(folder, 'good.csv');
  fs.writeFileSync(project, markdown); fs.writeFileSync(bad, one(choice({ answer: '' }))); fs.writeFileSync(good, example);
  const cli = (...args) => spawnSync(process.execPath, [script, ...args, '--project', project], { encoding: 'utf8' });
  const lost = cli(path.join(folder, 'нет.csv'));
  assert.equal(lost.status, 1);
  assert.match(lost.stderr, /^Файл не найден: .*нет\.csv\n$/);
  const refused = cli(bad);
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /ничего не изменено[^]*Строка 2: нет правильного ответа/);
  assert.match(cli(good, '--dry').stdout, /Это проверка/);
  assert.equal(fs.readFileSync(project, 'utf8'), markdown);
  assert.deepEqual(fs.readdirSync(folder).sort(), ['bad.csv', 'good.csv', 'project.md']);
  assert.equal(cli(good).status, 0);
  const list = parseCsv(fs.readFileSync(path.join(folder, 'good_VOICE_TODO.csv'), 'utf8')).rows;
  assert.deepEqual(list[0], ['Идентификатор', 'Текст']);
  assert.ok(list.some(([id, text]) => id === 'R6.ВОПРОС' && text === 'Сколько минут в одном часе?'));
  fs.rmSync(folder, { recursive: true });
});

for (const count of [1, 3, 6, 15, 26, 32]) test(`вопросов в таблице: ${count}; повторный запуск ничего не меняет`, () => {
  const source = count === 6 ? example : many(count), first = run(source), p = first.project;
  const played = p.sequence.filter(n => n.kind === 'stop').map(n => n.stopId);
  assert.equal(played.length, count);
  assert.deepEqual(played, p.stops.map(s => s.id));
  assert.equal(new Set(played).size, count);
  // The film before the first question and the endings after the last one stay.
  const scenes = p.sequence.filter(n => n.kind === 'scene' && !/STORY$/.test(n.sceneId)).map(n => n.sceneId);
  assert.deepEqual(scenes, ['NY-OPENING', 'NY-INTRO', 'NY-LORD', 'NY-END-GOOD', 'NY-END-NEUTRAL', 'NY-END-BAD']);
  assert.ok(p.sequence.slice(-3).every(n => n.sceneId.startsWith('NY-END-')));
  // Nothing points at a removed line, scene or file.
  const has = list => { const ids = new Set(list.map(x => x.id)); assert.equal(ids.size, list.length); return id => id === undefined || ids.has(id); };
  const utterance = has(p.utterances), scene = has(p.scenes), asset = has(p.assets); has(p.clips);
  for (const c of p.clips) assert.ok(scene(c.sceneId) && asset(c.assetId) && [c.utteranceId, c.start.utteranceId, c.end?.utteranceId].every(utterance), c.id);
  for (const s of p.stops) assert.ok([...s.game.introIds, ...Object.values(s.game.reactions).flat()].every(utterance) && scene(s.roomSceneId), s.id);
  assert.deepEqual(parseMarkdown(first.markdown).project, p);
  const second = run(source, first.markdown);
  assert.equal(second.changed, false);
  assert.equal(second.markdown, first.markdown);
});

test('перестановка строк меняет порядок и сохраняет голос, номера в столбце «Раунд» не важны', () => {
  const [head, a, b, c] = parseCsv(table).rows;
  const { project, silent } = run(csv([head, [a[0], ...c.slice(1)], [a[0], ...a.slice(1)], [a[0], ...b.slice(1)]]));
  assert.deepEqual(project.stops.map(s => s.id), ['NY-R3', 'NY-R1', 'NY-R2']);
  assert.deepEqual(project.sequence.filter(n => /NY-R/.test(n.stopId ?? n.sceneId)).map(n => n.stopId ?? n.sceneId),
    ['NY-R3', 'NY-R3-STORY', 'NY-R1', 'NY-R1-STORY', 'NY-R2', 'NY-R2-STORY']);
  assert.deepEqual(silent, []);
});

test('правка одной реплики: старый голос ждёт, пока текст не вернут', () => {
  const edited = run(table.replace('Первая шестерня сдвинулась.', 'Первая шестерня сдвинулась с места.'));
  assert.deepEqual(edited.report.map(q => q.changes), [['реакции'], [], []]);
  assert.deepEqual(edited.silent.map(l => l.id), ['R1.ВЕРНО']);
  assert.equal(run(table, edited.markdown).markdown, markdown);
  const options = run(table.replaceAll('На поиск пропавшей записи', 'На поиск потерянной записи'));
  assert.deepEqual(options.silent.map(l => l.id), ['R1.ВАРИАНТЫ']);
  assert.equal(run(table, options.markdown).markdown, markdown);
});

test('другой вопрос под старым номером не получает чужую подводку и историю', () => {
  const { project } = run(one(choice({ round: 'Раунд 1 (NY-R1)' })));
  const [stop] = project.stops;
  assert.equal(stop.id, 'NY-R1');
  assert.equal(stop.roomSceneId, undefined);
  assert.deepEqual(stop.game.introIds, ['R1.ВОПРОС', 'R1.ВАРИАНТЫ']);
  assert.deepEqual(stop.game.reactions, { correct: ['R1.ВЕРНО'], exhausted: ['R1.ЛИМИТ'] });
  assert.equal(project.utterances.find(u => u.id === 'R1.ЛИМИТ').text, 'Неверно. Правильный ответ: 4.');
});

test('файл с переводами строк Windows остаётся таким же', () => {
  const windows = markdown.replace(/\r?\n/g, '\r\n');
  assert.equal(run(table, windows).markdown, windows);
  assert.equal(run(example, windows).markdown, run(example).markdown.replace(/\r?\n/g, '\r\n'));
});

// ---- «Лорд делит на группы»
const groups = decodeTable(read('tools/chronicles/testdata/questions_groups_6.csv'));
const divide = (change = {}) => choice({ type: 'Лорд делит на группы', question: 'Давно вы здесь?', options: 'A) Давно; B) Недавно', answer: '', ...change });
const withScore = (...items) => one(choice(), ...items);

test('рубрика «Лорд делит на группы»: прозвища, комментарии и фразы по умолчанию', () => {
  const result = run(groups), { stops, utterances, sequence } = result.project;
  const say = id => utterances.find(u => u.id === id).text;
  assert.deepEqual(stops.map(s => Boolean(s.game.groups)), [true, false, true, true, false, true]);
  assert.deepEqual(sequence.filter(n => n.kind === 'stop').map(n => n.stopId), stops.map(s => s.id));
  const [first, , , fourth] = stops.map(s => s.game);
  assert.equal(first.show, 'millionaire');
  assert.equal(first.answer, undefined);
  assert.deepEqual(first.options, [{ id: 'A', text: 'Больше трёх лет', nickname: 'старожилы' }, { id: 'B', text: 'От года до трёх', nickname: 'середняки' }, { id: 'C', text: 'Меньше года', nickname: 'новички' }]);
  assert.deepEqual(Object.keys(first.reactions), ['group.A', 'group.B', 'group.C']);
  assert.equal(say(first.reactions['group.A'][0]), 'Первая реплика про группу A.');
  assert.deepEqual(fourth.options.map(o => o.nickname), [undefined, 'сони', undefined, undefined]);
  assert.deepEqual(fourth.reactions['group.B'].map(say), ['Реплика про группу B.', 'Другая реплика про группу B.']);
  assert.deepEqual(fourth.reactions['group.D'].map(say), ['Реплика про группу D с переносом строки.']);
  assert.deepEqual(fourth.reactions['group.A'].map(say), ['Эта группа выбрала: Слушаю куранты.']);
  assert.deepEqual(result.report.find(q => q.number === '4').added, ['group.A', 'group.C']);
  // A nickname is for the screen when the lord gets there: no line spoken before the count has it.
  for (const { game } of stops) for (const { nickname } of game.options ?? []) if (nickname) assert.ok(game.introIds.every(id => !say(id).includes(nickname)));
  const again = run(groups, result.markdown);
  assert.equal(again.changed, false);
  assert.equal(run(table, result.markdown).project.stops.length, 3);
});

test('рубрика: русская раскладка, правка прозвища и смена типа у того же вопроса', () => {
  const source = change => withScore(divide(change));
  const first = run(source({ options: 'А) Давно; В) Недавно', reactions: 'группа В (новички): Рады вам.' }));
  const game = p => p.stops[1].game;
  assert.deepEqual(game(first.project).options.map(o => o.nickname), [undefined, 'новички']);
  const renamed = run(source({ reactions: 'Группа B (юнги): Рады вам.' }), first.markdown).project;
  assert.equal(game(renamed).options[1].nickname, 'юнги');
  assert.equal(renamed.stops[1].id, first.project.stops[1].id);
  const scored = run(source({ type: 'Миллионер', answer: 'A' }), first.markdown).project;
  assert.equal(game(scored).groups, undefined);
  assert.equal(game(scored).answer, 'A');
  assert.ok(!Object.keys(game(scored).reactions).some(event => event.startsWith('group.')));
});

const BAD_GROUPS = {
  'заполнен ответ': [{ answer: 'A' }, /^Строка 3: у рубрики «Лорд делит на группы» нет правильного ответа, а в столбце «Ответ» написано «A»\. Очистите эту ячейку$/],
  'один вариант': [{ options: 'A) Давно' }, /^Строка 3: вариантов ответа 1, а нужно от 2 до 4/],
  'группа без варианта': [{ reactions: 'Группа C (юнги): Рады.' }, /^Строка 3: есть комментарий к группе C, а такого варианта нет$/],
  'непонятная буква': [{ reactions: 'Группа Ж: Рады.' }, /^Строка 3: есть комментарий к группе Ж, а такого варианта нет$/],
  'длинное прозвище': [{ reactions: `Группа A (${'ы'.repeat(31)}): Рады.` }, /^Строка 3: прозвище группы A слишком длинное: 31 знаков, а помещается 30$/],
  'два прозвища': [{ reactions: 'Группа A (юнги): Раз.\nГруппа A (коки): Два.' }, /^Строка 3: у группы A два разных прозвища: «юнги» и «коки»$/],
  'чужая подпись': [{ reactions: 'Группа A: Раз.\nВерно: Да.' }, /^Строка 3: в столбце «Реакции ИИ-Лорда» непонятная подпись «Верно: Да\.…»\. Комментарий к группе пишется так: «Группа A \(прозвище\): текст»/],
};
for (const [name, [change, message]] of Object.entries(BAD_GROUPS)) test('ошибка в рубрике с группами: ' + name, () => {
  const { errors } = readQuestions(withScore(divide(change)));
  assert.equal(errors.length, 1, errors.join('\n'));
  assert.match(errors[0], message);
});

test('комментарий к группе у обычного вопроса и таблица из одних рубрик не проходят', () => {
  assert.match(readQuestions(one(choice({ reactions: 'Верно: Да.\nГруппа A (юнги): Рады.' }))).errors.join('\n'), /^Строка 2: .*непонятная подпись «Группа A \(юнги\)/);
  assert.match(readQuestions(one(divide())).errors.join('\n'), /^В таблице только рубрика «Лорд делит на группы»/);
});
