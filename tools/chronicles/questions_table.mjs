// The questions table as people really send it: Google Sheets or Excel, «;» or «,», BOM, Windows-1251,
// line breaks inside cells. Returns clean rows, or errors a person can act on, never both.

export const MAX_QUESTIONS = 32;
// Longer texts do not fit a 360×640 remote without scrolling.
export const MAX_QUESTION = 220;
export const MAX_OPTION = 80;
export const MAX_ANSWER = 80;   // the remote sends no more
export const MAX_WORD = 16;     // the film's board, one line
export const MAX_NICKNAME = 30; // a narrow column of the card with four groups

const SHOWS = [
  { show: 'millionaire', kind: 'choice', name: 'Миллионер', test: /миллион/i },
  { show: 'pole_chudes', kind: 'word', name: 'Поле чудес', test: /пол[ея]\s*чудес/i },
  { show: 'chgk', kind: 'free', name: 'Что? Где? Когда?', test: /что\W*где|чгк|свободн/i },
  // No right answer and no points; the film shows it as a Millionaire question.
  { show: 'millionaire', kind: 'choice', groups: true, name: 'Лорд делит на группы', test: /дел[а-яё]*\s+на\s+групп/i },
];
const COLUMNS = {
  round: 'Раунд', type: 'Тип', question: 'Вопрос', options: 'Варианты', answer: 'Ответ', reactions: 'Реакции ИИ-Лорда',
  // Optional
  topic: 'Тема', intro: 'Подводка', context: 'Контекст', story: 'История', picture: 'Картинка',
};
/** Caption in the table → event of the film. */
const REACTIONS = {
  'верно': 'correct', 'разделение голосов': 'near_tie', 'ошибка': 'wrong', 'лимит ошибок': 'exhausted',
  'буква угадана': 'letter_correct', 'буква на другом месте': 'letter_misplaced', 'неверная буква': 'letter_wrong',
  'неверное слово': 'word_wrong', 'повтор': 'repeat', 'пустой ввод / тишина': 'empty', 'пустой ввод': 'empty',
  'некорректный ввод': 'invalid', 'слишком длинный ввод': 'too_long', 'раскрытие ответа': 'reveal',
};
const LATIN = { А: 'A', В: 'B', С: 'C', Д: 'D' };   // typed in the Russian layout

const oneLine = text => text.replace(/\s+/gu, ' ').trim();
/** Same words, whatever the case, spaces and punctuation. */
export const sameKey = text => String(text).normalize('NFC').toLowerCase().replace(/ё/g, 'е').replace(/[^а-яa-z0-9]+/gu, ' ').trim();

export function decodeTable(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder('utf-16le').decode(bytes);
  try { return new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
  catch { return new TextDecoder('windows-1251').decode(bytes); }   // «CSV» of the Russian Excel
}

/** Rows of cells. The number of a row is the one the person sees in the spreadsheet. */
export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
  const header = text.replace(/"[^"]*"/g, '').split('\n').find(line => line.trim()) ?? '';
  const count = char => header.split(char).length;
  const separator = [',', ';', '\t'].reduce((best, char) => count(char) > count(best) ? char : best);
  const rows = [];
  let row = [], cell = '', quoted = false, start = 1;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (char === '"' && !cell.trim()) { quoted = true; cell = ''; start = rows.length + 1; }
    else if (char === separator) { row.push(cell); cell = ''; }
    else if (char === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += char;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return { rows, unclosed: quoted ? start : 0 };
}

function parseOptions(cell) {
  const label = /(^|[;\n])\s*([A-Da-dА-Да-дСс])\s*[).:]\s*/gu;
  const marks = [...cell.matchAll(label)];
  if (!marks.length) return { labels: [], texts: cell.split(/[;\n]/).map(oneLine).filter(Boolean) };
  return {
    labels: marks.map(m => m[2].toUpperCase()),
    texts: marks.map((m, i) => oneLine(cell.slice(m.index + m[0].length, marks[i + 1]?.index)).replace(/;$/, '').trim()),
  };
}

function parseReactions(cell, fail) {
  const lines = [];
  for (const line of cell.split('\n').map(oneLine).filter(Boolean)) {
    const [, caption, letter, text] = /^([^:(]{3,40}?)\s*(?:\(\s*([A-Da-dА-Да-дСс])\s*\))?\s*:\s*(.*)$/u.exec(line) ?? [];
    const event = REACTIONS[caption?.toLowerCase()];
    if (event) lines.push({ event, letter: letter?.toUpperCase(), text });
    else if (letter || !lines.length || /^группа\s/i.test(line) || caption && /^[А-ЯЁ][а-яё]+( [а-яё]+){0,3}$/u.test(caption))
      fail(`в столбце «${COLUMNS.reactions}» непонятная подпись «${line.slice(0, 40)}…». Каждая реакция начинается с одной из подписей: ${Object.keys(REACTIONS).filter(k => k !== 'пустой ввод').join(', ')}`);
    else lines.at(-1).text += ' ' + line;   // a line broken inside the cell
  }
  return lines;
}

/** «Группа A (старожилы): текст»: what the lord says about those who chose A, and what he calls them. */
function parseGroups(cell, fail) {
  const lines = [];
  for (const line of cell.split('\n').map(oneLine).filter(Boolean)) {
    const [, letter, nickname = '', text] = /^группа\s*([^\s:()]+)\s*(?:\(([^()]*)\))?\s*:\s*(.*)$/iu.exec(line) ?? [];
    if (letter) lines.push({ letter: letter.toUpperCase(), nickname: nickname.trim(), text });
    else if (!lines.length || /^группа\s|^[А-ЯЁ][а-яё]+( [а-яё]+){0,3}\s*:/iu.test(line))
      fail(`в столбце «${COLUMNS.reactions}» непонятная подпись «${line.slice(0, 40)}…». Комментарий к группе пишется так: «Группа A (прозвище): текст», прозвище в скобках необязательно`);
    else lines.at(-1).text += ' ' + line;   // a line broken inside the cell
  }
  return lines;
}

export function readQuestions(text) {
  const errors = [];
  const { rows, unclosed } = parseCsv(text);
  if (unclosed) return { questions: [], errors: [`Строка ${unclosed}: кавычка открыта, но не закрыта. Скачайте таблицу заново как CSV, не правьте файл руками`] };
  const top = rows.findIndex(row => row.some(cell => cell.trim()));
  if (top < 0) return { questions: [], errors: ['Таблица пустая'] };
  const names = rows[top].map(cell => oneLine(cell).toLowerCase());
  const column = Object.fromEntries(Object.entries(COLUMNS).map(([key, name]) => [key, names.indexOf(name.toLowerCase())]));
  for (const key of ['type', 'question', 'answer'])
    if (column[key] < 0) errors.push(`Строка ${top + 1}: нет столбца «${COLUMNS[key]}». Названия столбцов стоят в первой строке таблицы`);
  if (errors.length) return { questions: [], errors };

  const questions = [], seen = new Map();
  rows.forEach((row, index) => {
    if (index <= top) return;
    const number = index + 1, fail = message => errors.push(`Строка ${number}: ${message}`);
    const cell = key => {
      const value = (row[column[key]] ?? '').normalize('NFC').replace(/[\u200B\uFEFF]/g, '').replace(/\u00A0/g, ' ').trim();
      return /^[—–-]$/.test(value) ? '' : value;
    };
    const line = key => oneLine(cell(key));
    if (!['type', 'question', 'answer', 'options', 'reactions'].some(cell)) return;

    const type = line('type'), show = SHOWS.find(s => s.test.test(type));
    const question = line('question'), key = sameKey(question);
    if (!type) fail(`не заполнен столбец «${COLUMNS.type}». Напишите: ${SHOWS.map(s => `«${s.name}»`).join(', ')}`);
    else if (!show) fail(`непонятный тип «${type}». Подходят: ${SHOWS.map(s => `«${s.name}»`).join(', ')}`);
    if (!key) fail('нет текста вопроса');
    else {
      if (question.length > MAX_QUESTION) fail(`вопрос слишком длинный для пульта: ${question.length} знаков, а помещается ${MAX_QUESTION}`);
      if (seen.has(key)) fail(`такой же вопрос уже есть в строке ${seen.get(key)}`);
      else seen.set(key, number);
    }
    const item = {
      row: number, id: /NY-R\d+/i.exec(line('round'))?.[0].toUpperCase(), show: show?.show, kind: show?.kind, ...show?.groups && { groups: true }, question,
      topic: line('topic'), intro: line('intro'), context: line('context'), story: line('story'), picture: line('picture'),
    };
    const answer = line('answer');
    if (show?.groups) {
      if (answer) fail(`у рубрики «${show.name}» нет правильного ответа, а в столбце «${COLUMNS.answer}» написано «${answer}». Очистите эту ячейку`);
    } else if (!answer) fail('нет правильного ответа');
    if (show?.kind === 'choice') {
      let { labels, texts } = parseOptions(cell('options'));
      const latin = labels.map(l => LATIN[l] ?? l).join('') === 'ABCD'.slice(0, labels.length);
      if (latin) labels = labels.map(l => LATIN[l] ?? l);
      const inOrder = latin || labels.join('') === 'АБВГД'.slice(0, labels.length);
      if (texts.length < 2 || texts.length > 4) fail(`вариантов ответа ${texts.length}, а нужно от 2 до 4. Пишите так: A) первый; B) второй; C) третий; D) четвёртый`);
      else if (!inOrder) fail(`варианты идут не по порядку: ${labels.join(', ')}. Нужно A, B, C, D`);
      else if (texts.some(t => !t)) fail(`вариант ${'ABCD'[texts.findIndex(t => !t)]} пустой`);
      else if (new Set(texts.map(sameKey)).size < texts.length) fail('два варианта ответа одинаковые');
      else {
        texts.forEach((t, i) => { if (t.length > MAX_OPTION) fail(`вариант ${'ABCD'[i]} слишком длинный для пульта: ${t.length} знаков, а помещается ${MAX_OPTION}`); });
        if (!labels.length) labels = [...'ABCD'].slice(0, texts.length);
        const place = letter => labels.indexOf(latin ? LATIN[letter] ?? letter : letter);
        item.letter = letter => 'ABCD'[place(letter)];
        if (show.groups) item.options = texts.map((t, i) => ({ id: 'ABCD'[i], text: t }));
        else {
          const [, letter, rest] = /^([A-Da-dА-Да-дСс])(?:\s*[).:]\s*(.*))?$/u.exec(answer) ?? [];
          let right = texts.findIndex(t => sameKey(t) === sameKey(answer));
          if (right < 0 && letter) {
            right = place(letter.toUpperCase());
            if (rest && right >= 0 && sameKey(texts[right]) !== sameKey(rest)) right = -1;
          }
          if (answer && right < 0) fail(`правильный ответ «${answer}» не совпадает ни с одним вариантом`);
          item.options = texts.map((t, i) => ({ id: 'ABCD'[i], text: t, correct: i === right }));
          item.answer = 'ABCD'[right];
        }
      }
    } else if (show?.kind === 'word' && answer) {
      const word = answer.toLocaleUpperCase('ru');
      const foreign = [...new Set(word.match(/[A-Z]/g) ?? [])], odd = [...new Set(word.match(/[^А-ЯЁA-Z\s]/gu) ?? [])];
      if (/\s/.test(word)) fail(`в слове «${answer}» есть пробел. Для «Поля чудес» нужно одно слово`);
      if (foreign.length) fail(`в слове «${answer}» латинские буквы: ${foreign.join(', ')}. Наберите слово целиком в русской раскладке`);
      if (odd.length) fail(`в слове «${answer}» лишние знаки: ${odd.join(' ')}. Нужны только русские буквы`);
      if (word.length < 2 || word.length > MAX_WORD) fail(`в слове «${answer}» букв: ${word.length}, а на табло помещается от 2 до ${MAX_WORD}`);
      item.answer = word;
      item.maxWrong = Number(/до\s+(\d+)\s+ошиб/i.exec(type)?.[1] ?? 4) || 4;
    } else if (show?.kind === 'free' && answer) {
      const [, main, more] = /^(.*?)\s*\((?:также|тоже|или)[^:]*:\s*(.*)\)\s*$/iu.exec(answer) ?? [, answer, ''];
      item.answer = main;
      item.acceptedAnswers = more.split(/[,;]/).map(oneLine).filter(Boolean);
      for (const variant of [main, ...item.acceptedAnswers]) {
        if (!sameKey(variant)) fail(`в ответе «${variant}» нет ни букв, ни цифр`);
        if (variant.length > MAX_ANSWER) fail(`ответ слишком длинный для пульта: ${variant.length} знаков, а помещается ${MAX_ANSWER}`);
      }
    }
    item.reactions = {};
    if (show?.groups) for (const { letter, nickname, text } of parseGroups(cell('reactions'), fail)) {
      if (!item.letter) continue;   // the options themselves are wrong
      const id = item.letter(letter), option = item.options.find(o => o.id === id);
      if (!option) { fail(`есть комментарий к группе ${letter}, а такого варианта нет`); continue; }
      if (nickname.length > MAX_NICKNAME) fail(`прозвище группы ${letter} слишком длинное: ${nickname.length} знаков, а помещается ${MAX_NICKNAME}`);
      if (nickname && option.nickname && nickname !== option.nickname) fail(`у группы ${letter} два разных прозвища: «${option.nickname}» и «${nickname}»`);
      if (nickname) option.nickname = nickname;
      const variants = text.split(/\s\/\s/).map(oneLine).filter(Boolean);
      if (variants.length) (item.reactions['group.' + id] ??= []).push(...variants);
    } else for (const { event, letter, text } of parseReactions(cell('reactions'), fail)) {
      let name = event;
      if (letter) {
        if (show?.kind === 'choice' && !item.letter) continue;   // the options themselves are wrong
        const id = item.letter?.(letter);
        if (event !== 'wrong' || !id) { fail(`реакция с буквой (${letter}) есть, а такого варианта нет`); continue; }
        if (id === item.answer) { fail(`реакция «Ошибка (${letter})» написана для правильного варианта`); continue; }
        name = 'wrong.' + id;
      } else if (event === 'wrong' && show?.kind !== 'free') name = 'exhausted';   // the last mistake ends the question
      const variants = text.split(/\s\/\s/).map(oneLine).filter(Boolean);
      if (variants.length) (item.reactions[name] ??= []).push(...variants);
    }
    delete item.letter;
    questions.push(item);
  });
  if (!questions.length && !errors.length) errors.push('В таблице нет ни одного вопроса');
  if (questions.length && questions.every(q => q.groups)) errors.push('В таблице только рубрика «Лорд делит на группы», а она не даёт очков. Добавьте хотя бы один вопрос с правильным ответом: от него зависит концовка');
  if (questions.length > MAX_QUESTIONS) errors.push(`В таблице вопросов: ${questions.length}. Игра рассчитана не больше чем на ${MAX_QUESTIONS}`);
  return { questions: errors.length ? [] : questions, errors };
}
