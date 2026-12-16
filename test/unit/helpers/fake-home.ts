import fs from 'fs';
import os from 'os';
import path from 'path';

/* Importing this module points HOME at a throw-away folder. It must be imported before any module that reads
   the user's home folder at load time (imports run in order, so list it first). */
export const home = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-home-'));
process.env.HOME = home;
process.env.USERPROFILE = home;
