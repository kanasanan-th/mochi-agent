import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { pathToFileURL } from 'url';

const ROOT = path.resolve(__dirname, '../..');
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

interface IcoModule {
  buildIco(images: { size: number; png: Buffer }[]): Buffer;
}
const loadIco = async (): Promise<IcoModule> =>
  (await import(pathToFileURL(path.join(ROOT, 'scripts/icon/ico.mjs')).href)) as IcoModule;

/* width and height from a PNG's IHDR chunk */
const pngSize = (png: Buffer): [number, number] => [png.readUInt32BE(16), png.readUInt32BE(20)];

test('[happy] build/icon.png is a 512x512 PNG', () => {
  const png = fs.readFileSync(path.join(ROOT, 'build/icon.png'));
  assert.ok(png.subarray(0, 8).equals(PNG_SIGNATURE));
  assert.deepEqual(pngSize(png), [512, 512]);
});

test('[happy] build/icon.ico holds every size 16-256 as a real PNG of that size', () => {
  const ico = fs.readFileSync(path.join(ROOT, 'build/icon.ico'));
  assert.equal(ico.readUInt16LE(0), 0);
  assert.equal(ico.readUInt16LE(2), 1, 'type 1 = icon');
  const count = ico.readUInt16LE(4);
  const sizes: number[] = [];
  for (let i = 0; i < count; i++) {
    const at = 6 + i * 16;
    const declared = ico.readUInt8(at) || 256;
    const length = ico.readUInt32LE(at + 8);
    const offset = ico.readUInt32LE(at + 12);
    const png = ico.subarray(offset, offset + length);
    assert.ok(png.subarray(0, 8).equals(PNG_SIGNATURE), `image ${i} is a PNG`);
    assert.deepEqual(pngSize(png), [declared, declared]);
    sizes.push(declared);
  }
  assert.deepEqual(sizes, [16, 24, 32, 48, 64, 128, 256]);
});

test('[edge] the .ico writer lays out header, directory and images without gaps', async () => {
  const { buildIco } = await loadIco();
  const a = Buffer.concat([PNG_SIGNATURE, Buffer.alloc(8)]);
  const b = Buffer.concat([PNG_SIGNATURE, Buffer.alloc(20)]);
  const ico = buildIco([
    { size: 16, png: a },
    { size: 256, png: b }
  ]);
  assert.equal(ico.length, 6 + 2 * 16 + a.length + b.length);
  assert.equal(ico.readUInt8(6), 16);
  assert.equal(ico.readUInt8(6 + 16), 0, '256 is written as 0');
  assert.equal(ico.readUInt32LE(6 + 12), 6 + 32);
  assert.equal(ico.readUInt32LE(6 + 16 + 12), 6 + 32 + a.length);
});

test('[edge] the empty list still gives a valid header', async () => {
  const { buildIco } = await loadIco();
  assert.equal(buildIco([]).length, 6);
});

test('[happy] the window, the tray and the installer all use the icon files', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')) as {
    build: { win: { icon: string }; files: string[] };
  };
  assert.equal(pkg.build.win.icon, 'build/icon.ico');
  assert.ok(pkg.build.files.includes('build/icon.png'), 'the png ships inside the app for the window and tray');
  assert.ok(fs.existsSync(path.join(ROOT, pkg.build.win.icon)));
  const win = fs.readFileSync(path.join(ROOT, 'src/main/services/window/create-window.ts'), 'utf8');
  const tray = fs.readFileSync(path.join(ROOT, 'src/main/services/window/tray.ts'), 'utf8');
  assert.match(win, /icon: appIcon\(\)/);
  assert.match(tray, /appIcon\(/);
});
