// 16×16 editor on a single <canvas>. Ported from the idea of SpriteBox
// PixelCanvas.svelte (MIT): pointer capture, paint while dragging, a cell
// painted once per stroke. Palette and background come from the theme.

import { GRID, blankPixels } from './logic.mjs?v=px17';

// A saved game may still hold the winners of the 8×8 days.
const gridOf = px => Math.round(Math.sqrt(px.length));

export function drawPixels(ctx, px, palette, x = 0, y = 0, cell = 1) {
  const grid = gridOf(px);
  for (let i = 0; i < px.length; i++) {
    ctx.fillStyle = palette[parseInt(px[i], 16)] || palette[0];
    ctx.fillRect(x + (i % grid) * cell, y + Math.floor(i / grid) * cell, cell, cell);
  }
}

// A crisp thumbnail for galleries and duels.
export function pixelsToCanvas(px, palette, size = 128) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = gridOf(px);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.style.imageRendering = 'pixelated';
  drawPixels(canvas.getContext('2d'), px, palette);
  return canvas;
}

export function createPixelCanvas(host, { palette, background = 0, grid = GRID, value = null, onChange = () => {} }) {
  const canvas = document.createElement('canvas');
  canvas.width = grid;
  canvas.height = grid;
  canvas.className = 'pixel-editor';
  canvas.style.imageRendering = 'pixelated';
  canvas.style.touchAction = 'none';
  canvas.setAttribute('role', 'img');
  canvas.setAttribute('aria-label', `${grid}×${grid}`);
  host.append(canvas);
  const ctx = canvas.getContext('2d');

  let px = (value && value.length === grid * grid ? value : blankPixels(background, grid)).split('');
  let color = background === 0 ? 1 : 0;
  let mirror = false;
  let bucket = false;
  let drawing = false;
  let lastCell = -1;
  const history = [];

  const paintCell = i => {
    ctx.fillStyle = palette[parseInt(px[i], 16)];
    ctx.fillRect(i % grid, Math.floor(i / grid), 1, 1);
  };
  const redraw = () => drawPixels(ctx, px.join(''), palette);
  const emit = () => onChange(px.join(''));

  function cellAt(event) {
    const r = canvas.getBoundingClientRect();
    const x = Math.floor(((event.clientX - r.left) / r.width) * grid);
    const y = Math.floor(((event.clientY - r.top) / r.height) * grid);
    return x >= 0 && x < grid && y >= 0 && y < grid ? y * grid + x : -1;
  }

  // Cells between two pointer samples, so a fast swipe draws a solid line.
  function cellsBetween(from, to) {
    if (from < 0) return [to];
    let x0 = from % grid, y0 = Math.floor(from / grid);
    const x1 = to % grid, y1 = Math.floor(to / grid);
    const dx = Math.abs(x1 - x0), dy = -Math.abs(y1 - y0);
    const sx = x0 < x1 ? 1 : -1, sy = y0 < y1 ? 1 : -1;
    let err = dx + dy;
    const out = [];
    for (;;) {
      out.push(y0 * grid + x0);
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
      const targets = mirror ? [cell, Math.floor(cell / grid) * grid + (grid - 1 - (cell % grid))] : [cell];
      for (const t of targets) {
        if (px[t] === hex) continue;
        px[t] = hex;
        paintCell(t);
        changed = true;
      }
    }
    if (changed) emit();
  }

  // The whole area of one colour around the cell.
  function fill(start) {
    const from = px[start], to = color.toString(16).toUpperCase();
    if (start < 0 || from === to) return;
    const queue = [start];
    while (queue.length) {
      const i = queue.pop();
      if (px[i] !== from) continue;
      px[i] = to;
      if (i % grid > 0) queue.push(i - 1);
      if (i % grid < grid - 1) queue.push(i + 1);
      queue.push(i - grid, i + grid);   // outside the canvas px is undefined
    }
    redraw();
    emit();
  }

  canvas.addEventListener('pointerdown', event => {
    event.preventDefault();
    history.push(px.join(''));
    if (history.length > 50) history.shift();
    if (bucket) return fill(cellAt(event));
    drawing = true;
    lastCell = -1;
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
    setBucket(on) { bucket = Boolean(on); },
    bucket: () => bucket,
    undo() {
      const prev = history.pop();
      if (!prev) return;
      px = prev.split('');
      redraw();
      emit();
    },
    clear() {
      history.push(px.join(''));
      px = blankPixels(background, grid).split('');
      redraw();
      emit();
    },
    setEnabled(on) { canvas.style.pointerEvents = on ? '' : 'none'; canvas.style.opacity = on ? '' : '0.6'; },
    destroy() { canvas.remove(); },
  };
}
