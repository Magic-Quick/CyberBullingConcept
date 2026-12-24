// Bots for the dev harness: they draw, write, rate and vote through the same
// remote client a real phone uses. Their texts are bracketed placeholders.

const rand = (a, b) => a + Math.random() * (b - a);
const pick = list => list[Math.floor(Math.random() * list.length)];

import { GRID, PIXELS } from '../pixel/logic.mjs';

export function startBots(sim, players, { kind, speed = 1, background = 0 }) {
  const timers = new Set();
  const later = (fn, ms) => {
    const id = setTimeout(() => { timers.delete(id); fn(); }, ms / speed);
    timers.add(id);
  };
  const stops = [];

  for (const [index, p] of players.entries()) {
    const c = sim.clients.get(p.id);
    let lastKey = '';
    let drawing = null;

    const stopDrawing = () => { if (drawing) clearInterval(drawing); drawing = null; };

    stops.push(c.subscribe(v => {
      const phase = v.pub?.phase;
      const key = JSON.stringify([
        phase, v.pub?.round, v.pub?.open ?? false,
        (v.me.task?.items || v.me.task?.pair || []).map(e => e.id),
        (v.shared.finalists || []).map(e => e.id),
      ]);
      if (key === lastKey) return;
      lastKey = key;
      if (phase !== 'collect') stopDrawing();

      if (phase === 'collect' && kind === 'pixel' && !drawing) {
        const px = background.toString(16).toUpperCase().repeat(PIXELS).split('');
        const color = (1 + (index % 15)).toString(16).toUpperCase();
        let cell = Math.floor(Math.random() * PIXELS);
        drawing = setInterval(() => {
          for (let k = 0; k < 2; k++) {
            cell = (cell + pick([1, -1, GRID, -GRID, GRID + 1, GRID - 1]) + PIXELS) % PIXELS;
            px[cell] = Math.random() < 0.8 ? color : Math.floor(rand(0, 16)).toString(16).toUpperCase();
          }
          c.draft(px.join(''));
        }, rand(500, 1200) / speed);
      } else if (phase === 'collect' && kind === 'standup') {
        later(() => c.submit({ text: `[шутка бота ${index + 2}] ${'бла '.repeat(Math.floor(rand(3, 30)))}` }), rand(1000, 8000));
      } else if (phase === 'review' && kind === 'standup') {
        for (const item of v.me.task?.items || []) later(() => c.rate(item.id, Math.floor(rand(0, 3))), rand(1500, 9000));
      } else if (phase === 'review' && v.me.task?.pair?.length === 2 && !v.me.task.voted) {
        later(() => c.duel(pick(v.me.task.pair).id), rand(800, 4000));
      } else if (phase === 'finale' && v.pub.open) {
        const options = (v.shared.finalists || []).filter(e => !v.own.has(e.id));
        if (options.length) later(() => c.finalVote(pick(options).id), rand(1000, 6000));
      }
    }));
  }

  return () => {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    stops.forEach(fn => fn());
  };
}
