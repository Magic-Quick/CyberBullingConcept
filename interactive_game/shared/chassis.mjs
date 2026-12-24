// The chassis of the remote for a window of any shape, cut from one drawing
// (remote-shell-ny27.webp and its overlays, 900 × 1600). The corners, crowns, bulbs
// and cables keep their proportions; only the plain stone between them and the
// grips repeat. Numbers below are pixels of the drawing.

const EDGE = { left: 30, right: 870, top: 78, bottom: 1512 };        // the drawing without its empty margins
// From the edge to the glass, between the glass and the deck; heights of both as drawn.
// The same numbers place the glass and the deck in remote-shell-ny27.css.
const FRAME = { side: 164, top: 264, gap: 89, bottom: 133, glass: 739, deck: 209 };
// A phone on its side is too low for the lower panel: the chassis ends with the bezel of the
// glass, and the panel stands inside, on the right.
const LOW = { cut: 1130, bottom: 49 };
const SHEET = { width: 256, height: 370 };                          // the smallest glass a contest needs

// The remote for a window of w × h. Everything but `scale` is in the units of the interface:
// `unit` is one pixel of the drawing, `deck` is the height of the lower panel.
// notch: what the camera takes from each side of a phone on its side.
export function remoteLayout(w, h, notch = 0) {
  if (w > h && h <= 520) {
    const unit = h / 1900;
    const width = w - 2 * notch;
    const scale = Math.min((width - 2 * FRAME.side * unit) / 590, (h - (FRAME.top + LOW.bottom) * unit) / 320);
    return { onSide: true, wide: true, scale, width: width / scale, height: h / scale, unit: unit / scale, deck: 0 };
  }
  // The split test can be several times taller than its player column.
  h = Math.min(h, w * (EDGE.bottom - EDGE.top) / (EDGE.right - EDGE.left));
  const wide = w > h * 1.15;
  const unit = wide ? h / 1700 : Math.min(w / 1200, h / 1900);
  const width = wide ? Math.min(w, h * 1.65) : w;
  const deck = wide ? 72 : 104;
  const scale = Math.min(Math.max(1, Math.min(w, h) / 700),
    (width - 2 * FRAME.side * unit) / SHEET.width,
    (h - (FRAME.top + FRAME.gap + FRAME.bottom) * unit) / (SHEET.height + deck));
  return { onSide: false, wide, scale, width: width / scale, height: h / scale, unit: unit / scale, deck };
}

// Where a row may grow: [from, to, how much one repeat may be stretched].
const ROWS = [
  { y: [78, 205], seams: [[205, 356, 1], [544, 695, 1]] },          // snow on the upper beam
  { y: [205, 365], seams: [[226, 300, 1.6], [600, 674, 1.6]] },     // the top of the screen's bezel
  { y: [365, 656], seams: [[200, 700, 99]] },
  { y: [656, 709], seams: [[200, 700, 99]], grow: 'glass' },       // one notch of the grips
  { y: [709, 1040], seams: [[200, 700, 99]] },
  { y: [1040, 1130], seams: [[236, 300, 1.6], [600, 664, 1.6]] },   // the bottom of the bezel
  { y: [1130, 1150], seams: [[236, 300, 1.6], [600, 664, 1.6]] },
  { y: [1150, 1205], seams: [[330, 560, 99]] },
  { y: [1205, 1245], seams: [[330, 560, 99]], grow: 'deck' },
  { y: [1245, 1310], seams: [[330, 560, 99]] },
  { y: [1310, 1512], seams: [[308, 334, 3], [562, 578, 3]] },
];

// Splits one axis: pieces of the drawing and the place of each. A growing piece is
// repeated an odd number of times, every second one mirrored, so its ends always meet.
function spread(parts) {
  const out = [];
  let at = 0;
  for (const { from, to, size, stretch } of parts) {
    const n = stretch ? Math.max(1, 2 * Math.round((size / (to - from) / stretch - 1) / 2) + 1) : 1;
    for (let i = 0; i < n; i++) out.push({ from, to, at: at + size * i / n, end: at + size * (i + 1) / n, flip: i % 2 === 1 });
    at += size;
  }
  return out;
}

// width, height, deck: the wanted sizes in pixels of the drawing. No deck: the chassis is cut under the glass.
export function chassisPieces({ width, height, deck }) {
  const glass = height - FRAME.top - (deck ? FRAME.gap + deck + FRAME.bottom : LOW.bottom);
  const grown = { glass: glass - FRAME.glass, deck: deck - FRAME.deck };
  const rows = spread(ROWS.filter(row => deck || row.y[1] <= LOW.cut).map(row => {
    const [from, to] = row.y;
    const extra = grown[row.grow] || 0;
    return { from, to, size: Math.max(4, to - from + extra), stretch: row.grow === 'glass' ? 1.2 : row.grow && 99 };
  }));
  return rows.flatMap(row => {
    const { seams } = ROWS.find(r => r.y[0] === row.from);
    const extra = (width - (EDGE.right - EDGE.left)) / seams.length;
    const parts = [];
    let x = EDGE.left;
    for (const [from, to, stretch] of seams) {
      parts.push({ from: x, to: from, size: from - x }, { from, to, size: Math.max(1, to - from + extra), stretch });
      x = to;
    }
    parts.push({ from: x, to: EDGE.right, size: EDGE.right - x });
    return spread(parts).map(col => ({ row, col }));
  });
}

// The plug of the cable, cut off by the rectangular opening of the foreground pictures.
const PLUG = 'M644 1397 L659 1375 Q657 1368 665 1361 Q690 1337 724 1316 L736 1309 Q751 1312 756 1341 L695 1397 L679 1398 L669 1411 Z';

// images: the chassis, then what lies over the glass and the buttons.
export async function loadChassis([shell, ...overlays]) {
  await Promise.all([shell, ...overlays].map(img => img.decode()));
  const front = Object.assign(document.createElement('canvas'), { width: 900, height: 1600 });
  const ctx = front.getContext('2d');
  for (const img of overlays) ctx.drawImage(img, 0, 0);
  ctx.clip(new Path2D(PLUG));
  ctx.drawImage(shell, 0, 0);
  return { back: shell, front };
}

export function drawChassis(canvas, source, { width, height, deck, unit, scale }) {
  const size = scale * Math.min(2, window.devicePixelRatio || 1);
  canvas.width = Math.round(width * size);
  canvas.height = Math.round(height * size);
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  for (const { row, col } of chassisPieces({ width: width / unit, height: height / unit, deck: deck / unit })) {
    const [x, y, right, bottom] = [col.at, row.at, col.end, row.end].map(v => Math.round(v * unit * size));
    if (right <= x || bottom <= y) continue;
    ctx.setTransform(col.flip ? -1 : 1, 0, 0, row.flip ? -1 : 1, col.flip ? right : x, row.flip ? bottom : y);
    ctx.drawImage(source, col.from, row.from, col.to - col.from, row.to - row.from, 0, 0, right - x, bottom - y);
  }
}
