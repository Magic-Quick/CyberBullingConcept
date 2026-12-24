// 16×16 pixel art contest rules. Format and anti-idle rules come from
// SpriteBox "Pixel Battle" (MIT, github.com/ibimspumo/SpriteBox): a drawing
// is 256 hex characters, one per pixel (palette index 0–F), row by row.
// The palette itself belongs to the theme pack; only its background index
// is passed in through config.

export const GRID = 16;
export const PIXELS = GRID * GRID;

const HEX_ANY = /^[0-9A-F]+$/;

export function blankPixels(backgroundIndex = 0, grid = GRID) {
  return backgroundIndex.toString(16).toUpperCase().repeat(grid * grid);
}

export function paintedCount(px, backgroundIndex = 0) {
  const bg = backgroundIndex.toString(16).toUpperCase();
  let n = 0;
  for (const ch of px) if (ch !== bg) n += 1;
  return n;
}

export function decodePixels(px) {
  return Array.from(px, ch => parseInt(ch, 16));
}

export function encodePixels(indices) {
  return indices.map(i => (i & 15).toString(16).toUpperCase()).join('');
}

export default {
  id: 'pixel',
  defaults: {
    grid: GRID,               // 8 for warm-up, 16 for harder levels
    collectMs: 60_000,        // drawing time; the levels of the theme may give more
    graceMs: 1500,            // the draft sent at the buzzer still counts
    review: 'duel',
    roundMs: 5_000,
    rounds: null,             // null: by player count (3–7)
    finaleAutoOpen: true,
    finaleMs: 15_000,
    maxPerPlayer: 1,
    replaceOwn: true,         // each draft replaces the previous one
    minPixels: 15,
    backgroundIndex: 0,       // set from the theme palette
    topic: null,              // index into the theme's prompts, picked by the host
    topicRange: null,         // [from, to) for individual-word guess mode
    revealAuthor: 'always',
    allowSelfVote: false,
  },

  validate(payload, { config } = {}) {
    const px = String(payload?.px ?? '').toUpperCase();
    const grid = config?.grid || GRID;
    if (px.length !== grid * grid || !HEX_ANY.test(px)) return { ok: false, error: 'bad_format' };
    return { ok: true, value: { px } };
  },

  // Drafts are always accepted; at the buzzer a near-empty canvas drops out.
  acceptAtClose(entry, config) {
    return paintedCount(entry.payload.px, config.backgroundIndex) >= config.minPixels;
  },

  // Six at least: the duels rank roughly, and with three the best drawing often missed the final.
  finalistCount(entryCount, playerCount) {
    return Math.min(entryCount, Math.min(10, Math.max(6, Math.ceil(playerCount * 0.1))));
  },
};
