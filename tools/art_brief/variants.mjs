// Proposed pictures: what the comments worker accepts and how files are named.
import { AUTHORS } from './comments.mjs';

export const MAX_BYTES = 15 * 1024 * 1024;
export const MAX_TOTAL = 800 * 1024 * 1024;

// The type comes from the bytes, never from the file name or the browser.
export function imageType(bytes) {
  const ascii = (from, to) => String.fromCharCode(...bytes.subarray(from, to));
  if (bytes[0] === 0x89 && ascii(1, 8) === 'PNG\r\n\x1a\n') return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'jpg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'webp';
  return null;
}
export const MIME = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export function makeVariant(fields, bytes, id, at) {
  const clean = (value, max) => typeof value === 'string' ? value.trim().slice(0, max) : '';
  if (!AUTHORS.includes(fields.author)) throw Error('Выберите, от чьего имени картинка.');
  const shot = clean(fields.shot, 120);
  if (!shot) throw Error('Не указан кадр.');
  if (!bytes.length) throw Error('Файл пустой.');
  if (bytes.length > MAX_BYTES) throw Error('Картинка больше 15 МБ.');
  const type = imageType(bytes);
  if (!type) throw Error('Нужна картинка PNG, JPG или WebP.');
  return { id, at, shot, author: fields.author, type, bytes: bytes.length, quote: clean(fields.quote, 160), image: clean(fields.image, 160) };
}

export const fileName = v => v.shot.replace(/[^\w.-]+/g, '_') + '-' + v.id.slice(0, 8) + '.' + v.type;
