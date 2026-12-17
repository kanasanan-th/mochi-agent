import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { launchMochi, type Launched } from './helpers/app';

let mochi: Launched;
let project: string;

test.before(async () => {
  project = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-e2e-at-'));
  for (const f of ['src/main.ts', 'src/app/user.service.ts', 'docs/guide.md', 'README.md', 'node_modules/x/index.js']) {
    fs.mkdirSync(path.dirname(path.join(project, f)), { recursive: true });
    fs.writeFileSync(path.join(project, f), 'x');
  }
  mochi = await launchMochi();
  await mochi.page.evaluate((p) => window.slimeAPI.setProjectFolder(p), project);
  await mochi.page.reload();
  await mochi.page.waitForFunction(
    () => document.getElementById('dd-provider-val')?.textContent?.includes('Claude'),
    null,
    {
      timeout: 60_000
    }
  );
  await mochi.page.click('#slime-zone');
  await mochi.page.waitForSelector('#chat-panel:not(.hidden)', { timeout: 10_000 });
});
test.after(async () => {
  await mochi?.close();
  fs.rmSync(project, { recursive: true, force: true });
});

const type = async (text: string): Promise<void> => {
  await mochi.page.fill('#chat-input', '');
  await mochi.page.locator('#chat-input').pressSequentially(text);
};

test('[happy] typing @ lists the files and folders of the project, without node_modules', async () => {
  await type('look at @');
  await mochi.page.waitForSelector('#mention-menu:not(.hidden) .mi', { timeout: 5000 });
  const rows = await mochi.page.locator('#mention-menu .mi').allInnerTexts();
  const text = rows.join('|');
  assert.match(text, /src\//);
  assert.match(text, /README\.md/);
  assert.doesNotMatch(text, /node_modules/);
});

test('[happy] filtering, then Enter on a folder keeps the menu open one level down, and Enter on a file writes @path', async () => {
  await type('see @src');
  await mochi.page.waitForSelector('#mention-menu .mi.active');
  await mochi.page.press('#chat-input', 'Enter');
  await mochi.page.waitForFunction(
    () => (document.getElementById('chat-input') as HTMLTextAreaElement | null)?.value === 'see @src/',
    null,
    {
      timeout: 5000
    }
  );
  await mochi.page.waitForFunction(() => document.querySelectorAll('#mention-menu .mi').length > 1, null, {
    timeout: 5000
  });
  await type('see @main');
  await mochi.page.waitForSelector('#mention-menu .mi.active');
  await mochi.page.press('#chat-input', 'Enter');
  await mochi.page.waitForFunction(
    () => (document.getElementById('chat-input') as HTMLTextAreaElement | null)?.value === 'see @src/main.ts ',
    null,
    {
      timeout: 5000
    }
  );
  assert.equal(await mochi.page.locator('#mention-menu.hidden').count(), 1, 'the menu closes after a file');
});

test('[edge] Escape closes the menu without leaving the chat, and an e-mail address does not open it', async () => {
  await type('x @doc');
  await mochi.page.waitForSelector('#mention-menu:not(.hidden)');
  await mochi.page.press('#chat-input', 'Escape');
  assert.equal(await mochi.page.locator('#mention-menu.hidden').count(), 1);
  assert.equal(await mochi.page.locator('#chat-panel.hidden').count(), 0, 'the chat stays open');
  await type('mail me at a@b.com');
  await mochi.page.waitForTimeout(300);
  assert.equal(await mochi.page.locator('#mention-menu.hidden').count(), 1);
});

test('[happy] the box colours /command and @path by kind, and flags a missing path and an unknown command', async () => {
  await type('/swarm fix @src/main.ts and @docs/ and @ghost.ts');
  await mochi.page.waitForFunction(() => document.querySelector('.tk-missing') !== null, null, { timeout: 5000 });
  await mochi.page.press('#chat-input', 'Escape');
  const colours = await mochi.page.evaluate(() =>
    [...document.querySelectorAll('#chat-input-hl .tk')].map((s) => [
      s.className.replace('tk tk-', ''),
      s.textContent,
      getComputedStyle(s).color
    ])
  );
  const byType = Object.fromEntries(colours.map(([t, , c]) => [t, c]));
  assert.ok(byType['file'] && byType['folder'] && byType['missing']);
  assert.notEqual(byType['file'], byType['missing']);
  assert.notEqual(byType['file'], byType['folder']);
  /* the real text is transparent only while the overlay is in use, and the layers wrap the same way */
  const sizes = await mochi.page.evaluate(() => {
    const box = document.getElementById('chat-input') as HTMLTextAreaElement;
    const hl = document.getElementById('chat-input-hl') as HTMLElement;
    return { color: getComputedStyle(box).color, box: box.scrollHeight, hl: hl.scrollHeight };
  });
  assert.equal(sizes.color, 'rgba(0, 0, 0, 0)');
  assert.equal(sizes.box, sizes.hl);
  await type('plain words only');
  assert.equal(
    await mochi.page.evaluate(() => getComputedStyle(document.getElementById('chat-input') as HTMLElement).color),
    'rgb(230, 233, 239)'
  );
});

test('[happy] [llm:LLM01] a sent message tells the agent what each @ is, and what was not found; the chat keeps the original', async () => {
  await type('mention-test @src/main.ts @docs/ @ghost.ts');
  await mochi.page.press('#chat-input', 'Escape');
  await mochi.page.press('#chat-input', 'Enter');
  await mochi.page.waitForFunction(
    () => document.getElementById('chat-messages')?.textContent?.includes('note='),
    null,
    { timeout: 30_000 }
  );
  const text = await mochi.page.innerText('#chat-messages');
  assert.match(text, /mention-test @src\/main\.ts @docs\/ @ghost\.ts/, 'what the user typed is shown as typed');
  assert.match(
    text,
    /note=in the message above, @names are paths relative to the working folder: src\/main\.ts \(file\), docs\/ \(folder\)\. Not found: ghost\.ts/
  );
});

test('[error] [sec:A01] paths outside the project never appear in the menu or resolve to anything real', async () => {
  const res = await mochi.page.evaluate(
    (p) =>
      window.slimeAPI.resolvePaths({
        projectPath: p,
        scopePath: '',
        paths: ['../x', 'C:\\Windows\\win.ini', '/etc/passwd', 'src/../../x']
      }),
    project
  );
  assert.deepEqual(
    res.items.map((i) => i.kind),
    ['outside', 'outside', 'outside', 'outside']
  );
  const none = await mochi.page.evaluate(
    (p) => window.slimeAPI.searchPaths({ projectPath: p + '-nope', scopePath: '', query: '' }),
    project
  );
  assert.deepEqual(none.items, []);
});

test('[error] no page errors during the @ and colour checks', () => {
  assert.deepEqual(mochi.errors, []);
});
