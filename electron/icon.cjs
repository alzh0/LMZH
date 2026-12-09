// The app icon (the "LZ ribbon"): one light line drawing an L
// and a Z that share the bottom stroke, on a rounded violet tile (#818CF8, the accent). Drawn in code, so there are no
// image files to keep in step; the installer writes the .ico from these pixels.

// The ribbon in drawing units (centre near 0,-1).
const STROKES = [
  [[-26, -28], [-26, 26], [26, 26]], // L, its foot is also the Z's bottom
  [[-10, -28], [24, -28], [-6, 14]], // Z: top bar and diagonal
];
const TILE = [0x81, 0x8c, 0xf8]; // violet #818CF8
const RIBBON = [0xff, 0xff, 0xff];

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax, dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  const x = ax + t * dx - px, y = ay + t * dy - py;
  return Math.sqrt(x * x + y * y);
}

function inTile(u, v, r) {
  const cx = Math.min(Math.max(u, r), 1 - r), cy = Math.min(Math.max(v, r), 1 - r);
  return (u - cx) ** 2 + (v - cy) ** 2 <= r * r;
}

function onRibbon(u, v, k, half) {
  // Back to drawing units: the ribbon fills about 60% of the tile.
  const px = (u - 0.5) / k, py = (v - 0.5) / k - 1;
  for (const line of STROKES) {
    for (let i = 1; i < line.length; i++) {
      if (segDist(px, py, line[i - 1][0], line[i - 1][1], line[i][0], line[i][1]) <= half) return true;
    }
  }
  return false;
}

/**
 * The icon's pixels at n x n, as premultiplied BGRA (what nativeImage.createFromBitmap takes on
 * Windows), smoothed with 4 x 4 samples per pixel.
 */
function iconPixels(n) {
  const buf = Buffer.alloc(n * n * 4);
  const k = 0.6 / 58;
  const half = n <= 32 ? 5.5 : 4.5; // a little bolder when tiny (tray, taskbar)
  const S = 4;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let tile = 0, ink = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          const u = (x + (sx + 0.5) / S) / n, v = (y + (sy + 0.5) / S) / n;
          if (!inTile(u, v, 0.22)) continue;
          tile++;
          if (onRibbon(u, v, k, half)) ink++;
        }
      }
      if (!tile) continue;
      const a = tile / (S * S), mix = ink / tile;
      const c = TILE.map((v, j) => v + (RIBBON[j] - v) * mix);
      const i = (y * n + x) * 4;
      buf[i] = Math.round(c[2] * a); buf[i + 1] = Math.round(c[1] * a); buf[i + 2] = Math.round(c[0] * a);
      buf[i + 3] = Math.round(255 * a);
    }
  }
  return buf;
}

/** The icon as an Electron image (main process only). */
function appIcon(n = 256) {
  const { nativeImage } = require('electron');
  return nativeImage.createFromBitmap(iconPixels(n), { width: n, height: n });
}

module.exports = { iconPixels, appIcon };
