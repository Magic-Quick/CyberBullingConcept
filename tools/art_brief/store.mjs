// Local store: a JSON file next to the script's other comments.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { makeComment, MAX_COMMENTS } from './comments.mjs';

export function createStore(file) {
  const list = () => fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : [];
  return {
    list,
    add(body) {
      const comments = list();
      if (comments.length >= MAX_COMMENTS) throw Error('Слишком много комментариев.');
      const comment = makeComment(body, crypto.randomUUID(), new Date().toISOString());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      const tmp = file + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify([...comments, comment], null, 2) + '\n', 'utf8');
      fs.renameSync(tmp, file);
      return comment;
    },
  };
}
