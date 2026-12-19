// Seeded random numbers whose state lives in a plain object, so the contest
// keeps the same sequence after it is saved to sessionStorage and restored.

export function rngOn(holder, key = 'rng') {
  return () => {
    const a = (holder[key] + 0x6D2B79F5) >>> 0;
    holder[key] = a;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle(list, rnd) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}
