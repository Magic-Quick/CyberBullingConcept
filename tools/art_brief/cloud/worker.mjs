// Shared comments of game-portal/art-brief.html. Separate from the game relay:
// publishing this worker never drops a running game.
import { DurableObject } from 'cloudflare:workers';
import { makeComment, MAX_COMMENTS } from '../comments.mjs';

const allowed = origin => origin === 'https://magic-quick.github.io' || /^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(origin ?? '');

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin');
    if (!allowed(origin)) return new Response('Forbidden', { status: 403 });
    const headers = { 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Cache-Control': 'no-store', Vary: 'Origin' };
    const json = (status, data) => Response.json(data, { status, headers });
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (new URL(request.url).pathname !== '/api/art-comments') return json(404, { ok: false, error: 'Not found' });
    const room = env.COMMENTS.getByName('oscar-2027');
    if (request.method === 'GET') return json(200, { ok: true, comments: await room.list() });
    if (request.method !== 'POST') return json(405, { ok: false, error: 'Method not allowed' });
    try {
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
    ctx.storage.sql.exec('CREATE TABLE IF NOT EXISTS comments (n INTEGER PRIMARY KEY, body TEXT NOT NULL)');
  }
  list() { return this.ctx.storage.sql.exec('SELECT body FROM comments ORDER BY n').toArray().map(row => JSON.parse(row.body)); }
  add(comment) {
    if (this.ctx.storage.sql.exec('SELECT COUNT(*) AS n FROM comments').one().n >= MAX_COMMENTS) return false;
    this.ctx.storage.sql.exec('INSERT INTO comments (body) VALUES (?)', JSON.stringify(comment));
    return true;
  }
}
