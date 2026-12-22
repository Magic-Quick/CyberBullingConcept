// 8×8 editor on a single <canvas>. Ported from the idea of SpriteBox
// PixelCanvas.svelte (MIT): pointer capture, paint while dragging, a cell
// painted once per stroke. Palette and background come from the theme.

import { GRID, PIXELS, blankPixels } from './logic.mjs?v=ny44';

export function drawPixels(ctx, px, palette, x = 0, y = 0, cell = 1) {
  for (let i = 0; i < PIXELS; i++) {
    ctx.fillStyle = palette[parseInt(px[i], 16)] || palette[0];
    ctx.fillRect(x + (i % GRID) * cell, y + Math.floor(i / GRID) * cell, cell, cell);
  }
}

// A crisp thumbnail for galleries and duels.
export function pixelsToCanvas(px, palette, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.style.imageRendering = 'pixelated';
  drawPixels(canvas.getContext('2d'), px, palette);
  return canvas;
}

export function createPixelCanvas(host, { palette, background = 0, value = null, onChange = () => {} }) {
  const canvas = document.createElement('canvas');
  canvas.width = GRID;
  canvas.height = GRID;
  canvas.className = 'pixel-editor';
  canvas.style.imageRendering = 'pixelated';
  canvas.style.touchAction = 'none';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', '8×8');
  host.append(canvas);
  const ctx = canvas.getContext('2d');

  let px = (value || blankPixels(background)).split('');
  let color = background === 0 ? 1 : 0;
  let mirror = false;
  let drawing = false;
  let lastCell = -1;
  const history = [];

  const paintCell = i => {
    ctx.fillStyle = palette[parseInt(px[i], 16)];
    ctx.fillRect(i % GRID, Math.floor(i / GRID), 1, 1);
  };
  const redraw = () => drawPixels(ctx, px.join(''), palette);
  const emit = () => onChange(px.join(''));

  function cellAt(event) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - r.left) / r.width) * GRID);
    const y = Math.floor(((event.clientY - r.top) / r.height) * GRID);
    return x >= 0 && x < GRID && y >= 0 && y < GRID ? y * GRID + x : -1;
  }

  // Cells between two pointer samples, so a fast swipe draws a solid line.
  function cellsBetween(from, to) {
    if (from < 0) return [to];
    let x0 = from % GRID, y0 = Math.floor(from / GRID);
    const x1 = to % GRID, y1 = Math.floor(to / GRID);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    const out = [];
    for (;;) {
      out.push(y0 * GRID + x0);
      if (x0 === x1 && y0 === y1) return out;
      const e2 = 2 * err;
      if (e2 >= dy) { err += dy; x0 += sx; }
      if (e2 <= dx) { err += dx; y0 += sy; }
    }
  }

  function paint(i) {
    if (i < 0 || i === lastCell) return;
    const cells = cellsBetween(lastCell, i);
    lastCell = i;
    const hex = color.toString(16).toUpperCase();
    let changed = false;
    for (const cell of cells) {
      const targets = mirror ? [cell, Math.floor(cell / GRID) * GRID + (GRID - 1 - (cell % GRID))] : [cell];
      for (const t of targets) {
        if (px[t] === hex) continue;
        px[t] = hex;
        paintCell(t);
        changed = true;
      }
    }
    if (changed) emit();
  }

  canvas.addEventListener('pointerdown', event => {
    event.preventDefault();
    drawing = true;
    lastCell = -1;
    history.push(px.join(''));
    if (history.length > 50) history.shift();
    canvas.setPointerCapture(event.pointerId);
    paint(cellAt(event));
  });
  canvas.addEventListener('pointermove', event => { if (drawing) paint(cellAt(event)); });
  const end = event => {
    drawing = false;
    lastCell = -1;
    if (canvas.hasPointerCapture?.(event.pointerId)) canvas.releasePointerCapture(event.pointerId);
  };
  canvas.addEventListener('pointerup', end);
  canvas.addEventListener('pointercancel', end);

  redraw();

  return {
    element: canvas,
    value: () => px.join(''),
    setColor(index) { color = index; },
    color: () => color,
    setMirror(on) { mirror = Boolean(on); },
    mirror: () => mirror,
    undo() {
      const prev = history.pop();
      if (!prev) return;
      px = prev.split('');
      redraw();
      emit();
    },
    clear() {
      history.push(px.join(''));
      px = blankPixels(background).split('');
      redraw();
      emit();
    },
    setEnabled(on) { canvas.style.pointerEvents = on ? '' : 'none'; canvas.style.opacity = on ? '' : '0.6'; },
    destroy() { canvas.remove(); },
  };
}
