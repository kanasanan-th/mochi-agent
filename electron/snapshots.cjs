// Before/after snapshots of a project folder, so the app can list what an
// agent changed, show the diff and put files back.
//
// Snapshots live in a private git object store under the app's data folder,
// one per project. The project itself is never touched: it does not need to
// be a git repository, and its own .git (if any) is left alone. A snapshot is
// a git tree written from a throw-away index, so it includes untracked files
// and honours the project's .gitignore.
const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

const EXCLUDES = [
  'node_modules/',
  'dist/',
  'build/',
  'out/',
  'target/',
  'coverage/',
  'venv/',
  '.venv/',
  '__pycache__/',
  'vendor/',
  '.git/',
  '.next/',
  '.cache/',
  '*.sqlite',
  '*.log'
];
// Files bigger than this are left out of snapshots (binaries, data dumps).
const MAX_FILE_BYTES = 2 * 1024 * 1024;

let baseDir = null;
let gitAvailable = null;

function init(dataDir) {
  baseDir = path.join(dataDir, 'snapshots');
  fs.mkdirSync(baseDir, { recursive: true });
}

function run(args, { gitDir, workTree, env = {}, input = null, encoding = 'utf8', timeout = 60000 } = {}) {
  return new Promise((resolve, reject) => {
    const full = [
      '-c',
      'core.autocrlf=false',
      '-c',
      'core.safecrlf=false',
      '-c',
      'core.quotepath=false',
      '-c',
      'core.longpaths=true',
      ...(gitDir ? ['--git-dir', gitDir] : []),
      ...(workTree ? ['--work-tree', workTree] : []),
      ...args
    ];
    const child = execFile(
      'git',
      full,
      {
        cwd: workTree || baseDir || undefined,
        env: { ...process.env, GIT_TERMINAL_PROMPT: '0', ...env },
        encoding: encoding === 'buffer' ? 'buffer' : 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout,
        windowsHide: true
      },
      (err, stdout, stderr) => {
        if (err) {
          err.message = `git ${args[0]} failed: ${String(stderr || err.message)
            .trim()
            .slice(0, 300)}`;
          reject(err);
        } else {
          resolve(stdout);
        }
      }
    );
    if (input !== null) child.stdin.end(input);
  });
}

async function isAvailable() {
  if (gitAvailable !== null) return gitAvailable;
  try {
    await run(['--version']);
    gitAvailable = true;
  } catch {
    gitAvailable = false;
  }
  return gitAvailable;
}

function storeFor(root) {
  const id = crypto.createHash('sha1').update(path.resolve(root).toLowerCase()).digest('hex').slice(0, 16);
  return path.join(baseDir, id);
}

async function ensureStore(root) {
  const gitDir = storeFor(root);
  if (!fs.existsSync(path.join(gitDir, 'HEAD'))) {
    fs.mkdirSync(gitDir, { recursive: true });
    await run(['init', '--quiet', '--bare', gitDir]);
    fs.writeFileSync(path.join(gitDir, 'project-path.txt'), path.resolve(root));
  }
  fs.mkdirSync(path.join(gitDir, 'info'), { recursive: true });
  fs.writeFileSync(path.join(gitDir, 'info', 'exclude'), `${EXCLUDES.join('\n')}\n`);
  return gitDir;
}

// Normalised pathspec for a scope ('' = whole project).
function spec(scope) {
  return scope ? scope.replace(/\\/g, '/').replace(/\/+$/, '') : '.';
}

// Writes the current state of <root>/<scope> as a tree and returns its id.
async function snapshot(root, scope = '') {
  const gitDir = await ensureStore(root);
  const index = path.join(gitDir, `index-${process.pid}-${Date.now()}`);
  const env = { GIT_INDEX_FILE: index };
  try {
    await run(['add', '--all', '--', spec(scope)], {
      gitDir,
      workTree: root,
      env,
      timeout: 120000
    }).catch(async (err) => {
      // An empty scope folder has nothing to add; that is still a valid snapshot.
      if (!/did not match any files/i.test(err.message)) throw err;
    });
    const large = await dropLargeFiles(gitDir, root, env);
    const tree = (await run(['write-tree'], { gitDir, workTree: root, env })).trim();
    // Remember which files were too big to keep: they existed, but cannot be
    // shown or restored, and must never be "reverted" by deleting them.
    if (large.length) {
      fs.mkdirSync(path.join(gitDir, 'large'), { recursive: true });
      fs.writeFileSync(path.join(gitDir, 'large', `${tree}.json`), JSON.stringify(large));
    }
    return tree;
  } finally {
    try {
      fs.unlinkSync(index);
    } catch {}
  }
}

async function dropLargeFiles(gitDir, root, env) {
  const listing = await run(['ls-files', '-s', '-z'], { gitDir, workTree: root, env });
  const large = [];
  for (const entry of listing.split('\0')) {
    const tab = entry.indexOf('\t');
    if (tab === -1) continue;
    const rel = entry.slice(tab + 1);
    try {
      if (fs.statSync(path.join(root, rel)).size > MAX_FILE_BYTES) large.push(rel);
    } catch {}
  }
  if (large.length) {
    await run(['rm', '--cached', '--quiet', '--pathspec-file-nul', '--pathspec-from-file=-'], {
      gitDir,
      workTree: root,
      env,
      input: `${large.join('\0')}\0`
    });
  }
  return large;
}

function largeFilesOf(gitDir, tree) {
  try {
    return new Set(JSON.parse(fs.readFileSync(path.join(gitDir, 'large', `${tree}.json`), 'utf8')));
  } catch {
    return new Set();
  }
}

const STATUS = { A: 'added', M: 'modified', D: 'deleted', T: 'modified' };

// Files that differ between two snapshots.
async function changedFiles(root, before, after) {
  if (!before || !after || before === after) return [];
  const gitDir = storeFor(root);
  const out = await run(['diff-tree', '-r', '--no-renames', '--name-status', '-z', before, after], { gitDir });
  const parts = out.split('\0').filter(Boolean);
  const files = [];
  for (let i = 0; i + 1 < parts.length; i += 2) {
    files.push({ status: STATUS[parts[i][0]] || 'modified', path: parts[i + 1] });
  }
  const stats = await run(['diff-tree', '-r', '--no-renames', '--numstat', '-z', before, after], { gitDir });
  const counts = new Map();
  for (const line of stats.split('\0').filter(Boolean)) {
    const [add, del, p] = line.split('\t');
    if (p) counts.set(p, { added: add === '-' ? null : Number(add), removed: del === '-' ? null : Number(del) });
  }
  const largeBefore = largeFilesOf(gitDir, before);
  const largeAfter = largeFilesOf(gitDir, after);
  return files.map((f) => {
    const tooLarge = largeBefore.has(f.path) || largeAfter.has(f.path);
    return {
      ...f,
      // A big file that existed before shows up as "added"; it was changed.
      status: tooLarge && f.status !== 'modified' ? 'modified' : f.status,
      revertible: !largeBefore.has(f.path),
      ...(counts.get(f.path) || {})
    };
  });
}

async function fileDiff(root, before, after, file) {
  const gitDir = storeFor(root);
  return run(['diff', '--no-color', '--no-ext-diff', '-U3', before, after, '--', file], { gitDir });
}

async function blobId(gitDir, tree, file) {
  try {
    return (await run(['rev-parse', `${tree}:${file}`], { gitDir })).trim();
  } catch {
    return null;
  }
}

async function currentBlobId(gitDir, root, file) {
  const full = path.join(root, file);
  if (!fs.existsSync(full)) return null;
  return (await run(['hash-object', '--no-filters', '--', full], { gitDir })).trim();
}

// Puts <file> back the way it was in <before>. Unless `force` is set, refuses
// when the file has changed again since <after>, so later edits are not lost.
async function revertFile(root, before, after, file, { force = false } = {}) {
  const gitDir = storeFor(root);
  const full = path.resolve(root, file);
  const rel = path.relative(path.resolve(root), full);
  if (rel.startsWith('..') || path.isAbsolute(rel)) throw new Error('Path is outside the project');
  if (largeFilesOf(gitDir, before).has(file)) {
    throw new Error('This file was too large to snapshot, so its earlier version cannot be restored');
  }

  const original = await blobId(gitDir, before, file);
  const [expected, current] = await Promise.all([blobId(gitDir, after, file), currentBlobId(gitDir, root, file)]);
  // Already back to how it was (for example the user deleted an added file):
  // nothing to do, and nothing to protect.
  if (current === original) return { reverted: true };
  if (!force && expected !== current) return { conflict: true };

  if (!original) {
    try {
      fs.unlinkSync(full);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }
  } else {
    const data = await run(['cat-file', 'blob', original], { gitDir, encoding: 'buffer' });
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, data);
  }
  return { reverted: true };
}

module.exports = { init, isAvailable, snapshot, changedFiles, fileDiff, revertFile };
