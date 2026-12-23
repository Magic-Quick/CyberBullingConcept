// One comment format for the local server and the Cloudflare worker.
export const AUTHORS = ['Артём', 'Владимир', 'Толя', 'Данил', 'Евгений'];
export const MAX_TEXT = 2000;
export const MAX_COMMENTS = 5000;

export function makeComment(body, id, at) {
  const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  if (!AUTHORS.includes(body?.author)) throw Error('Выберите, от чьего имени комментарий.');
  if (typeof body.text !== 'string' || !body.text.trim()) throw Error('Комментарий пустой.');
  if (body.text.trim().length > MAX_TEXT) throw Error('Комментарий длиннее ' + MAX_TEXT + ' знаков.');
  const shot = clean(body.shot, 120);
  if (!shot) throw Error('Не указан кадр.');
  // The quote keeps a comment readable after the script moves or loses its shot.
  return { id, at, shot, author: body.author, text: body.text.trim(), quote: clean(body.quote, 160), image: clean(body.image, 160) };
}
