// Shared comments (tools/art_brief/cloud), used on the site and locally alike.
// Empty: comments go to the local server that serves this page.
// On a local page ?api=http://127.0.0.1:PORT points at a test server.
const local = ['127.0.0.1', 'localhost'].includes(location.hostname);
const CLOUD = local && new URLSearchParams(location.search).get('api') || 'https://playbox-art-comments.yber-ulling-oncept.workers.dev';
const API = CLOUD + '/api/art-comments';
const VARIANTS = CLOUD + '/api/art-variants';
const MAX_BYTES = 15 * 1024 * 1024;
const online = Boolean(CLOUD) || local;
const AUTHORS = ['Артём', 'Владимир', 'Толя', 'Данил', 'Евгений'];
const WHO = 'playbox.artBrief.author';

const $ = selector => document.querySelector(selector);
function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}
const remembered = () => { try { return localStorage.getItem(WHO); } catch { return null; } };
const remember = name => { try { localStorage.setItem(WHO, name); } catch { /* the choice just is not kept */ } };

const strip = $('#strip');
const shots = new Map();
let comments = [];
let variants = [];
// ?show=questions or ?show=third opens the page right on that list.
const asked = new URLSearchParams(location.search).get('show');
let filter = ['questions', 'third'].includes(asked) ? asked : 'all';

const NO_ART = {
  groups: ['Реакции Лорда на группы', 'Арт не нужен: зал делится на группы, на экране итоги голосования'],
  answer: ['Реакции Лорда на ответ', 'Арт не нужен: на экране вопрос и результат ответа'],
  drawing: ['Здесь арт не нужен', 'Люди рисуют пиксель-арт на своих пультах'],
  black: ['Здесь арт не нужен', 'Чёрный экран'],
};
const nameOf = shot => shot.film ? 'Видео ' + shot.film : 'Кадр ' + shot.n;
const url = v => VARIANTS + '/' + v.id;

// The question as the players see it, with the right answer already open.
function board(game) {
  const box = el('div', 'board ' + game.show);
  for (const [name, file] of Object.entries(game.pictures)) if (name !== 'context') box.style.setProperty('--' + name, 'url("' + file + '")');
  const stage = el('div', 'board-stage');
  stage.append(el('p', 'board-question', game.question));
  const middle = el('div', 'board-middle');
  if (game.pictures.context) {
    const img = el('img');
    Object.assign(img, { src: game.pictures.context, alt: 'Переписка, которую видит зал', loading: 'lazy' });
    middle.append(img);
  }
  stage.append(middle);
  if (game.options) {
    const list = el('ul', 'board-options');
    for (const option of game.options) {
      const item = el('li', option.correct ? 'correct' : '');
      item.append(el('b', '', option.id), el('span', '', option.text));
      if (option.correct) item.append(el('i', '', '✓ верно'));
      list.append(item);
    }
    stage.append(list);
  } else if (game.show === 'pole_chudes') {
    const word = el('div', 'board-word');
    word.setAttribute('role', 'img');
    word.setAttribute('aria-label', 'Верный ответ: ' + game.answer);
    for (const letter of game.answer) word.append(el('span', '', letter));
    stage.append(word);
  } else {
    const answer = el('p', 'board-answer');
    answer.append(el('small', '', 'Верный ответ'), el('strong', '', game.answer));
    stage.append(answer);
  }
  box.append(stage);
  return box;
}

// The frame, the arrows over it and the form for one's own picture.
function picture(shot) {
  const figure = el('figure', 'picture');
  if (shot.game) {
    figure.append(board(shot.game));
    if (!shot.third) return { figure, setVariants() {} };
    const panel = el('div', 'third');
    panel.append(el('span', 'badge', 'Третий ответ'), el('strong', '', shot.third.text),
      el('small', '', 'Лорд группе «' + shot.third.nickname + '»'), el('p', '', shot.third.reply));
    figure.append(panel);
    return { figure, setVariants() {} };
  }
  if (shot.screen) {
    const panel = el('div', 'no-art');
    panel.append(el('strong', '', NO_ART[shot.screen][0]), el('span', '', NO_ART[shot.screen][1]));
    figure.append(panel);
    return { figure, setVariants() {} };
  }
  const caption = el('figcaption');
  const num = el('a', 'num', nameOf(shot));
  num.href = '#' + encodeURIComponent(shot.id);
  num.title = 'Ссылка на этот кадр';
  const about = el('span', 'about');
  caption.append(num, about);
  const viewer = el('div', 'viewer');
  const link = el('a', 'frame');
  link.target = '_blank';
  link.title = 'Открыть картинку целиком';
  const img = el('img');
  img.loading = 'lazy';
  link.append(img);
  let film;
  if (shot.video) {
    film = el('video', 'frame');
    Object.assign(film, { src: shot.video, poster: shot.image.file, controls: true, playsInline: true, preload: 'none' });
    film.setAttribute('aria-label', nameOf(shot) + (shot.label ? ': ' + shot.label : ''));
    film.addEventListener('play', () => { for (const other of document.querySelectorAll('video')) if (other !== film) other.pause(); });
  }
  const arrow = (className, label, step) => {
    const button = el('button', 'arrow ' + className);
    button.type = 'button';
    button.setAttribute('aria-label', label);
    button.addEventListener('click', () => { at = (at + step + mine.length + 1) % (mine.length + 1); show(); });
    return button;
  };
  const counter = el('span', 'counter');
  counter.setAttribute('role', 'status');
  const controls = [arrow('prev', 'Предыдущая картинка', -1), arrow('next', 'Следующая картинка', 1), counter];
  viewer.append(...film ? [film] : [], link, ...controls);
  figure.append(viewer, caption);

  let mine = [];
  let at = 0; // 0 is the picture from the game, then the proposed ones
  function show() {
    const v = mine[at - 1];
    const src = v ? url(v) : shot.image.file;
    if (img.getAttribute('src') !== src) img.src = src;
    link.href = src;
    if (film) {
      link.hidden = !v;
      film.hidden = Boolean(v);
      if (v) film.pause();
    }
    img.alt = v ? 'Вариант ' + at + ' для кадра ' + shot.n + ', автор ' + v.author
      : (shot.status === 'sketch' ? 'Набросок кадра ' : 'Кадр ') + shot.n + (shot.label ? ': ' + shot.label : '');
    for (const control of controls) control.hidden = !mine.length;
    counter.textContent = (at + 1) + ' из ' + (mine.length + 1);
    viewer.classList.toggle('proposed', Boolean(v));
    about.replaceChildren();
    if (v) {
      const save = el('a', 'save', 'Скачать оригинал');
      save.href = url(v) + '?download';
      about.append(el('span', 'badge offer', 'Вариант ' + at + ' · ' + v.author), save, reviewButton(v));
    } else {
      if (shot.status === 'sketch') about.append(el('span', 'badge', 'Набросок, нужен арт'));
      if (film && !shot.film) about.append(el('span', 'badge film', 'Видео'));
      if (shot.label) about.append(el('span', '', shot.label));
      if (shot.status === 'overlay') about.append(el('span', '', 'Скриншот поверх кадра «' + shot.under + '»'));
    }
  }
  function setVariants(next, focusId) {
    const current = focusId ?? mine[at - 1]?.id;
    mine = next;
    at = mine.findIndex(v => v.id === current) + 1;
    show();
  }
  show();
  if (shot.status === 'sketch' && CLOUD) figure.append(offer(shot, setVariants));
  return { figure, setVariants };
}

function authorPicker() {
  const who = el('fieldset', 'who');
  who.append(el('legend', '', 'От чьего имени'));
  for (const name of AUTHORS) {
    const label = el('label');
    const radio = el('input');
    Object.assign(radio, { type: 'radio', name: 'author', value: name, required: true });
    label.append(radio, el('span', '', name));
    who.append(label);
  }
  return who;
}
function pickRemembered(form) {
  const known = [...form.elements.author].find(r => r.value === remembered());
  if (known) known.checked = true;
}

function offer(shot, setVariants) {
  const box = el('div', 'talk offer-box');
  const open = el('button', 'open-offer', 'Предложить свой арт');
  open.type = 'button';
  const form = el('form');
  form.hidden = true;
  const pick = el('label', 'file');
  const input = el('input');
  Object.assign(input, { type: 'file', name: 'file', accept: 'image/png,image/jpeg,image/webp', required: true });
  const preview = el('img', 'preview');
  preview.alt = 'Выбранная картинка';
  preview.hidden = true;
  const hint = el('span', 'hint', 'PNG, JPG или WebP до 15 МБ, лучше 16:9');
  pick.append(el('strong', '', 'Картинка'), input, hint);
  const actions = el('div', 'actions');
  const send = el('button', 'send', 'Загрузить');
  const cancel = el('button', '', 'Отмена');
  cancel.type = 'button';
  actions.append(send, cancel);
  const error = el('p', 'error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  form.append(authorPicker(), pick, preview, actions, error);

  const fail = text => { error.textContent = text; error.hidden = !text; };
  const clearPreview = () => { if (preview.src) URL.revokeObjectURL(preview.src); preview.removeAttribute('src'); preview.hidden = true; };
  const close = () => { form.hidden = true; open.hidden = false; form.reset(); clearPreview(); fail(''); open.focus(); };
  open.addEventListener('click', () => { form.hidden = false; open.hidden = true; pickRemembered(form); input.focus(); });
  cancel.addEventListener('click', close);
  const tooBig = file => file.size > MAX_BYTES && 'Картинка больше 15 МБ. Уменьшите её или сохраните в JPG.';
  input.addEventListener('change', () => {
    clearPreview();
    const file = input.files[0];
    fail(file && tooBig(file) || '');
    if (file) { preview.src = URL.createObjectURL(file); preview.hidden = false; }
  });
  preview.addEventListener('error', () => { preview.hidden = true; fail('Этот файл не открывается как картинка. Нужен PNG, JPG или WebP.'); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const file = input.files[0];
    if (tooBig(file)) return fail(tooBig(file));
    fail('');
    send.disabled = cancel.disabled = true;
    send.textContent = 'Загружаю…';
    try {
      const author = form.elements.author.value;
      const body = new FormData();
      for (const [key, value] of Object.entries({ shot: shot.id, author, quote: quoteOf(shot), image: shot.source, file })) body.append(key, value);
      const { variant } = await request({ method: 'POST', body }, VARIANTS);
      remember(author);
      variants = [...variants.filter(v => v.id !== variant.id), variant];
      setVariants(variants.filter(v => v.shot === shot.id), variant.id);
      close();
      showComments();
    } catch (cause) {
      fail('Картинка не загружена. ' + cause.message);
    } finally {
      send.disabled = cancel.disabled = false;
      send.textContent = 'Загрузить';
    }
  });
  box.append(open, form);
  return box;
}

const saving = new Set();
function reviewButton(item) {
  const button = el('button', 'review', item.done ? '✓ Отработано' : 'Не отработано');
  button.type = 'button';
  button.title = item.done ? 'Вернуть в работу' : 'Отметить как отработанное';
  button.setAttribute('aria-pressed', String(!!item.done));
  button.disabled = saving.has(item.id);
  button.onclick = async () => {
    if (saving.has(item.id)) return;
    saving.add(item.id);
    button.disabled = true;
    try {
      const { done } = await request({
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: item.id, done: !item.done }),
      }, CLOUD + '/api/art-status');
      const current = [...comments, ...variants].find(x => x.id === item.id);
      if (current) current.done = done;
      notice('');
    } catch (error) {
      notice('Статус не сохранён. ' + error.message);
    } finally {
      saving.delete(item.id);
      showComments();
    }
  };
  return button;
}

function commentCard(comment, moved) {
  const card = el('article', 'comment');
  const head = el('header');
  const time = el('time', '', new Date(comment.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }));
  time.dateTime = comment.at;
  head.append(el('strong', '', comment.author), time, reviewButton(comment));
  card.append(head);
  if (moved && comment.quote) card.append(el('p', 'about', 'К реплике: «' + comment.quote + '»'));
  card.append(el('p', '', comment.text));
  return card;
}

const quoteOf = shot => (shot.lines[0]?.text ?? 'Без слов').slice(0, 160).trim();

function talk(shot) {
  const box = el('div', 'talk');
  const list = el('div', 'comments');
  const open = el('button', 'open', 'Добавить комментарий');
  open.type = 'button';
  open.disabled = !online;
  open.hidden = !online;
  const form = el('form');
  form.hidden = true;
  const who = authorPicker();
  const text = el('textarea');
  Object.assign(text, { required: true, maxLength: 2000, placeholder: shot.game && !shot.third ? 'Что поменять в вопросе, ответах или шутках' : shot.third ? 'Новый третий ответ. Если есть идея, то и шутка Лорда к нему' : shot.film ? 'Что поменять в этом видео' : shot.n ? 'Что поменять или нарисовать в этом кадре' : 'Что поменять в этом месте' });
  text.setAttribute('aria-label', shot.third ? 'Комментарий к третьему ответу «' + shot.third.text + '»' : shot.film ? 'Комментарий к видео ' + shot.film : shot.n ? 'Комментарий к кадру ' + shot.n : 'Комментарий к этому месту');
  const actions = el('div', 'actions');
  const send = el('button', 'send', 'Отправить');
  const cancel = el('button', '', 'Отмена');
  cancel.type = 'button';
  actions.append(send, cancel);
  const error = el('p', 'error');
  error.setAttribute('role', 'alert');
  error.hidden = true;
  form.append(who, text, actions, error);

  const toggle = shown => { form.hidden = !shown; open.hidden = shown; error.hidden = true; };
  open.addEventListener('click', () => {
    toggle(true);
    pickRemembered(form);
    text.focus();
  });
  cancel.addEventListener('click', () => { toggle(false); open.focus(); });
  form.addEventListener('submit', async event => {
    event.preventDefault();
    send.disabled = true;
    error.hidden = true;
    try {
      const author = form.elements.author.value;
      const { comment } = await request({ method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shot: shot.id, author, text: text.value, quote: quoteOf(shot), image: shot.source }) });
      remember(author);
      comments = [...comments.filter(c => c.id !== comment.id), comment];
      text.value = '';
      toggle(false);
      showComments();
      open.focus();
    } catch (cause) {
      error.textContent = 'Комментарий не сохранён, текст остался в поле. ' + cause.message;
      error.hidden = false;
    } finally {
      send.disabled = false;
    }
  });
  box.append(list, open, form);
  return { box, list };
}

async function request(options, address = API) {
  let response;
  try { response = await fetch(address, { cache: 'no-store', ...options }); }
  catch { throw Error('Нет связи с сервером комментариев.'); }
  const data = await response.json().catch(() => null);
  if (!data?.ok) throw Error(data?.error && response.status === 400 ? data.error : 'Сервер комментариев не отвечает. Если страница открыта локально, перезапустите локальный сервер игры.');
  return data;
}

const statusMatches = item => filter === 'pending' ? !item.done : filter === 'done' ? item.done : true;
function showComments() {
  const orphans = [];
  for (const { list } of shots.values()) list.replaceChildren();
  for (const comment of comments) {
    if (!statusMatches(comment)) continue;
    const target = shots.get(comment.shot);
    if (target) target.list.append(commentCard(comment, comment.quote !== quoteOf(target.shot)));
    else orphans.push(commentCard(comment, true));
  }
  const visible = variants.filter(statusMatches);
  for (const [id, { setVariants }] of shots) {
    const mine = visible.filter(v => v.shot === id);
    setVariants(mine, ['done', 'pending'].includes(filter) ? mine[0]?.id : undefined);
  }
  for (const v of visible.filter(v => !shots.has(v.shot))) {
    const card = commentCard({ ...v, text: '' }, true);
    const save = el('a', 'save', 'Скачать предложенный арт');
    save.href = url(v) + '?download';
    card.lastChild.replaceWith(save);
    orphans.push(card);
  }
  $('#orphans').hidden = !orphans.length;
  $('#orphans .comments').replaceChildren(...orphans);
  applyFilter();
}

function applyFilter() {
  const all = [...shots.values()];
  const items = [...comments, ...variants];
  const match = {
    all: () => true,
    sketch: s => s.shot.status === 'sketch',
    video: s => Boolean(s.shot.video),
    questions: s => ['question', 'groups', 'answer'].includes(s.shot.screen),
    third: s => Boolean(s.shot.third),
    commented: s => comments.some(c => c.shot === s.shot.id),
    pending: s => items.some(c => c.shot === s.shot.id && !c.done),
    done: s => items.some(c => c.shot === s.shot.id && c.done),
  };
  for (const button of document.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    button.querySelector('b').textContent = all.filter(s => match[button.dataset.filter](s) && (button.dataset.filter !== 'all' || !s.shot.screen) && (button.dataset.filter !== 'questions' || s.shot.game)).length;
  }
  // Never hide a comment that is being written.
  for (const s of all) s.row.hidden = !match[filter](s) && [...s.row.querySelectorAll('form')].every(f => f.hidden);
  for (const scene of strip.querySelectorAll('.scene')) scene.hidden = !scene.querySelector('.shot:not([hidden])');
  for (const hint of document.querySelectorAll('[data-hint]')) hint.hidden = hint.dataset.hint !== filter;
  $('#none').hidden = all.some(s => !s.row.hidden) || !$('#orphans').hidden;
}

function notice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}

async function refresh() {
  try {
    const [next, offered] = await Promise.all([request().then(r => r.comments), CLOUD ? request({}, VARIANTS).then(r => r.variants) : []]);
    notice('');
    if (JSON.stringify([next, offered]) !== JSON.stringify([comments, variants])) { comments = next; variants = offered; showComments(); }
  } catch (cause) {
    notice('Комментарии и варианты арта сейчас недоступны. ' + cause.message);
  }
}

// The tape of the host's player (interactive_game/shared/playbox-player.mjs): large diamonds open the parts
// of the evening, small ones the other questions. Here a click scrolls the page.
const PROGRAMME = {
  'NY-INTRO': [{ title: 'Открытие' }],
  'NY-R1': [{ title: 'Презентация Толи', tolya: true }, { title: 'Новогоднее настроение', game: true }],
  'NY-R5': [{ title: 'Праздничный стол', game: true }],
  'NY-R9': [{ title: 'Рисование', drawing: true }, { title: 'Будни Playbox', game: true }],
  'NY-R10': [{ title: 'Ролики Толи', tolya: true }],
  'NY-R13': [{ title: 'Большое кино', game: true }],
  'NY-R17': [{ title: 'Киноакадемия', game: true }],
  'NY-R20': [{ title: 'Итоги года', game: true }],
  'NY-PORTRAIT': [{ title: 'Общий портрет' }],
  'NY-R21': [{ title: 'Воспоминания Толи', tolya: true }, { title: 'Миллионер', game: true }],
  'NY-R26': [{ title: 'Поле чудес', game: true }],
  'NY-R31': [{ title: 'Что? Где? Когда?', game: true }],
  'NY-SCORE-0': [{ title: 'Вручение Оскара' }],
  'NY-TOAST': [{ title: 'Слово Лорда' }],
  'NY-TOLYA': [{ title: 'Тост Толи', tolya: true }],
  'NY-CONCERT': [{ title: 'Концерт' }],
};
const COLORS = [[0, [132, 134, 255]], [.25, [198, 126, 255]], [.55, [255, 132, 134]], [.8, [255, 190, 92]], [1, [255, 224, 130]]];
function colorAt(x) {
  const i = Math.max(1, COLORS.findIndex(([t]) => t >= x)), [t0, a] = COLORS[i - 1], [t1, b] = COLORS[i];
  return 'rgb(' + a.map((v, j) => Math.round(v + (b[j] - v) * (x - t0) / (t1 - t0))).join(' ') + ')';
}

function timeline(sections) {
  const marks = sections.flatMap(section => {
    const question = section.shots.find(s => s.game), number = section.id.match(/^NY-R(\d+)$/)?.[1];
    const topic = number && '№ ' + number + ' · ' + section.title.split(' · ').slice(1).join(' · ');
    const events = PROGRAMME[section.id] ?? [];
    const list = events.map(e => ({ ...e, big: true, note: e.game ? topic : '',
      shot: e.game ? question : e.drawing ? section.shots.filter(s => s !== question && !s.lines.length).at(-1) ?? section.shots[0] : section.shots[0] }));
    if (question && !events.some(e => e.game)) list.push({ title: topic, shot: question });
    return list;
  });
  const nav = $('#timeline'), track = nav.querySelector('.track'), head = nav.querySelector('.head'), now = nav.querySelector('.now');
  track.style.setProperty('--marks', marks.length);
  marks.forEach((mark, i) => {
    const x = (i + .5) / marks.length;
    const button = el('button', 'mark' + (mark.big ? ' big' : '') + (mark.tolya ? ' tolya' : ''));
    button.type = 'button';
    button.style.left = 100 * x + '%';
    button.style.setProperty('--mc', colorAt(x));
    button.setAttribute('aria-label', [mark.title, mark.note].filter(Boolean).join(' · '));
    const tip = el('span', 'tip' + (x < .15 ? ' left' : x > .85 ? ' right' : ''), mark.title);
    if (mark.note) tip.append(el('small', '', mark.note));
    button.append(tip);
    button.addEventListener('click', () => {
      const { row } = shots.get(mark.shot.id);
      if (row.hidden) { filter = 'all'; showComments(); }
      row.scrollIntoView();
      row.classList.remove('found');
      void row.offsetWidth; // restarts the flash on a second click
      row.classList.add('found');
      history.replaceState(null, '', '#' + encodeURIComponent(mark.shot.id));
    });
    track.append(button);
    Object.assign(mark, { x, button });
  });
  nav.hidden = false;

  // The head stands where the page is read now, between the diamonds.
  let current;
  function follow() {
    const line = 130, points = marks.map(m => ({ m, top: shots.get(m.shot.id).row.getBoundingClientRect() }))
      .filter(p => p.top.height).map(p => ({ m: p.m, top: p.top.top }));
    if (!points.length) return;
    const i = points.findLastIndex(p => p.top <= line), a = points[i], b = points[i + 1];
    const end = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
    const x = !a ? 0 : end ? 1 : !b ? a.m.x : a.m.x + (b.m.x - a.m.x) * (line - a.top) / (b.top - a.top);
    head.style.left = 100 * x + '%';
    track.style.setProperty('--p', x);
    const next = (a ?? points[0]).m;
    if (next === current) return;
    current?.button.removeAttribute('aria-current');
    current = next;
    current.button.setAttribute('aria-current', 'true');
    now.textContent = current.button.getAttribute('aria-label');
    const rail = track.parentElement; // wider than a phone: keep the place in sight
    rail.scrollTo({ left: current.x * track.offsetWidth - rail.clientWidth / 2 });
  }
  let queued = false;
  const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; follow(); }); } };
  addEventListener('scroll', later, { passive: true });
  new ResizeObserver(later).observe(strip);
  follow();
}

async function start() {
  const response = await fetch('art-brief/script.json', { cache: 'no-cache' });
  if (!response.ok) throw Error('script.json: ' + response.status);
  const { sections } = await response.json();
  strip.replaceChildren();
  for (const section of sections) {
    const scene = el('section', 'scene');
    scene.append(el('h2', '', section.title));
    for (const shot of section.shots) {
      const row = el('article', 'shot ' + shot.status);
      row.id = shot.id;
      const speech = el('div', 'speech');
      for (const line of shot.lines) {
        const p = el('p');
        if (line.note) p.append(el('small', '', line.note));
        p.append(line.text);
        speech.append(p);
      }
      if (!shot.lines.length) {
        const p = el('p', 'silent');
        if (shot.after?.length) p.append(el('small', '', 'После реплик: ' + shot.after.join(', ')));
        p.append(shot.film ? 'Лорд молчит, на весь экран идёт ролик.' : 'Лорд молчит.');
        speech.append(p);
      }
      const { box, list } = talk(shot);
      speech.append(box);
      const { figure, setVariants } = picture(shot);
      row.append(figure, speech);
      scene.append(row);
      shots.set(shot.id, { shot, row, list, setVariants });
    }
    strip.append(scene);
  }
  const none = el('p', 'empty', 'Здесь пока пусто.');
  none.id = 'none';
  strip.append(none);
  for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => { filter = button.dataset.filter; showComments(); });
  showComments();
  timeline(sections);
  if (location.hash) document.getElementById(decodeURIComponent(location.hash.slice(1)))?.scrollIntoView();
  if (!online) return notice('Комментарии на опубликованном сайте ещё не подключены. Сценарий и кадры можно смотреть.');
  await refresh();
  setInterval(() => { if (!document.hidden) refresh(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) refresh(); });
}
start().catch(cause => {
  console.error(cause);
  strip.replaceChildren(el('p', 'empty', 'Сценарий не загрузился. Обновите страницу.'));
});
