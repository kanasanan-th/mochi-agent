import fs from 'fs';
import path from 'path';
import { nativeImage } from 'electron';
import { isImagePath } from '../services/cli-runner.service';
import * as capture from '../services/capture.service';

export interface DescribedFile {
  path: string;
  name: string;
  size: number;
  thumb?: string;
}

/* Files given to the agent as context: at most 20, regular files only. */
export function describeFiles(paths: unknown): DescribedFile[] {
  const out: DescribedFile[] = [];
  for (const p of (Array.isArray(paths) ? paths : []).slice(0, 20)) {
    try {
      if (typeof p !== 'string') continue;
      const st = fs.statSync(p);
      if (!st.isFile()) continue;
      const d: DescribedFile = { path: path.resolve(p), name: path.basename(p), size: st.size };
      if (isImagePath(p) && st.size <= capture.MAX_IMAGE_BYTES) {
        const img = nativeImage.createFromPath(d.path);
        if (!img.isEmpty()) d.thumb = img.resize({ height: 44 }).toDataURL();
      }
      out.push(d);
    } catch {
      /* unreadable: skipped */
    }
  }
  return out;
}
