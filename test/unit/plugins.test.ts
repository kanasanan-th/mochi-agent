import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { SlimeDatabase } from '../../src/main/repositories/database.repository';
import {
  auditSkill,
  deleteInstructionRule,
  deleteMcpServer,
  deletePluginBundle,
  deleteSkill,
  formatSkillMarkdown,
  getActiveInstructionsForPrompt,
  getPluginStudioState,
  saveAgentsMd,
  saveInstructionRule,
  saveMcpServer,
  savePluginBundle,
  saveSkill,
  syncCliInstructionPointers,
  toggleInstructionRule,
  togglePluginBundle
} from '../../src/main/services/plugins.service';
import { buildConversationPrompt } from '../../src/main/services/chat/prompt.service';
import type { Workspace } from '../../src/main/types/chat.types';

async function makeTempEnv() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mochi-plugins-test-'));
  const proj = path.join(root, 'project');
  const home = path.join(root, 'home');
  fs.mkdirSync(proj, { recursive: true });
  fs.mkdirSync(home, { recursive: true });
  const db = new SlimeDatabase();
  await db.init(path.join(root, 'test.sqlite'));
  return {
    root,
    proj,
    home,
    db,
    cleanup: () => {
      fs.rmSync(root, { recursive: true, force: true });
    }
  };
}

test('[happy] skills: save, list, and delete project and user skills', async () => {
  const env = await makeTempEnv();
  try {
    const res1 = saveSkill(
      {
        name: 'api-reviewer',
        description: 'Review IPC endpoints. Use when auditing handlers.',
        body: '# API Reviewer\n1. Check inputs.',
        scope: 'project'
      },
      env.proj,
      env.home
    );
    assert.equal(res1.ok, true);

    const res2 = saveSkill(
      {
        name: 'global-helper',
        description: 'General helper. Use when refactoring utilities.',
        body: '# Global Helper',
        scope: 'user'
      },
      env.proj,
      env.home
    );
    assert.equal(res2.ok, true);

    const st = getPluginStudioState(env.db, env.proj, env.home);
    assert.equal(st.skills.length, 2);
    assert.ok(st.skills.every((s) => s.valid));
    assert.match(formatSkillMarkdown('a', 'Desc. Use when x.', '# Body'), /name: a/);

    /* Existing .claude/skills in the project are discovered and synced too. */
    const claudeSkillDir = path.join(env.proj, '.claude', 'skills', 'claude-only');
    fs.mkdirSync(claudeSkillDir, { recursive: true });
    fs.writeFileSync(
      path.join(claudeSkillDir, 'SKILL.md'),
      formatSkillMarkdown('claude-only', 'Claude skill. Use when working in project.', '# Claude'),
      'utf8'
    );
    const st2 = getPluginStudioState(env.db, env.proj, env.home);
    assert.ok(st2.skills.some((s) => s.name === 'claude-only' && s.sourceLabel === '.claude/skills'));

    const del = deleteSkill('api-reviewer', 'project', env.proj, env.home);
    assert.equal(del.ok, true);
    assert.equal(getPluginStudioState(env.db, env.proj, env.home).skills.length, 2);
  } finally {
    env.cleanup();
  }
});

test('[error] [notfound] skills: rejects invalid names (including consecutive hyphens) and missing delete target', async () => {
  const env = await makeTempEnv();
  try {
    const badName = saveSkill(
      { name: 'Bad Name!', description: 'Testing skill', body: '# x', scope: 'project' },
      env.proj,
      env.home
    );
    assert.equal(badName.ok, false);

    const doubleHyphen = saveSkill(
      { name: 'bad--slug', description: 'Double hyphen violates agentskills.io', body: '# x', scope: 'project' },
      env.proj,
      env.home
    );
    assert.equal(doubleHyphen.ok, false);

    /* Free-form description without any forced phrase ("Use when") is allowed. */
    const freeForm = saveSkill(
      { name: 'thai-helper', description: 'ช่วยสรุปงานและตรวจโค้ดในโปรเจกต์', body: '# Thai Helper', scope: 'project' },
      env.proj,
      env.home
    );
    assert.equal(freeForm.ok, true);

    const noProj = saveSkill(
      { name: 'good-slug', description: 'Project skill', body: '# x', scope: 'project' },
      null,
      env.home
    );
    assert.equal(noProj.ok, false);

    const missing = deleteSkill('does-not-exist', 'project', env.proj, env.home);
    assert.equal(missing.ok, false);
  } finally {
    env.cleanup();
  }
});

test('[happy] [edge] auditSkill evaluates agentskills.io spec rules (name, 500-line guideline, links, dirs)', async () => {
  const env = await makeTempEnv();
  try {
    saveSkill(
      {
        name: 'clean-skill',
        description: 'Summarizes TypeScript modules and verifies exports cleanly.',
        body: '# Clean Skill\n1. Inspect exports.\n2. Verify tests.',
        scope: 'project'
      },
      env.proj,
      env.home
    );
    const passReport = auditSkill(
      {
        name: 'clean-skill',
        description: 'Summarizes TypeScript modules and verifies exports cleanly.',
        body: '# Clean Skill\n1. Inspect exports.\n2. Verify tests.',
        scope: 'project'
      },
      env.proj,
      env.home
    );
    assert.equal(passReport.grade, 'pass');
    assert.equal(passReport.score, 100);

    const longReport = auditSkill(
      {
        name: 'clean-skill',
        description: 'Short',
        body: `${'line\n'.repeat(520)}See [missing](references/missing.md)`,
        scope: 'project'
      },
      env.proj,
      env.home
    );
    assert.equal(longReport.grade, 'warn');
    assert.ok(longReport.checks.some((c) => c.id === 'spec.body-lines' && c.severity === 'warn'));
    assert.ok(longReport.checks.some((c) => c.id === 'spec.links' && c.severity === 'warn'));
  } finally {
    env.cleanup();
  }
});

test('[happy] [error] [notfound] mcp: saves stdio/http servers to .mcp.json and rejects invalid inputs', async () => {
  const env = await makeTempEnv();
  try {
    const r1 = saveMcpServer(
      {
        name: 'fs-local',
        transport: 'stdio',
        command: 'npx',
        args: ['-y', '@modelcontextprotocol/server-filesystem', '.'],
        env: { ROOT_DIR: '${PROJECT_ROOT}' }
      },
      env.proj
    );
    assert.equal(r1.ok, true);

    const r2 = saveMcpServer(
      {
        name: 'ms-learn',
        transport: 'http',
        url: 'https://learn.microsoft.com/api/mcp'
      },
      env.proj
    );
    assert.equal(r2.ok, true);
    /* Claude Code skips an entry that has a url but no type, so the file must say it is http. */
    const written = JSON.parse(fs.readFileSync(path.join(env.proj, '.mcp.json'), 'utf8')) as {
      mcpServers: Record<string, Record<string, unknown>>;
    };
    assert.deepEqual(written.mcpServers['ms-learn'], { type: 'http', url: 'https://learn.microsoft.com/api/mcp' });
    assert.equal(written.mcpServers['fs-local'].command, 'npx');

    const st = getPluginStudioState(env.db, env.proj, env.home);
    assert.equal(st.mcps.length, 2);
    assert.equal(st.mcps.find((m) => m.name === 'ms-learn')?.transport, 'http');

    const badUrl = saveMcpServer({ name: 'bad-url', transport: 'http', url: 'ftp://example.com' }, env.proj);
    assert.equal(badUrl.ok, false);

    const delOk = deleteMcpServer('fs-local', env.proj);
    assert.equal(delOk.ok, true);
    assert.equal(deleteMcpServer('missing-mcp', env.proj).ok, false);
  } finally {
    env.cleanup();
  }
});

test('[happy] [edge] instructions & AGENTS.md: scopes rules, injects into prompt, and syncs CLI pointers', async () => {
  const env = await makeTempEnv();
  try {
    const g = saveInstructionRule(
      env.db,
      { title: 'Thai concise', content: 'Always reply concisely in Thai.', scope: 'global' },
      env.proj
    );
    assert.equal(g.ok, true);

    const p = saveInstructionRule(
      env.db,
      { title: 'No migration edits', content: 'Never modify existing SQL migrations.', scope: 'project' },
      env.proj
    );
    assert.equal(p.ok, true);

    const active = getActiveInstructionsForPrompt(env.db, env.proj);
    assert.equal(active.length, 2);

    const prompt = buildConversationPrompt(
      'hello',
      [],
      'medium',
      { root: env.proj, cwd: env.proj, scope: '' } as Workspace,
      'ask',
      [],
      [],
      false,
      'calm',
      true,
      active.map((r) => ({ title: r.title, content: r.content }))
    );
    assert.match(prompt, /CUSTOM INSTRUCTIONS/);
    assert.match(prompt, /Thai concise/);
    assert.match(prompt, /No migration edits/);

    if (p.ok) {
      assert.equal(toggleInstructionRule(env.db, p.rule.id, false).ok, true);
      assert.equal(getActiveInstructionsForPrompt(env.db, env.proj).length, 1);
      assert.equal(deleteInstructionRule(env.db, p.rule.id).ok, true);
    }

    assert.equal(syncCliInstructionPointers(env.proj).ok, false);
    assert.equal(saveAgentsMd('# AGENTS.md\nFollow rules.\n', env.proj).ok, true);
    const synced = syncCliInstructionPointers(env.proj);
    assert.equal(synced.ok, true);
    if (synced.ok) assert.deepEqual(synced.files, ['CLAUDE.md', 'GEMINI.md', '.github/copilot-instructions.md']);
    assert.ok(fs.existsSync(path.join(env.proj, 'CLAUDE.md')));
    assert.ok(fs.existsSync(path.join(env.proj, 'GEMINI.md')));
    assert.ok(fs.existsSync(path.join(env.proj, '.github', 'copilot-instructions.md')));

    const stAfter = getPluginStudioState(env.db, env.proj, env.home);
    assert.ok(stAfter.projectInstructionFiles.some((f) => f.relativePath === 'CLAUDE.md' && f.pointsToAgents));
    assert.ok(
      stAfter.projectInstructionFiles.some(
        (f) => f.relativePath === '.github/copilot-instructions.md' && f.pointsToAgents
      )
    );
  } finally {
    env.cleanup();
  }
});

test('[happy] [notfound] bundles: save, toggle synced instructions, and delete', async () => {
  const env = await makeTempEnv();
  try {
    const ruleRes = saveInstructionRule(
      env.db,
      { title: 'Use tokens', content: 'Use CSS tokens only.', scope: 'project' },
      env.proj
    );
    assert.equal(ruleRes.ok, true);
    const ruleId = ruleRes.ok ? ruleRes.rule.id : '';

    const saved = savePluginBundle(
      {
        id: 'frontend-kit',
        name: 'Frontend Kit',
        description: 'UI toolkit',
        skills: ['ui-ux-design'],
        mcps: ['ms-learn'],
        instructionIds: [ruleId]
      },
      env.proj
    );
    assert.equal(saved.ok, true);

    const toggledOff = togglePluginBundle(env.db, 'frontend-kit', false, env.proj);
    assert.equal(toggledOff.ok, true);
    assert.equal(getActiveInstructionsForPrompt(env.db, env.proj).length, 0);

    const toggledOn = togglePluginBundle(env.db, 'frontend-kit', true, env.proj);
    assert.equal(toggledOn.ok, true);
    assert.equal(getActiveInstructionsForPrompt(env.db, env.proj).length, 1);

    assert.equal(deletePluginBundle('frontend-kit', env.proj).ok, true);
    assert.equal(deletePluginBundle('missing-bundle', env.proj).ok, false);
  } finally {
    env.cleanup();
  }
});

test('[perf] getPluginStudioState loads quickly across multiple skills, MCPs, and bundles', async () => {
  const env = await makeTempEnv();
  try {
    for (let i = 0; i < 10; i++) {
      saveSkill(
        {
          name: `skill-${i}`,
          description: `Skill ${i}. Use when testing ${i}.`,
          body: `# Skill ${i}`,
          scope: 'project'
        },
        env.proj,
        env.home
      );
    }
    const t0 = performance.now();
    for (let i = 0; i < 20; i++) {
      const st = getPluginStudioState(env.db, env.proj, env.home);
      assert.equal(st.skills.length, 10);
    }
    assert.ok(performance.now() - t0 < 1500);
  } finally {
    env.cleanup();
  }
});
