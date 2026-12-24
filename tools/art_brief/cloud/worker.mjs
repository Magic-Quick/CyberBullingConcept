// Shared comments and proposed pictures of game-portal/art-brief.html. Separate
// from the game relay: publishing this worker never drops a running game.
import { DurableObject } from 'cloudflare:workers';
import { makeComment, MAX_COMMENTS } from '../comments.mjs';
import { makeVariant, fileName, MIME, MAX_BYTES, MAX_TOTAL } from '../variants.mjs';

const allowed = origin => origin === 'https://magic-quick.github.io' || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin ?? '');
const CHUNK = 1024 * 1024; // a stored row may not exceed 2 MB

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const room = env.COMMENTS.getByName('oscar-2027');
    // <img> and a plain download link send no Origin; pictures are public like the page.
    if (request.method === 'GET' && /^\/api\/art-variants\/[0-9a-f-]{36}$/.test(url.pathname)) return room.fetch(request);

    const origin = request.headers.get('Origin');
    if (!allowed(origin)) return new Response('Forbidden', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store', Vary: 'Origin' };
    const json = (status, data) => Response.json(data, { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const variants = url.pathname === '/api/art-variants';
    if (url.pathname === '/api/art-status' && request.method === 'POST') {
      try {
        const { id, done } = await request.json();
        if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/.test(id) || typeof done !== 'boolean') throw Error();
        if (!await room.setDone(id, done)) return json(404, { ok: false, error: 'Предложение не найдено.' });
        return json(200, { ok: true, id, done });
      } catch {
        return json(400, { ok: false, error: 'Не удалось изменить статус.' });
      }
    }
    if (!variants && url.pathname !== '/api/art-comments') return json(404, { ok: false, error: 'Not found' });
    if (request.method === 'GET') return json(200, variants ? { ok: true, variants: await room.variants() } : { ok: true, comments: await room.list() });
    if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' });
    try {
      if (variants) {
        if (Number(request.headers.get('Content-Length')) > MAX_BYTES + 65536) throw Error('Картинка больше 15 МБ.');
        const answer = await room.fetch(request);
        return json(answer.status, await answer.json());
      }
      const raw = await request.text();
      if (raw.length > 16384) throw Error('Комментарий слишком большой.');
      const comment = makeComment(JSON.parse(raw), crypto.randomUUID(), new Date().toISOString());
      if (!await room.add(comment)) throw Error('Слишком много комментариев.');
      return json(200, { ok: true, comment });
    } catch (error) {
      return json(400, { ok: false, error: error.message });
    }
  },
};

export class ArtComments extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.sql.exec('CREATE TABLE IF NOT EXISTS comments (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS variants (n INTEGER PRIMARY KEY, id TEXT UNIQUE NOT NULL, size INTEGER NOT NULL, body TEXT NOT NULL)');
    this.sql.exec('CREATE TABLE IF NOT EXISTS chunks (id TEXT NOT NULL, part INTEGER NOT NULL, data BLOB NOT NULL, PRIMARY KEY (id, part))');
  }
  list() { return this.sql.exec('SELECT body FROM comments ORDER BY n').toArray().map(row => JSON.parse(row.body)); }
  setDone(id, done) {
    const value = JSON.stringify(done);
    const changed = this.sql.exec("UPDATE comments SET body = json_set(body, '$.done', json(?)) WHERE json_extract(body, '$.id') = ?", value, id);
    if (changed.rowsWritten) return true;
    return this.sql.exec("UPDATE variants SET body = json_set(body, '$.done', json(?)) WHERE id = ?", value, id).rowsWritten > 0;
  }
  add(comment) {
    if (this.sql.exec('SELECT COUNT(*) AS n FROM comments').one().n >= MAX_COMMENTS) return false;
    this.sql.exec('INSERT INTO comments (body) VALUES (?)', JSON.stringify(comment));
    return true;
  }
  variants() { return this.sql.exec('SELECT body FROM variants ORDER BY n').toArray().map(row => JSON.parse(row.body)); }

  // Pictures go through fetch: parsing them needs the CPU budget of the object.
  async fetch(request) {
    if (request.method === 'GET') return this.picture(new URL(request.url));
    try {
      const form = await request.formData();
      const file = form.get('file');
      if (!(file instanceof File)) throw Error('Выберите картинку.');
      if (file.size > MAX_BYTES) throw Error('Картинка больше 15 МБ.');
      const bytes = new Uint8Array(await file.arrayBuffer());
      const variant = makeVariant(Object.fromEntries(['shot', 'author', 'quote', 'image'].map(k => [k, form.get(k)])), bytes, crypto.randomUUID(), new Date().toISOString());
      this.ctx.storage.transactionSync(() => {
        const used = this.sql.exec('SELECT COALESCE(SUM(size), 0) AS n FROM variants').one().n;
        if (used + bytes.length > MAX_TOTAL) throw Error('Место для картинок закончилось.');
        this.sql.exec('INSERT INTO variants (id, size, body) VALUES (?, ?, ?)', variant.id, bytes.length, JSON.stringify(variant));
        for (let part = 0; part * CHUNK < bytes.length; part++)
          this.sql.exec('INSERT INTO chunks (id, part, data) VALUES (?, ?, ?)', variant.id, part, bytes.slice(part * CHUNK, (part + 1) * CHUNK).buffer);
      });
      return Response.json({ ok: true, variant });
    } catch (error) {
      return Response.json({ ok: false, error: error.message }, { status: 400 });
    }
  }
  picture(url) {
    const id = url.pathname.split('/').at(-1);
    const row = this.sql.exec('SELECT body FROM variants WHERE id = ?', id).toArray()[0];
    if (!row) return new Response('Not found', { status: 404 });
    const variant = JSON.parse(row.body);
    const parts = this.sql.exec('SELECT data FROM chunks WHERE id = ? ORDER BY part', id).toArray().map(x => x.data);
    return new Response(new Blob(parts), { headers: {
      'Content-Type': MIME[variant.type], 'Content-Length': String(variant.bytes), 'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'", 'Cross-Origin-Resource-Policy': 'cross-origin', 'Cache-Control': 'public, max-age=31536000, immutable',
      'Content-Disposition': (url.searchParams.has('download') ? 'attachment' : 'inline') + '; filename="' + fileName(variant) + '"',
    } });
  }
}
