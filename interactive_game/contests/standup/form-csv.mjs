// Import of jokes sent in advance through a Google Form (File → Download →
// CSV). Columns are found by header; the form must have a name field
// ("Имя как в Slack") and a joke field.

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const src = String(text).replace(/^\uFEFF/, '');
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(field); field = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field); rows.push(row); row = []; field = '';
    } else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows.filter(r => r.some(cell => cell.trim() !== ''));
}

const NAME = /имя|name|автор|slack/i;
const JOKE = /шутк|анекдот|joke|текст|text/i;

// Returns items for the core `import` action: [{ authorName, payload: { text } }].
export function jokesFromFormCsv(text) {
  const [header, ...rows] = parseCsv(text);
  if (!header) return [];
  let nameCol = header.findIndex(h => NAME.test(h));
  let jokeCol = header.findIndex(h => JOKE.test(h));
  if (jokeCol < 0) jokeCol = header.length - 1;
  if (nameCol < 0 || nameCol === jokeCol) nameCol = header.length > 2 ? 1 : 0;
  return rows
    .map(r => ({ authorName: (r[nameCol] || '').trim(), payload: { text: r[jokeCol] || '' } }))
    .filter(item => item.payload.text.trim());
}
