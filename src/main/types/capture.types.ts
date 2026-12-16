export type ImageExtension = 'png' | 'jpg' | 'gif' | 'webp' | 'bmp';

export interface SaveImageOptions {
  prefix?: string;
  now?: number;
}

export interface SavedImage {
  path: string;
  name: string;
  size: number;
}
