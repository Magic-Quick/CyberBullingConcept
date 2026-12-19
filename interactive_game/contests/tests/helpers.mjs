export const bytes = value => new TextEncoder().encode(JSON.stringify(value)).length;

export function makePlayers(n) {
  return Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, name: `Игрок ${i + 1}` }));
}

export const HOST = { role: 'host' };
export const P = id => ({ role: 'player', id });
