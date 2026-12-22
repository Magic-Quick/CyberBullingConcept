// Shared statistics for frame intervals, tasks and latencies.
export const q = (arr, p) => {
  if (!arr.length) return null;
  const s = [...arr].sort((x, y) => x - y);
  return +s[Math.min(s.length - 1, Math.floor(p * (s.length - 1)))].toFixed(1);
};

/** vsync: [ts, jsMs, step][] (one per vsync). Intervals over 250 ms are pauses between steps, not frames. */
export function summarizeFrames(vsync, brief = false) {
  const iv = [], js = [];
  for (let i = 0; i < vsync.length; i++) {
    js.push(vsync[i][1]);
    if (i && vsync[i][2] === vsync[i - 1][2]) iv.push(vsync[i][0] - vsync[i - 1][0]);
  }
  const frames = iv.filter((d) => d < 1000); // >1 s = page hidden / throttled, reported separately
  const out = {
    frames: vsync.length,
    p50: q(frames, 0.5), p95: q(frames, 0.95), p99: q(frames, 0.99), max: frames.length ? +Math.max(...frames).toFixed(1) : null,
    over50: frames.filter((d) => d > 50).length, over100: frames.filter((d) => d > 100).length,
    jankMs: Math.round(frames.reduce((a, d) => a + Math.max(0, d - 16.7), 0)),
    jsP99: q(js, 0.99), jsMax: js.length ? +Math.max(...js).toFixed(1) : null,
  };
  if (brief) return { frames: out.frames, p95: out.p95, max: out.max, over50: out.over50, jankMs: out.jankMs, jsMax: out.jsMax };
  out.fps = frames.length ? +(1000 / (frames.reduce((a, b) => a + b, 0) / frames.length)).toFixed(1) : null;
  out.gapsOver1s = iv.filter((d) => d >= 1000).length;
  return out;
}

/** tasks: [start, ms, step][] */
export function summarizeTasks(tasks) {
  const d = tasks.map((t) => t[1]);
  const byStep = {};
  for (const [, ms, s] of tasks) { const k = byStep[s] ??= { n: 0, worst: 0 }; k.n++; k.worst = Math.max(k.worst, ms); }
  return { count: d.length, totalMs: Math.round(d.reduce((a, b) => a + b, 0)), worstMs: d.length ? Math.max(...d) : 0, over100: d.filter((x) => x > 100).length, worstSteps: Object.entries(byStep).sort((a, b) => b[1].worst - a[1].worst).slice(0, 6).map(([s, v]) => [s, v.n, +v.worst.toFixed(0)]) };
}

export const lat = (arr) => ({ n: arr.length, p50: q(arr, 0.5), p95: q(arr, 0.95), max: arr.length ? +Math.max(...arr).toFixed(1) : null });
