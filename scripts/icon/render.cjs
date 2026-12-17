/* Run by Electron (see scripts/make-icons.mjs): draws scripts/icon/mochi.svg at each size and writes the files. */
const { app, BrowserWindow } = require('electron');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { pathToFileURL } = require('node:url');

const root = path.resolve(__dirname, '../..');
const svg = fs.readFileSync(path.join(__dirname, 'mochi.svg'), 'utf8');
const ICO_SIZES = [16, 24, 32, 48, 64, 128, 256];
const PNG_SIZE = 512;

app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  try {
    const { buildIco } = await import(pathToFileURL(path.join(__dirname, 'ico.mjs')).href);
    /* One window for every size: a window per size fails to load after the first is destroyed. */
    const win = new BrowserWindow({
      width: 512,
      height: 512,
      show: false,
      frame: false,
      transparent: true,
      useContentSize: true,
      webPreferences: { offscreen: true }
    });
    const render = async (size) => {
      win.setContentSize(size, size);
      const html = `<style>html,body{margin:0;background:transparent;overflow:hidden}svg{display:block;width:${size}px;height:${size}px}</style>${svg}`;
      const file = path.join(os.tmpdir(), `mochi-icon-${process.pid}-${size}.html`);
      fs.writeFileSync(file, html);
      await win.loadFile(file);
      fs.rmSync(file, { force: true });
      await new Promise((r) => setTimeout(r, 300));
      const image = await win.webContents.capturePage({ x: 0, y: 0, width: size, height: size });
      return image.resize({ width: size, height: size }).toPNG();
    };
    const images = [];
    for (const size of ICO_SIZES) images.push({ size, png: await render(size) });
    fs.mkdirSync(path.join(root, 'build'), { recursive: true });
    fs.writeFileSync(path.join(root, 'build/icon.png'), await render(PNG_SIZE));
    fs.writeFileSync(path.join(root, 'build/icon.ico'), buildIco(images));
    process.stdout.write(`wrote build/icon.png and build/icon.ico (${ICO_SIZES.join(', ')})\n`);
    app.exit(0);
  } catch (err) {
    process.stderr.write(`${err && err.stack ? err.stack : err}\n`);
    app.exit(1);
  }
});
