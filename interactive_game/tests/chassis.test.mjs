// The remote in a window of any shape: the chassis is cut from one drawing.
import test from 'node:test';
import assert from 'node:assert/strict';
import { chassisPieces, remoteLayout } from '../shared/chassis.mjs';

const PHONES = [[375, 553], [375, 629], [393, 659], [440, 763], [360, 560], [360, 680], [412, 785], [320, 568]];
const LAPTOPS = [[1280, 600], [1280, 720], [1440, 790], [1920, 970], [1024, 698]];
const OTHERS = [[768, 954], [700, 800], [960, 900]];
const SIDEWAYS = [[667, 325], [852, 343, 59], [863, 330], [740, 300], [956, 380, 62]];   // the third number is the notch
const WINDOWS = [...PHONES, ...LAPTOPS, ...OTHERS];
const ALL = [...WINDOWS, ...SIDEWAYS];
const near = (a, b, why) => assert.ok(Math.abs(a - b) < 1e-6, `${why}: ${a} и ${b}`);

// The glass between the edges of the frame, in the units of the interface.
const glass = l => ({ width: l.width - 2 * 164 * l.unit, height: l.height - (264 + 89 + 133) * l.unit - l.deck });
const drawn = l => chassisPieces({ width: l.width / l.unit, height: l.height / l.unit, deck: l.deck / l.unit });

test('кусочки рисунка закрывают весь пульт без щелей, соседние сходятся по рисунку', () => {
  for (const [w, h, notch] of ALL) {
    const l = remoteLayout(w, h, notch);
    const rows = Map.groupBy(drawn(l), p => p.row.at);
    let y = 0;
    let end = 78;
    for (const [at, pieces] of [...rows].sort((a, b) => a[0] - b[0])) {
      const { row } = pieces[0];
      near(at, y, `${w}×${h}, ряд`);
      assert.equal(row.flip ? row.to : row.from, end);
      end = row.flip ? row.from : row.to;
      y = row.end;
      let x = 0;
      let edge = 30;
      for (const { col } of pieces) {
        near(col.at, x, `${w}×${h}, кусок`);
        assert.equal(col.flip ? col.to : col.from, edge);
        edge = col.flip ? col.from : col.to;
        x = col.end;
      }
      near(x, l.width / l.unit, 'ширина');
      assert.equal(edge, 870);
    }
    near(y, l.height / l.unit, 'высота');
    assert.equal(end, l.onSide ? 1130 : 1512);
  }
});

test('короны, лампочки, разъёмы и углы не растягиваются ни на одном экране', () => {
  const DETAILS = { корона: [450, 130], 'корона экрана': [450, 290], 'красная лампа': [195, 278], 'зелёная лампа': [840, 330], 'синяя лампа': [47, 445],
    насечки: [120, 940], кабель: [130, 1010], штекер: [710, 1340], гнездо: [255, 1420], угол: [110, 1400], пластина: [450, 1450] };
  for (const [w, h] of WINDOWS) {
    const pieces = drawn(remoteLayout(w, h));
    for (const [name, [x, y]] of Object.entries(DETAILS)) {
      const found = pieces.filter(({ row, col }) => col.from <= x && x < col.to && row.from <= y && y < row.to);
      assert.equal(found.length, 1, `${name} на ${w}×${h}`);
      near(found[0].col.end - found[0].col.at, found[0].col.to - found[0].col.from, name);
      near(found[0].row.end - found[0].row.at, found[0].row.to - found[0].row.from, name);
    }
  }
});

test('пульт остаётся вертикальным и целиком помещается в окно с учётом выреза камеры', () => {
  for (const [w, h, notch = 0] of [...ALL, [1376, 914], [402, 1233], [320, 960], [520, 1200]]) {
    const l = remoteLayout(w, h, notch);
    assert.ok(!l.wide && !l.onSide);
    assert.equal(l.width, 420);
    assert.equal(l.height, 717);
    near(l.scale, Math.min((w - 2 * notch) / 420, h / 717), 'масштаб');
    near(glass(l).width, 256, 'ширина стекла');
    near(glass(l).height, 369.5, 'высота стекла');
  }
});
