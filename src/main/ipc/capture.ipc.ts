import path from 'path';
import { app, clipboard, desktopCapturer, dialog, ipcMain, nativeImage, screen, type NativeImage } from 'electron';
import * as capture from '../services/capture.service';
import { describeFiles } from '../utils/attachments';
import { getLiveWindow, setCaptureForHotkey } from '../services/window.service';
import { errorMessage } from '../validation/ipc-input';
import type { SavedImage } from '../types/capture.types';

/* Files, screenshots and pasted pictures given to the agent as context. */
export function registerCaptureIpc(): void {
  ipcMain.handle('files:pick', async () => {
    const options = { title: 'Add files', properties: ['openFile' as const, 'multiSelections' as const] };
    const win = getLiveWindow();
    const res = win ? await dialog.showOpenDialog(win, options) : await dialog.showOpenDialog(options);
    return res.canceled ? [] : describeFiles(res.filePaths);
  });
  ipcMain.handle('files:describe', (_event, paths: unknown) => describeFiles(paths));

  const shotsDir = (): string => path.join(app.getPath('temp'), 'mochi-shots');
  capture.pruneOldImages(shotsDir());

  // The display Mochi is on, captured without Mochi in the picture.
  const captureScreen = async (): Promise<SavedImage> => {
    const win = getLiveWindow();
    const display = win ? screen.getDisplayMatching(win.getBounds()) : screen.getPrimaryDisplay();
    const wasShown = Boolean(win?.isVisible());
    if (win && wasShown) {
      win.setOpacity(0);
      await new Promise((r) => setTimeout(r, 180));
    }
    try {
      const size = {
        width: Math.round(display.size.width * display.scaleFactor),
        height: Math.round(display.size.height * display.scaleFactor)
      };
      const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
      const src = sources.find((s) => String(s.display_id) === String(display.id)) || sources[0];
      if (!src || src.thumbnail.isEmpty()) throw new Error('Could not capture the screen');
      let img = src.thumbnail;
      const { width } = img.getSize();
      if (width > 2200) img = img.resize({ width: 2200 }); // keep it light for the model
      return capture.saveImage(shotsDir(), img.toPNG(), { prefix: 'screen' });
    } finally {
      if (win && wasShown) win.setOpacity(1);
    }
  };

  const captureAttached = async () => {
    try {
      return { files: describeFiles([(await captureScreen()).path]) };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  };

  setCaptureForHotkey(captureAttached);

  ipcMain.handle('capture:screen', () => captureAttached());

  /* Electron 45 has no synchronous clipboard.readImage in the main process: read the items and decode the image. */
  const readClipboardImage = async (): Promise<NativeImage | null> => {
    for (const item of await clipboard.read()) {
      const type = item.types.find((t) => t.startsWith('image/'));
      if (!type) continue;
      const blob = await item.getType(type);
      if (!(blob instanceof Blob)) continue;
      const img = nativeImage.createFromBuffer(Buffer.from(await blob.arrayBuffer()));
      if (!img.isEmpty()) return img;
    }
    return null;
  };

  ipcMain.handle('capture:clipboard', async () => {
    let img: NativeImage | null = null;
    try {
      img = await readClipboardImage();
    } catch {
      /* treated as no image */
    }
    if (!img) return { error: 'No image on the clipboard' };
    try {
      return { files: describeFiles([capture.saveImage(shotsDir(), img.toPNG(), { prefix: 'clip' }).path]) };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });

  ipcMain.handle('capture:save-text', (_event, text: unknown) => {
    try {
      if (typeof text !== 'string') return { error: 'Invalid text' };
      return { files: describeFiles([capture.saveTextFile(shotsDir(), text, { prefix: 'page' }).path]) };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });

  // An image pasted into the chat box arrives as bytes.
  ipcMain.handle('capture:save-image', (_event, bytes: unknown) => {
    try {
      if (!(bytes instanceof Uint8Array || bytes instanceof ArrayBuffer || Array.isArray(bytes))) {
        return { error: 'Invalid image data' };
      }
      return {
        files: describeFiles([
          capture.saveImage(shotsDir(), Buffer.from(bytes as Uint8Array), { prefix: 'paste' }).path
        ])
      };
    } catch (err) {
      return { error: errorMessage(err) };
    }
  });
}
