// tools.service reads the user's home folder, so helpers/fake-home (imported first) points it at a throw-away one.
import { home } from './helpers/fake-home';
import fs from 'fs';
import path from 'path';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as tools from '../../src/main/services/tools.service';
test.after(() => fs.rmSync(home, { recursive: true, force: true }));

const put = (rel: string, content: string) => {
  const full = path.join(home, rel);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content);
  return full;
};

const SECRET = 'sk-this-must-never-reach-the-page';
const project = path.join(home, 'work', 'proj');
fs.mkdirSync(project, { recursive: true });

put(
  '.claude.json',
  JSON.stringify({
    mcpServers: {
      alpha: { command: 'C:\\tools\\node.exe', args: ['server.js'], env: { TOKEN: SECRET } },
      beta: { type: 'http', url: 'https://mcp.example.com/v1', headers: { Authorization: `Bearer ${SECRET}` } }
    },
    projects: { [project.replace(/\\/g, '/')]: { mcpServers: { gamma: { command: 'npx', args: ['-y', 'x'] } } } }
  })
);
put('work/proj/.mcp.json', JSON.stringify({ mcpServers: { delta: { command: 'delta-bin' } } }));

put(
  '.codex/config.toml',
  [
    'model = "x"',
    '[mcp_servers.node_repl]',
    'command = "C:\\\\x\\\\node_repl.exe"',
    '[mcp_servers.node_repl.env]',
    `TOKEN = "${SECRET}"`,
    '[mcp_servers.remote]',
    'url = "https://api.example.org/mcp"  # comment',
    '[mcp_servers.remote.http_headers]',
    `Authorization = "Bearer ${SECRET}"`,
    '[mcp_servers.parked]',
    'command = "parked"',
    'enabled = false',
    '[mcp_servers."dotted.name"]',
    'command = "z"',
    '[other_table]',
    'command = "not a server"'
  ].join('\n')
);

put(
  '.claude/skills/review-pr/SKILL.md',
  '---\nname: review-pr\ndescription: "Reviews a pull request for bugs"\nmetadata:\n  version: 1\n---\n\n# Review PR\nLook for real bugs only.\n'
);
put(
  '.agents/skills/folder-name/SKILL.md',
  '---\nname: named-differently\ndescription: Folded description\n---\nBody of the other skill.\n'
);
put(
  '.agents/skills/review-pr/SKILL.md',
  '---\nname: review-pr\ndescription: duplicate that must lose\n---\nSecond copy.\n'
);
put('.claude/skills/not-a-skill/README.md', 'no SKILL.md here');
put('.claude/skills/bad name!/SKILL.md', '---\nname: bad name!\n---\nx');
put(
  'work/proj/.claude/skills/local-skill/SKILL.md',
  '---\nname: local-skill\ndescription: project only\n---\nLocal.\n'
);

put('.claude/commands/fix.md', '---\ndescription: Fix an issue\n---\nPlease fix: $ARGUMENTS\nThen run the tests.\n');
put('.claude/commands/summarise.md', '# Summarise the diff\nSummarise the staged changes.\n');
put('.claude/commands/git/commit.md', 'Write a commit message.\n');
put('.codex/prompts/explain.md', 'Explain this code.\n');
put('work/proj/.claude/commands/local.md', 'Project command.\n');

test('[happy] parseFrontmatter reads simple keys and returns the body', () => {
  const { meta, body } = tools.parseFrontmatter('---\nname: x\ndescription: "quoted: value"\n---\nbody\n');
  assert.deepEqual(meta, { name: 'x', description: 'quoted: value' });
  assert.equal(body, 'body\n');
  assert.deepEqual(tools.parseFrontmatter('no frontmatter'), { meta: {}, body: 'no frontmatter' });
});

test('[happy] Claude MCP servers: user, project and .mcp.json, with the right status', () => {
  const { mcp } = tools.listTools('claude', project);
  assert.deepEqual(mcp.map((m) => m.name).sort(), ['alpha', 'beta', 'delta', 'gamma']);
  assert.ok(mcp.every((m) => m.switchable));
});

test('[edge] Claude MCP servers outside any project only show the user ones', () => {
  assert.deepEqual(
    tools
      .listTools('claude', null)
      .mcp.map((m) => m.name)
      .sort(),
    ['alpha', 'beta']
  );
});

test('[happy] Codex MCP servers come from config.toml tables, honouring enabled = false', () => {
  const { mcp } = tools.listTools('codex', null);
  assert.deepEqual(mcp.map((m) => m.name).sort(), ['dotted.name', 'node_repl', 'parked', 'remote']);
  assert.equal(mcp.find((m) => m.name === 'parked')?.configuredOff, true);
  assert.equal(mcp.find((m) => m.name === 'remote')?.detail, 'api.example.org');
  assert.equal(mcp.find((m) => m.name === 'node_repl')?.detail, 'node_repl');
});

test('[edge] other CLIs list no MCP servers and cannot switch them', () => {
  for (const id of ['agy', 'opencode', 'gemini', 'demo']) assert.deepEqual(tools.listTools(id, null).mcp, []);
});

test('[edge] skills: first folder wins, bad names and folders without SKILL.md are skipped', () => {
  const names = tools.listTools('claude', null).skills.map((s) => s.name);
  assert.deepEqual(names, ['named-differently', 'review-pr']);
  const review = tools.listTools('claude', null).skills.find((s) => s.name === 'review-pr');
  assert.ok(review);
  assert.equal(review.description, 'Reviews a pull request for bugs');
});

test('[happy] project skills and commands are added when a project is given', () => {
  assert.ok(tools.listTools('claude', project).skills.some((s) => s.name === 'local-skill'));
  assert.ok(tools.listTools('claude', project).commands.some((c) => c.name === 'local'));
  assert.equal(
    tools.listTools('claude', null).commands.some((c) => c.name === 'local'),
    false
  );
});

test('[edge] commands: nested folders become "folder:name"; Codex prompts are included', () => {
  const names = tools.listTools('claude', null).commands.map((c) => c.name);
  assert.deepEqual(names, ['explain', 'fix', 'git:commit', 'summarise']);
});

test('[happy] a command takes its description from frontmatter, else the first heading', () => {
  const cmds = tools.listTools('claude', null).commands;
  assert.equal(cmds.find((c) => c.name === 'fix')?.description, 'Fix an issue');
  assert.equal(cmds.find((c) => c.name === 'summarise')?.description, 'Summarise the diff');
});

test('[happy] expandSlash: a command fills $ARGUMENTS and drops its frontmatter', () => {
  const r = tools.expandSlash('/fix the login bug', null);
  assert.deepEqual(r.used, { kind: 'command', name: 'fix' });
  assert.equal(r.text, 'Please fix: the login bug\nThen run the tests.');
});

test('[happy] expandSlash: arguments are appended when the command has no placeholder', () => {
  assert.equal(
    tools.expandSlash('/summarise only src/', null).text,
    '# Summarise the diff\nSummarise the staged changes.\n\nonly src/'
  );
  assert.equal(tools.expandSlash('/summarise', null).text, '# Summarise the diff\nSummarise the staged changes.');
});

test('[happy] expandSlash: a skill is wrapped with its instructions and the task', () => {
  const r = tools.expandSlash('/review-pr #42', null);
  assert.deepEqual(r.used, { kind: 'skill', name: 'review-pr' });
  assert.match(r.text, /Follow the skill "review-pr"/);
  assert.match(r.text, /Look for real bugs only\./);
  assert.match(r.text, /Task: #42$/);
  assert.doesNotMatch(r.text, /name: review-pr/, 'frontmatter must not leak into the prompt');
});

test('[happy] expandSlash: a skill tells the agent which folder its relative paths belong to', () => {
  const r = tools.expandSlash('/review-pr #42', null);
  assert.match(r.text, /Skill folder: .*review-pr\r?\n/);
  assert.match(r.text, /do not search the disk/);
});

test('[edge] expandSlash: a command beats a skill of the same name; multi-line arguments survive', () => {
  put('.claude/commands/review-pr.md', 'COMMAND VERSION $ARGUMENTS');
  assert.equal(tools.expandSlash('/review-pr a\nb', null).text, 'COMMAND VERSION a\nb');
  fs.unlinkSync(path.join(home, '.claude/commands/review-pr.md'));
});

test('[edge] [notfound] expandSlash leaves ordinary text and unknown or path-like names alone', () => {
  for (const text of ['hello', '/nope hi', '/usr/bin/node', ' /fix leading space', '']) {
    const r = tools.expandSlash(text, null);
    assert.equal(r.used, null, text);
    assert.equal(r.text, text);
  }
});

test('[edge] claudeMcpArgs: nothing enabled adds no flags (restricted mode then loads no MCP at all)', () => {
  for (const enabled of [[], undefined, ['not-a-server']]) {
    const m = tools.claudeMcpArgs(project, enabled);
    assert.deepEqual(m.args, []);
    m.cleanup();
  }
});

test('[happy] claudeMcpArgs: only the enabled servers go into a private temp file, which is then removed', () => {
  const m = tools.claudeMcpArgs(project, ['beta', 'gamma']);
  assert.equal(m.args[0], '--mcp-config');
  assert.equal(m.args[2], '--strict-mcp-config');
  const file = m.args[1];
  const cfg = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(Object.keys(cfg.mcpServers).sort(), ['beta', 'gamma']);
  assert.equal(
    cfg.mcpServers.beta.headers.Authorization,
    `Bearer ${SECRET}`,
    'the full definition is kept for the CLI'
  );
  m.cleanup();
  assert.equal(fs.existsSync(file), false);
  m.cleanup(); // twice is fine
});

test('[happy] claudeMcpArgs: switching a server off means it is simply not in the list', () => {
  const m = tools.claudeMcpArgs(project, ['alpha', 'delta']);
  assert.deepEqual(Object.keys(JSON.parse(fs.readFileSync(m.args[1], 'utf8')).mcpServers).sort(), ['alpha', 'delta']);
  m.cleanup();
});

test('[happy] codexMcpArgs: every known server that is not enabled is switched off', () => {
  assert.deepEqual(tools.codexMcpArgs(['rea', 'node_repl', 'keep'], ['keep']), [
    '-c',
    'mcp_servers.rea.enabled=false',
    '-c',
    'mcp_servers.node_repl.enabled=false'
  ]);
  assert.deepEqual(tools.codexMcpArgs(['a', 'b'], ['a', 'b']), []);
  assert.deepEqual(tools.codexMcpArgs(['a'], []), ['-c', 'mcp_servers.a.enabled=false']);
});

test('[error] a broken config file does not throw', () => {
  put('.claude.json', '{ this is not json');
  assert.doesNotThrow(() => tools.listTools('claude', project));
  assert.deepEqual(tools.listTools('claude', null).mcp, []);
});

test('[perf] expanding slash text thousands of times is cheap', () => {
  const t0 = performance.now();
  for (let i = 0; i < 5000; i++) tools.expandSlash('just a normal sentence with /usr/bin in it', null);
  assert.ok(performance.now() - t0 < 1000);
});

/* ---- agy (Antigravity) skills ---- */
put(
  '.gemini/antigravity/builtin/skills/native_swarm/SKILL.md',
  '---\nname: swarm\ndescription: >-\n  Run a swarm: several agents\n  in parallel.\ndisable-model-invocation: true\n---\nYou are the swarm coordinator.'
);
put(
  '.gemini/config/skills/my-global/SKILL.md',
  '---\nname: my-global\ndescription: a global agy skill\n---\nDo the thing.'
);
put(
  'work/proj/.agents/skills/proj-skill/SKILL.md',
  '---\nname: proj-skill\ndescription: workspace skill\n---\nProject guidance.'
);

test('[happy] agy sees its built-in, global and workspace skills, and which of them only the user can start', () => {
  const skills = tools.listTools('agy', project).skills;
  const swarm = skills.find((s) => s.name === 'swarm');
  assert.ok(swarm);
  assert.deepEqual(
    [swarm.source, swarm.userOnly, swarm.description],
    ['built-in', true, 'Run a swarm: several agents in parallel.']
  );
  assert.equal(skills.find((s) => s.name === 'my-global')?.source, 'user');
  assert.equal(skills.find((s) => s.name === 'proj-skill')?.source, 'project');
  assert.equal(skills.find((s) => s.name === 'my-global')?.userOnly, false);
});

test('[edge] the built-in agy skills are listed for agy only', () => {
  assert.ok(!tools.listTools('claude', project).skills.some((s) => s.name === 'swarm'));
  assert.ok(!tools.listTools('codex', null).skills.some((s) => s.name === 'my-global'));
  assert.ok(tools.listTools('agy', null).skills.some((s) => s.name === 'my-global'));
});

test('[happy] for agy a /skill is passed on unchanged so agy runs it itself; other CLIs get its text pasted in', () => {
  const native = tools.expandSlash('/swarm build the export', project, 'agy');
  assert.deepEqual(native, { text: '/swarm build the export', used: { kind: 'skill', name: 'swarm' }, native: true });
  const inline = tools.expandSlash('/proj-skill do it', project, 'claude');
  assert.equal(inline.native, undefined);
  assert.match(inline.text, /Project guidance\./);
  assert.match(inline.text, /Task: do it/);
});

test('[notfound] an unknown /name, or a skill of another agent, is left alone', () => {
  assert.deepEqual(tools.expandSlash('/nothing-here x', project, 'agy'), { text: '/nothing-here x', used: null });
  assert.equal(tools.expandSlash('/swarm x', project, 'claude').used, null, 'swarm belongs to agy');
  assert.equal(tools.expandSlash('/swarm x', project).used, null);
});

test('[edge] a block-scalar description and a missing flag are read correctly', () => {
  const fm = tools.parseFrontmatter('---\nname: a\ndescription: |\n  line one\n  line two\nother: x\n---\nbody');
  assert.equal(fm.meta.description, 'line one line two');
  assert.equal(fm.meta.other, 'x');
});

test('[error] listTools reports an unreadable .mcp.json and a bad skill name instead of dropping them silently', () => {
  put('work/proj/.mcp.json', '{ not json');
  put('.claude/skills/bad-skill/SKILL.md', '---\nname: bad name!\ndescription: x\n---\nbody');
  const r = tools.listTools('claude', project);
  assert.ok(r.warnings.some((w) => /\.mcp\.json is not valid JSON/.test(w)));
  assert.ok(r.warnings.some((w) => /bad-skill/.test(w)));
  assert.ok(!r.skills.some((s) => s.name === 'bad name!'));
  fs.rmSync(path.join(home, 'work/proj/.mcp.json'));
  fs.rmSync(path.join(home, '.claude/skills/bad-skill'), { recursive: true, force: true });
  const after = tools.listTools('claude', project).warnings;
  assert.ok(!after.some((w) => /\.mcp\.json/.test(w)), 'the warning goes away once the file is fixed');
  assert.ok(!after.some((w) => /bad-skill/.test(w)));
});

test('[edge] listTools marks MCP as unsupported for CLIs Mochi cannot read', () => {
  assert.equal(tools.listTools('opencode', null).mcpSupported, false);
  assert.equal(tools.listTools('claude', null).mcpSupported, true);
});

test('[happy] claudeMcpArgs: a built-in server is loaded even when the user switched every other server off', () => {
  const m = tools.claudeMcpArgs(project, [], { 'mochi-playwright': { type: 'http', url: 'http://127.0.0.1:1/mcp' } });
  assert.equal(m.args[0], '--mcp-config');
  assert.equal(m.args[2], '--strict-mcp-config');
  const cfg = JSON.parse(fs.readFileSync(m.args[1], 'utf8'));
  assert.deepEqual(Object.keys(cfg.mcpServers), ['mochi-playwright']);
  m.cleanup();
});

test('[happy] agy servers are read from the global and the workspace file, in both entry shapes, with disabled ones marked', () => {
  put(
    '.gemini/config/mcp_config.json',
    JSON.stringify({
      mcpServers: {
        'ms-learn': { type: 'http', url: 'https://learn.microsoft.com/api/mcp' },
        'by-cli': { serverUrl: 'https://example.com/mcp', headers: { 'X-A': 'b' } },
        local: { command: 'cmd.exe', args: ['/c', 'echo'], disabled: true }
      }
    })
  );
  put(
    'work/proj/.agents/mcp_config.json',
    JSON.stringify({ mcpServers: { 'only-here': { command: 'node', args: ['s.js'] } } })
  );
  const r = tools.listTools('agy', project);
  assert.equal(r.mcpSupported, true);
  const by = Object.fromEntries(r.mcp.map((m) => [m.name, m]));
  assert.deepEqual(Object.keys(by).sort(), ['by-cli', 'local', 'ms-learn', 'only-here']);
  assert.equal(by['ms-learn'].detail, 'learn.microsoft.com');
  assert.equal(by['by-cli'].detail, 'example.com', 'serverUrl is read like url');
  assert.equal(by.local.configuredOff, true);
  assert.equal(by['only-here'].source, 'project file');
  assert.equal(by['ms-learn'].switchable, false, 'agy keeps its own on/off state');
  fs.rmSync(path.join(home, '.gemini/config'), { recursive: true, force: true });
  fs.rmSync(path.join(home, 'work/proj/.agents/mcp_config.json'));
});

test('[error] a broken agy or gemini settings file becomes a warning, not a crash', () => {
  put('.gemini/config/mcp_config.json', '{ nope');
  put('.gemini/settings.json', '{ also nope');
  const a = tools.listTools('agy', null);
  assert.ok(a.warnings.some((w) => /mcp_config\.json is not valid JSON/.test(w)));
  const g = tools.listTools('gemini', null);
  assert.ok(g.warnings.some((w) => /settings\.json is not valid JSON/.test(w)));
  assert.deepEqual(g.mcp, []);
  fs.rmSync(path.join(home, '.gemini/config'), { recursive: true, force: true });
  fs.rmSync(path.join(home, '.gemini/settings.json'));
});

test('[happy] gemini servers come from settings.json, with httpUrl read as the address', () => {
  put(
    '.gemini/settings.json',
    JSON.stringify({
      theme: 'dark',
      mcpServers: { remote: { httpUrl: 'https://api.example.com/mcp/' }, proc: { command: 'python3', args: ['s.py'] } }
    })
  );
  const r = tools.listTools('gemini', null);
  assert.deepEqual(r.mcp.map((m) => m.name).sort(), ['proc', 'remote']);
  assert.equal(r.mcp.find((m) => m.name === 'remote')?.detail, 'api.example.com');
  fs.rmSync(path.join(home, '.gemini/settings.json'));
});
