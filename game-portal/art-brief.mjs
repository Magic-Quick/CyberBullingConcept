// Shared comments (tools/art_brief/cloud), used on the site and locally alike.
// Empty: comments go to the local server that serves this page.
const CLOUD = 'https://playbox-art-comments.yber-ulling-oncept.workers.dev';
const API = CLOUD + '/api/art-comments';
const online = Boolean(CLOUD) || ['127.0.0.1', 'localhost'].includes(location.hostname);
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
let filter = 'all';

function picture(shot) {
  const figure = el('figure', 'picture');
  if (shot.image) {
    const link = el('a', 'frame');
    link.href = shot.image.file;
    link.target = '_blank';
    link.title = 'Открыть картинку целиком';
    const img = el('img');
    img.loading = 'lazy';
    img.width = shot.image.width;
    img.height = shot.image.height;
    img.alt = (shot.status === 'sketch' ? 'Набросок кадра ' : 'Кадр ') + shot.n + (shot.label ? ': ' + shot.label : '');
    img.src = link.href;
    link.append(img);
    figure.append(link);
  } else figure.append(el('div', 'frame black', 'Чёрный экран'));
  const caption = el('figcaption');
  const num = el('a', 'num', 'Кадр ' + shot.n);
  num.href = '#' + encodeURIComponent(shot.id);
  num.title = 'Ссылка на этот кадр';
  caption.append(num);
  if (shot.status === 'sketch') caption.append(el('span', 'badge', 'Набросок, нужен арт'));
  if (shot.label) caption.append(el('span', '', shot.label));
  if (shot.status === 'overlay') caption.append(el('span', '', 'Скриншот поверх кадра «' + shot.under + '»'));
  figure.append(caption);
  return figure;
}

function commentCard(comment, moved) {
  const card = el('article', 'comment');
  const head = el('header');
  const time = el('time', '', new Date(comment.at).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }));
  time.dateTime = comment.at;
  head.append(el('strong', '', comment.author), time);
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
  const who = el('fieldset', 'who');
  who.append(el('legend', '', 'От чьего имени'));
  for (const name of AUTHORS) {
    const label = el('label');
    const radio = el('input');
    Object.assign(radio, { type: 'radio', name: 'author', value: name, required: true });
    label.append(radio, el('span', '', name));
    who.append(label);
  }
  const text = el('textarea');
  Object.assign(text, { required: true, maxLength: 2000, placeholder: 'Что поменять или нарисовать в этом кадре' });
  text.setAttribute('aria-label', 'Комментарий к кадру ' + shot.n);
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
    const known = [...form.elements.author].find(r => r.value === remembered());
    if (known) known.checked = true;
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

async function request(options) {
  let response;
  try { response = await fetch(API, { cache: 'no-store', ...options }); }
  catch { throw Error('Нет связи с сервером комментариев.'); }
  const data = await response.json().catch(() => null);
  if (!data?.ok) throw Error(data?.error && response.status === 400 ? data.error : 'Сервер комментариев не отвечает. Если страница открыта локально, перезапустите локальный сервер игры.');
  return data;
}

function showComments() {
  const orphans = [];
  for (const { list } of shots.values()) list.replaceChildren();
  for (const comment of comments) {
    const target = shots.get(comment.shot);
    if (target) target.list.append(commentCard(comment, comment.quote !== quoteOf(target.shot)));
    else orphans.push(commentCard(comment, true));
  }
  $('#orphans').hidden = !orphans.length;
  $('#orphans .comments').replaceChildren(...orphans);
  applyFilter();
}

function applyFilter() {
  const all = [...shots.values()];
  const match = {
    all: () => true,
    sketch: s => s.shot.status === 'sketch',
    commented: s => s.list.childElementCount > 0,
  };
  for (const button of document.querySelectorAll('[data-filter]')) {
    button.setAttribute('aria-pressed', String(button.dataset.filter === filter));
    button.querySelector('b').textContent = all.filter(match[button.dataset.filter]).length;
  }
  // Never hide a comment that is being written.
  for (const s of all) s.row.hidden = !match[filter](s) && s.row.querySelector('form').hidden;
  for (const scene of strip.querySelectorAll('.scene')) scene.hidden = !scene.querySelector('.shot:not([hidden])');
  $('#none').hidden = all.some(s => !s.row.hidden);
}

function notice(text) {
  $('#notice').textContent = text;
  $('#notice').hidden = !text;
}

async function refresh() {
  try {
    const next = (await request()).comments;
    notice('');
    if (JSON.stringify(next) !== JSON.stringify(comments)) { comments = next; showComments(); }
  } catch (cause) {
    notice('Комментарии сейчас недоступны. ' + cause.message);
  }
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
      if (!shot.lines.length) speech.append(el('p', 'silent', 'Без слов. Кадр держится на экране.'));
      const { box, list } = talk(shot);
      speech.append(box);
      row.append(picture(shot), speech);
      scene.append(row);
      shots.set(shot.id, { shot, row, list });
    }
    strip.append(scene);
  }
  const none = el('p', 'empty', 'Здесь пока пусто.');
  none.id = 'none';
  strip.append(none);
  for (const button of document.querySelectorAll('[data-filter]')) button.addEventListener('click', () => { filter = button.dataset.filter; applyFilter(); });
  showComments();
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
