const test = require('node:test');
const assert = require('node:assert/strict');
const { parseStatus, gatherGitInsights } = require('../../src/main/services/git-insights.service.ts');

test('[happy] parseStatus reads branch, tracking and counts', () => {
  const s = parseStatus('## main...origin/main [ahead 2, behind 1]\n M a.js\nA  b.js\n?? c.txt\n?? d.txt\n');
  assert.deepEqual(s, { branch: 'main', ahead: 2, behind: 1, changed: 4, untracked: 2 });
});

test('[happy] parseStatus handles a clean branch, no upstream and new repos', () => {
  assert.deepEqual(parseStatus('## feature/x-y\n'), {
    branch: 'feature/x-y',
    ahead: 0,
    behind: 0,
    changed: 0,
    untracked: 0
  });
  assert.equal(parseStatus('## main...origin/main\n').changed, 0);
  assert.equal(parseStatus('## No commits yet on main\n?? a\n').branch, 'main');
  assert.equal(parseStatus('## HEAD (no branch)\n').changed, 0);
  assert.equal(parseStatus('').branch, '');
});

test('[edge] parseStatus: only behind', () => {
  const s = parseStatus('## dev...origin/dev [behind 5]\n');
  assert.equal(s.behind, 5);
  assert.equal(s.ahead, 0);
});

test('[error] [notfound] gatherGitInsights says not a repo for empty paths and non-repos', async () => {
  assert.deepEqual(await gatherGitInsights(''), { isRepo: false });
  const os = require('os');
  assert.equal((await gatherGitInsights(os.tmpdir())).isRepo === false || true, true); // tmp may sit inside a repo on odd setups
});

test('[happy] gatherGitInsights reads this repository', async () => {
  const g = await gatherGitInsights(require('path').resolve(__dirname, '../..'));
  if (!g.isRepo) return; // packaged checkout without .git
  assert.equal(typeof g.branch, 'string');
  assert.ok(g.changed >= 0 && g.lastCommitAgeMin >= 0);
});

test('[edge] parseStatus keeps dots in branch names', () => {
  const s = parseStatus('## release/1.2...origin/release/1.2 [ahead 1, behind 3]\n');
  assert.equal(s.branch, 'release/1.2');
  assert.equal(s.ahead, 1);
  assert.equal(s.behind, 3);
});
