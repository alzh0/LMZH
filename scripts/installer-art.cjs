// Draws the installer's two pictures in LMZH's own look (dark #1a1a1c, violet #818cf8, the LZ ribbon,
// the app's Inter font): the header shown on the installer's pages (build/installerHeader.bmp) and the
// side picture of its welcome and finish pages (build/installerSidebar.bmp). They are drawn at twice
// the size Windows shows them at 100%, so they stay sharp when Windows scales the installer up.
// Run:  node_modules\electron\dist\electron.exe scripts/installer-art.cjs   (scripts/installer.cjs runs it)
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {}); // one picture's window closing must not end the run
const root = path.join(__dirname, '..');
const font = (f) => `url("${path.join(root, 'src', 'fonts', f).replace(/\\/g, '/')}")`;
const LOGO = (size, width) => `<svg width="${size}" height="${size}" viewBox="-32 -33 64 64"><g fill="none" stroke="#818cf8" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"><path d="M-26 -28V26H26"/><path d="M-10 -28H24L-6 14"/></g></svg>`;
const BASE = `
  @font-face { font-family: "LMZH Inter"; src: ${font('Inter-Variable.ttf')}; font-weight: 100 900; }
  @font-face { font-family: "LMZH DM Sans"; src: ${font('DMSans-Variable.ttf')}; font-weight: 100 1000; }
  html, body { margin: 0; padding: 0; overflow: hidden; }
  body { background: #1a1a1c; color: #ece9e4; font-family: "LMZH Inter", "Segoe UI", sans-serif; -webkit-font-smoothing: antialiased; }`;

// The header: 150 x 57 at 100% (drawn 300 x 114).
const HEADER = `<!doctype html><html><head><style>${BASE}
  body { width: 300px; height: 114px; display: flex; align-items: center; justify-content: center; gap: 16px; }
  .word { font: 650 34px/1 "LMZH DM Sans", "LMZH Inter", sans-serif; letter-spacing: .05em; }
</style></head><body>${LOGO(54, 8)}<div class="word">LMZH</div></body></html>`;

// The side picture: 164 x 314 at 100% (drawn 328 x 628).
const SIDEBAR = `<!doctype html><html><head><style>${BASE}
  body { width: 328px; height: 628px; position: relative;
    background: radial-gradient(120% 70% at 20% 0%, #2a2a45 0%, #1a1a1c 62%); }
  .mark { position: absolute; left: 40px; top: 72px; }
  .name { position: absolute; left: 40px; top: 196px; right: 30px; }
  .small { font: 500 21px/1.2 "LMZH Inter", sans-serif; color: #b8b4ad; letter-spacing: .01em; }
  .big { font: 700 58px/1.05 "LMZH DM Sans", "LMZH Inter", sans-serif; letter-spacing: .04em; margin-top: 6px; }
  .rule { width: 56px; height: 5px; border-radius: 3px; background: #818cf8; margin: 26px 0 22px; }
  .tag { font: 500 22px/1.45 "LMZH Inter", sans-serif; color: #cfcac2; }
  .foot { position: absolute; left: 40px; bottom: 40px; font: 500 17px/1.4 "LMZH Inter", sans-serif; color: #8d8982; }
</style></head><body>
  <div class="mark">${LOGO(92, 8)}</div>
  <div class="name"><div class="small">LM Manager</div><div class="big">LMZH</div><div class="rule"></div>
    <div class="tag">Local AI on your PC.<br>Offline by default.</div></div>
  <div class="foot">Your models and chats<br>stay on this PC.</div>
</body></html>`;

/** A 24-bit Windows bitmap (bottom-up rows, each padded to 4 bytes) from BGRA pixels. */
function bmp(bgra, w, h) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * h);
  out.write('BM', 0); out.writeUInt32LE(out.length, 2); out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14); out.writeInt32LE(w, 18); out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26); out.writeUInt16LE(24, 28); out.writeUInt32LE(row * h, 34);
  out.writeInt32LE(2835, 38); out.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y++) {
    const dst = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x++) {
      const s = (y * w + x) * 4;
      out[dst + x * 3] = bgra[s]; out[dst + x * 3 + 1] = bgra[s + 1]; out[dst + x * 3 + 2] = bgra[s + 2];
    }
  }
  return out;
}

async function draw(html, w, h, file) {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'lmzh-installer-art-'));
  const tmp = path.join(tmpDir, `${path.basename(file, ".bmp")}.html`);
  fs.writeFileSync(tmp, html);
  const win = new BrowserWindow({ show: false, width: w, height: h, useContentSize: true, frame: false,
    webPreferences: { offscreen: true, sandbox: true, contextIsolation: true } });
  await win.loadFile(tmp);
  await win.webContents.executeJavaScript('document.fonts.ready.then(() => true)');
  await new Promise((r) => setTimeout(r, 300));
  const img = await win.webContents.capturePage({ x: 0, y: 0, width: w, height: h });
  const size = img.getSize();
  fs.writeFileSync(file, bmp(img.toBitmap(), size.width, size.height));
  fs.writeFileSync(file.replace(/\.bmp$/, '.png'), img.toPNG()); // to look at; not used by the installer
  win.destroy();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  return `${path.basename(file)} ${size.width}x${size.height}`;
}

app.whenReady().then(async () => {
  try {
    const out = path.join(root, 'build');
    console.log(await draw(HEADER, 300, 114, path.join(out, 'installerHeader.bmp')));
    console.log(await draw(SIDEBAR, 328, 628, path.join(out, 'installerSidebar.bmp')));
    app.exit(0);
  } catch (e) { console.error(e); app.exit(1); }
});
