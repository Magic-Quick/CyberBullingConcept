// "Lord's stand-up" rules: anonymous jokes, quiet peer rating on the remotes,
// five finalists read aloud, one final vote. Setting-free: every word shown
// to people comes from the theme pack.

const LINK = /(https?:\/\/|www\.|\b[\w-]+\.(ru|com|net|org|io|me|ly|gg|su|рф)\b)/i;

export function normalizeJoke(raw) {
  return String(raw ?? '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0009\u000B-\u001F\u007F]/g, '')
    .split('\n').map(line => line.replace(/\s+/g, ' ').trim()).join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Two jokes count as the same when they differ only in case, ё/е,
// punctuation or spacing.
export function jokeKey(text) {
  return String(text).toLowerCase().replace(/ё/g, 'е').replace(/[^\p{L}\p{N}]+/gu, '');
}

export default {
  id: 'standup',
  defaults: {
    collectMs: null,          // collection runs until the host closes it
    background: true,         // ... beside the film: the stage is taken only from the review on
    review: 'rate',
    ratePerPlayer: 6,
    rateScale: 3,             // three marks; their names come from the theme
    reviewMs: 75_000,
    finalists: 5,
    finaleAutoOpen: false,    // the Lord reads the finalists first, then the host opens the vote
    finaleMs: 20_000,
    maxPerPlayer: 2,
    maxLength: 280,
    revealAuthor: 'always',
    allowSelfVote: false,
  },

  validate(payload, { config, entries }) {
    const text = normalizeJoke(payload?.text);
    if (!text) return { ok: false, error: 'empty' };
    if ([...text].length > config.maxLength) return { ok: false, error: 'too_long' };
    if (LINK.test(text)) return { ok: false, error: 'has_link' };
    const key = jokeKey(text);
    if (!key) return { ok: false, error: 'empty' };
    if (entries.some(e => jokeKey(e.payload.text) === key)) return { ok: false, error: 'duplicate' };
    return { ok: true, value: { text } };
  },

  finalistCount(entryCount, playerCount, config) {
    return Math.min(entryCount, config.finalists);
  },
};
