// the app icon (logo B, the LZ ribbon) is drawn in code; check its shape at the sizes used.
const test = require('node:test');
const assert = require('node:assert');
const { iconPixels } = require('../electron/icon.cjs');

const px = (buf, n, x, y) => { const i = (y * n + x) * 4; return { b: buf[i], g: buf[i + 1], r: buf[i + 2], a: buf[i + 3] }; };

for (const n of [16, 32, 256]) {
  test(`icon ${n}px: clear corners, violet tile, light ribbon`, () => {
    const buf = iconPixels(n);
    assert.equal(buf.length, n * n * 4);
    assert.equal(px(buf, n, 0, 0).a, 0, 'top-left corner is see-through');
    assert.equal(px(buf, n, n - 1, n - 1).a, 0, 'bottom-right corner is see-through');
    const edge = px(buf, n, Math.round(n * 0.92), Math.round(n * 0.5));
    assert.deepEqual([edge.r, edge.g, edge.b, edge.a], [0x81, 0x8c, 0xf8, 255], 'right edge is plain violet');
    // The L's upright: left of centre, mid height.
    const k = 0.6 / 58;
    const ux = Math.floor((0.5 - 26 * k) * n), vy = Math.floor(0.5 * n);
    const ink = px(buf, n, ux, vy);
    assert.ok(ink.r > 0xe0 && ink.g > 0xc0 && ink.a === 255, `the L is light at ${ux},${vy}`);
  });
}
