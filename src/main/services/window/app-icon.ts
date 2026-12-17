import { app, nativeImage, type NativeImage } from 'electron';
import fs from 'fs';
import path from 'path';

/* The app icon (build/icon.png, made by scripts/make-icons.mjs). It is a file next to package.json both in development
   and inside the packaged app, so one path works for the window, the tray and the installer. */
export const ICON_FILE = path.join('build', 'icon.png');

export function appIconPath(root: string = app.getAppPath()): string | null {
  try {
    const file = path.join(root, ICON_FILE);
    return fs.statSync(file).isFile() ? file : null;
  } catch {
    return null;
  }
}

/* The icon at the given size, or undefined when the file is missing or unreadable (Electron's own icon is used). */
export function appIcon(size?: number): NativeImage | undefined {
  const file = appIconPath();
  if (!file) return undefined;
  const image = nativeImage.createFromPath(file);
  if (image.isEmpty()) return undefined;
  return size ? image.resize({ width: size, height: size, quality: 'best' }) : image;
}
