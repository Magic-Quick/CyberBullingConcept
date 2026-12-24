// Theme pack contract. A theme pack (contests/themes/<id>/theme.mjs) holds
// everything that depends on the world setting: words, Lord's lines, rating
// labels, drawing prompts, the pixel palette, colours and fonts of the stage.
// The core and the contest rules never contain any of it, so a new setting
// means a new theme pack and nothing else.
//
// Lines are { text, audio? }: `text` is shown as subtitles, `audio` is a
// pre-recorded Lord line (mp3 URL) when there is one.

const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

const isText = v => typeof v === 'string' && v.trim() !== '';
const isLine = v => v && isText(v.text) && (v.audio == null || isText(v.audio));
const isLines = v => Array.isArray(v) && v.length > 0 && v.every(isLine);

function need(errors, ok, path) {
  if (!ok) errors.push(path);
}

export function validateTheme(t) {
  const e = [];
  need(e, t && typeof t === 'object', 'theme');
  if (!t || typeof t !== 'object') return e;
  need(e, isText(t.id), 'id');
  need(e, isText(t.lord?.name), 'lord.name');
  need(e, isText(t.lord?.title), 'lord.title');
  need(e, t.css && typeof t.css === 'object' && Object.keys(t.css).every(k => k.startsWith('--contest-')), 'css (keys start with --contest-)');

  const s = t.standup;
  need(e, s && typeof s === 'object', 'standup');
  if (s) {
    for (const key of ['rubricTitle', 'panelTitle', 'submitHint', 'revealNotice']) need(e, isText(s[key]), `standup.${key}`);
    need(e, Array.isArray(s.rateLabels) && s.rateLabels.length === 3 && s.rateLabels.every(isText), 'standup.rateLabels (3)');
    for (const key of ['intro', 'review', 'finale', 'winner']) need(e, isLines(s.lines?.[key]), `standup.lines.${key}`);
    for (const key of ['low', 'mid', 'high']) need(e, isLines(s.lines?.reactions?.[key]), `standup.lines.reactions.${key}`);
  }

  const p = t.pixel;
  need(e, p && typeof p === 'object', 'pixel');
  if (p) {
    need(e, isText(p.rubricTitle), 'pixel.rubricTitle');
    const palette = Array.isArray(p.palette) ? p.palette : [];
    need(e, palette.length === 16 && palette.every(c => HEX_COLOR.test(c)), 'pixel.palette (16 × #RRGGBB)');
    need(e, new Set(palette.map(c => String(c).toUpperCase())).size === palette.length, 'pixel.palette (unique)');
    need(e, Number.isInteger(p.background) && p.background >= 0 && p.background < 16, 'pixel.background (0–15)');
    need(e, Array.isArray(p.prompts) && p.prompts.length >= 8 && p.prompts.every(isLine), 'pixel.prompts (8+)');
    for (const key of ['intro', 'drawing', 'duel', 'finale', 'winner']) need(e, isLines(p.lines?.[key]), `pixel.lines.${key}`);
    (p.levels ?? []).forEach((l, i) => {
      need(e, isText(l.name) && isText(l.award) && l.collectMs > 0 && Object.values(l.lines ?? {}).every(isLines), `pixel.levels.${i}`);
      need(e, l.topics?.[0] === (p.levels[i - 1]?.topics[1] ?? 0) && l.topics[1] > l.topics[0], `pixel.levels.${i}.topics (in a row)`);
    });
    if (p.levels?.length) need(e, p.levels.at(-1).topics?.[1] === p.prompts?.length, 'pixel.levels (cover all prompts)');
  }
  if (t.messages != null) need(e, typeof t.messages === 'object' && Object.values(t.messages).every(isText), 'messages');
  return e;
}

// The drawing contest may have levels: { name, award, topics: [from, to), collectMs, lines? }.
// The level follows from the topic, so a saved contest needs nothing else.
export function levelOf(theme, topic) {
  const { levels = [], prompts, rubricTitle, lines } = theme.pixel;
  const n = Math.max(0, levels.findIndex(l => (topic ?? 0) >= l.topics[0] && (topic ?? 0) < l.topics[1]));
  const level = levels[n] ?? {};
  return { n, last: n >= levels.length - 1, name: '', award: rubricTitle, topics: [0, prompts.length], ...level, lines: { ...lines, ...level.lines } };
}

// Contest config that comes from the theme (the core never reads the theme).
export function themeConfig(theme, contestId) {
  if (contestId === 'pixel') return { backgroundIndex: theme.pixel.background };
  return {};
}

export function pickLine(lines, rnd = Math.random) {
  return lines[Math.floor(rnd() * lines.length)];
}

// Reaction bucket after a joke, by its share of the top mark.
export function reactionBucket(score, rateScale = 3) {
  const share = score / Math.max(1, rateScale - 1);
  if (share >= 0.66) return 'high';
  if (share >= 0.33) return 'mid';
  return 'low';
}

export async function loadTheme(id) {
  if (!/^[a-z0-9-]+$/.test(id)) throw new Error(`bad theme id: ${id}`);
  const mod = await import(`../themes/${id}/theme.mjs?v=ny51`);
  const theme = mod.default;
  const errors = validateTheme(theme);
  if (errors.length) throw new Error(`theme ${id} is incomplete: ${errors.join(', ')}`);
  return theme;
}
