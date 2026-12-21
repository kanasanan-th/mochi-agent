/* Images given to Mochi as context (screenshots, pasted pictures). Pure file
   helpers live here so they can be tested without Electron. */
import fs from 'fs';
import path from 'path';
import type { ImageExtension, SaveImageOptions, SavedImage } from '../types/capture.types';

const MAX_IMAGE_BYTES = 15 * 1024 * 1024;

// The real type comes from the bytes, never from a name or MIME type the page sent.
function sniffImageType(buf: Buffer | null | undefined): ImageExtension | null {
  if (!buf || buf.length < 12) return null;
  if (buf[0] === 0x89 && buf.toString('latin1', 1, 4) === 'PNG') return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpg';
  if (buf.toString('latin1', 0, 4) === 'GIF8') return 'gif';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (buf[0] === 0x42 && buf[1] === 0x4d) return 'bmp';
  return null;
}

// Saves image bytes into `dir` under a fresh name. Returns { path, name, size }.
function saveImage(
  dir: string,
  data: Buffer | Uint8Array | number[] | null | undefined,
  { prefix = 'image', now = Date.now() }: SaveImageOptions = {}
): SavedImage {
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || []);
  if (!buf.length) throw new Error('Empty image');
  if (buf.length > MAX_IMAGE_BYTES) throw new Error('Image is larger than 15 MB');
  const ext = sniffImageType(buf);
  if (!ext) throw new Error('Not a supported image');
  fs.mkdirSync(dir, { recursive: true });
  const safe =
    String(prefix)
      .replace(/[^a-z0-9_-]/gi, '')
      .slice(0, 20) || 'image';
  let name = `${safe}-${now}.${ext}`;
  for (let i = 1; fs.existsSync(path.join(dir, name)); i++) name = `${safe}-${now}-${i}.${ext}`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, buf);
  return { path: file, name, size: buf.length };
}

const MAX_TEXT_BYTES = 200 * 1024;

/* Page text from the Built-in Browser, saved as a .txt attachment (the prompt embeds it as data). The name is
   always generated here, never taken from the page. */
function saveTextFile(
  dir: string,
  text: unknown,
  { prefix = 'page', now = Date.now() }: SaveImageOptions = {}
): SavedImage {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Empty text');
  const buf = Buffer.from(text.slice(0, MAX_TEXT_BYTES), 'utf8').subarray(0, MAX_TEXT_BYTES);
  fs.mkdirSync(dir, { recursive: true });
  const safe =
    String(prefix)
      .replace(/[^a-z0-9_-]/gi, '')
      .slice(0, 20) || 'page';
  let name = `${safe}-${now}.txt`;
  for (let i = 1; fs.existsSync(path.join(dir, name)); i++) name = `${safe}-${now}-${i}.txt`;
  const file = path.join(dir, name);
  fs.writeFileSync(file, buf);
  return { path: file, name, size: buf.length };
}

// Screenshots are throw-away context: delete old ones.
function pruneOldImages(dir: string, maxAgeMs = 24 * 3600 * 1000, now = Date.now()): number {
  let removed = 0;
  let names: string[] = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return 0;
  }
  for (const n of names) {
    const f = path.join(dir, n);
    try {
      const st = fs.statSync(f);
      if (st.isFile() && now - st.mtimeMs > maxAgeMs) {
        fs.unlinkSync(f);
        removed++;
      }
    } catch {
      /* ignore */
    }
  }
  return removed;
}

export { MAX_IMAGE_BYTES, MAX_TEXT_BYTES, sniffImageType, saveImage, saveTextFile, pruneOldImages };
