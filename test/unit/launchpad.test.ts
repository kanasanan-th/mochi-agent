import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_RECENT_CHATS, buildLaunchpadData } from '../../src/renderer/logic/launchpad';
import type { Session } from '../../src/shared/types/slime-api';

function makeSession(id: number, project_path: string | null, message_count = 3, title = `Chat ${id}`): Session {
  return {
    id,
    title,
    project_path,
    provider: 'demo',
    model: 'slime-mini',
    created_at: 1_700_000_000_000 + id * 1000,
    updated_at: 1_700_000_000_000 + id * 1000,
    message_count
  };
}

test('[happy] builds project launchpad with 4 pills and up to 3 recent non-empty chats', () => {
  const sessions = [
    makeSession(10, 'C:/proj/ai-pet', 0, 'New chat'),
    makeSession(9, 'C:/proj/ai-pet', 4, 'Fix chats menu'),
    makeSession(8, 'C:/proj/other', 5, 'Other repo'),
    makeSession(7, 'C:/proj/ai-pet', 2, 'Add spotlight'),
    makeSession(6, 'C:/proj/ai-pet', 6, 'RPG effects'),
    makeSession(5, 'C:/proj/ai-pet', 1, 'Oldest chat')
  ];

  const data = buildLaunchpadData({
    projectPath: 'C:/proj/ai-pet',
    scopePath: 'src/renderer',
    mode: 'ask',
    activeSessionId: 10,
    sessions
  });

  assert.equal(data.hasProject, true);
  assert.equal(data.projectName, 'ai-pet');
  assert.equal(data.scopeLabel, 'src/renderer');
  assert.equal(data.mode, 'ask');
  assert.equal(data.pills.length, 4);
  assert.equal(data.recentSessions.length, MAX_RECENT_CHATS);
  assert.deepEqual(
    data.recentSessions.map((s) => s.id),
    [9, 7, 6]
  );
});

test('[edge] handles no-project mode, empty scope, and skips zero-message chats', () => {
  const noProj = buildLaunchpadData({
    projectPath: '',
    scopePath: '',
    mode: 'edit',
    sessions: [makeSession(1, 'C:/proj/ai-pet', 5)]
  });
  assert.equal(noProj.hasProject, false);
  assert.equal(noProj.scopeLabel, 'all');
  assert.equal(noProj.pills[0].action, 'pick-project');
  assert.deepEqual(noProj.recentSessions, []);

  const onlyEmpty = buildLaunchpadData({
    projectPath: 'C:/proj/ai-pet',
    sessions: [makeSession(1, 'C:/proj/ai-pet', 0), makeSession(2, 'C:/proj/ai-pet', 0)]
  });
  assert.deepEqual(onlyEmpty.recentSessions, []);
});

test('[error] handles nullish input, non-array sessions and bad limits safely', () => {
  const empty = buildLaunchpadData(null);
  assert.equal(empty.hasProject, false);
  assert.deepEqual(empty.recentSessions, []);

  const bad = buildLaunchpadData({
    projectPath: 'C:/proj/ok',
    sessions: [null, makeSession(1, 'C:/proj/ok', 2)] as unknown as Session[],
    maxRecent: -5
  });
  assert.equal(bad.recentSessions.length, 1);
});

test('[notfound] returns empty recentSessions when no saved chats belong to the current project', () => {
  const data = buildLaunchpadData({
    projectPath: 'C:/proj/brand-new',
    sessions: [makeSession(1, 'C:/proj/other', 4), makeSession(2, null, 2)]
  });
  assert.deepEqual(data.recentSessions, []);
});

test('[perf] filters 2,000 sessions in O(n) within budget', () => {
  const sessions: Session[] = [];
  for (let i = 0; i < 2000; i++) {
    sessions.push(makeSession(i + 1, i > 1995 ? 'C:/proj/target' : 'C:/proj/other', 3));
  }
  const t0 = performance.now();
  const data = buildLaunchpadData({ projectPath: 'C:/proj/target', sessions });
  const elapsed = performance.now() - t0;

  assert.equal(data.recentSessions.length, 3);
  assert.ok(elapsed < 50, `expected < 50ms, got ${elapsed.toFixed(1)}ms`);
});

test('[edge] preserves special characters in project folder and chat titles as plain text', () => {
  const data = buildLaunchpadData({
    projectPath: 'C:/proj/my <app> "v2"',
    sessions: [makeSession(1, 'C:/proj/my <app> "v2"', 2, 'Title with <b> & "quotes"')]
  });
  assert.equal(data.projectName, 'my <app> "v2"');
  assert.equal(data.recentSessions[0].title, 'Title with <b> & "quotes"');
});
