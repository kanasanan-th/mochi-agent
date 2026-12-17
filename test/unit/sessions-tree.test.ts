import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_VISIBLE_PER_GROUP, buildSessionGroups, toggleGroupFlag } from '../../src/renderer/logic/sessions-tree';
import type { Session } from '../../src/shared/types/slime-api';

function makeSession(id: number, project_path: string | null, title = `Chat ${id}`): Session {
  return {
    id,
    title,
    project_path,
    provider: 'demo',
    model: 'slime-mini',
    created_at: 1_700_000_000_000 + id * 1000,
    updated_at: 1_700_000_000_000 + id * 1000,
    message_count: 2
  };
}

test('[happy] groups by project and expands only the current project or active chat group by default', () => {
  const sessions = [
    makeSession(1, 'C:/proj/alpha', 'Alpha 1'),
    makeSession(2, 'C:/proj/beta', 'Beta 1'),
    makeSession(3, 'C:/proj/alpha', 'Alpha 2'),
    makeSession(4, null, 'Loose chat')
  ];

  const groups = buildSessionGroups({
    sessions,
    activeSessionId: 2,
    currentProjectPath: 'C:/proj/beta'
  });

  assert.equal(groups.length, 3);
  assert.equal(groups[0].label, 'alpha');
  assert.equal(groups[0].expanded, false);
  assert.equal(groups[0].visibleSessions.length, 0);
  assert.equal(groups[0].totalCount, 2);

  assert.equal(groups[1].label, 'beta');
  assert.equal(groups[1].expanded, true);
  assert.equal(groups[1].hasActive, true);
  assert.equal(groups[1].visibleSessions.length, 1);

  assert.equal(groups[2].label, 'No project');
  assert.equal(groups[2].expanded, false);
});

test('[happy] limits expanded groups to 5 chats by default and toggles Show more / Show less', () => {
  const sessions = Array.from({ length: 8 }, (_, i) => makeSession(i + 1, 'C:/proj/app', `Chat ${i + 1}`));
  const initial = buildSessionGroups({ sessions, activeSessionId: 1, currentProjectPath: 'C:/proj/app' });

  assert.equal(initial.length, 1);
  assert.equal(initial[0].visibleSessions.length, DEFAULT_VISIBLE_PER_GROUP);
  assert.equal(initial[0].hiddenCount, 3);
  assert.equal(initial[0].showAll, false);
  assert.equal(initial[0].canToggleMore, true);

  const showAllOverrides = toggleGroupFlag({}, initial[0].key, initial[0].showAll);
  const expanded = buildSessionGroups({
    sessions,
    activeSessionId: 1,
    currentProjectPath: 'C:/proj/app',
    showAllOverrides
  });
  assert.equal(expanded[0].visibleSessions.length, 8);
  assert.equal(expanded[0].hiddenCount, 0);
  assert.equal(expanded[0].showAll, true);
  assert.equal(expanded[0].canToggleMore, true);

  const collapsedOverrides = toggleGroupFlag({}, expanded[0].key, expanded[0].expanded);
  const collapsed = buildSessionGroups({
    sessions,
    activeSessionId: 1,
    currentProjectPath: 'C:/proj/app',
    expandedOverrides: collapsedOverrides
  });
  assert.equal(collapsed[0].expanded, false);
  assert.equal(collapsed[0].visibleSessions.length, 0);
  assert.equal(collapsed[0].canToggleMore, false);
});

test('[happy] search auto-expands matching groups and shows all matches without losing overrides', () => {
  const sessions = [
    ...Array.from({ length: 7 }, (_, i) => makeSession(i + 1, 'C:/proj/alpha', `Fix bug ${i + 1}`)),
    makeSession(99, 'C:/proj/beta', 'Other topic')
  ];
  const expandedOverrides = { 'C:/proj/alpha': false };

  const duringSearch = buildSessionGroups({
    sessions,
    query: 'fix bug',
    expandedOverrides
  });
  assert.equal(duringSearch.length, 1);
  assert.equal(duringSearch[0].expanded, true);
  assert.equal(duringSearch[0].visibleSessions.length, 7);
  assert.equal(duringSearch[0].canToggleMore, false);

  const afterSearch = buildSessionGroups({
    sessions,
    query: '',
    expandedOverrides
  });
  assert.equal(afterSearch[0].expanded, false);
});

test('[edge] expands the first group when neither active chat nor current project matches any group', () => {
  const sessions = [makeSession(1, 'C:/proj/one'), makeSession(2, 'C:/proj/two')];
  const groups = buildSessionGroups({
    sessions,
    activeSessionId: 999,
    currentProjectPath: 'C:/proj/other'
  });

  assert.equal(groups[0].expanded, true);
  assert.equal(groups[1].expanded, false);
});

test('[edge] auto-reveals active session when it sits beyond the first 5 chats and tracks running status', () => {
  const sessions = Array.from({ length: 8 }, (_, i) => makeSession(i + 1, 'C:/proj/app'));
  const groups = buildSessionGroups({
    sessions,
    activeSessionId: 7,
    runningSessionIds: new Set([8])
  });

  assert.equal(groups[0].expanded, true);
  assert.equal(groups[0].showAll, true);
  assert.equal(groups[0].visibleSessions.length, 8);
  assert.equal(groups[0].hasRunning, true);
});

test('[edge] does not show toggle button when a group has 5 or fewer chats', () => {
  const sessions = Array.from({ length: 5 }, (_, i) => makeSession(i + 1, 'C:/proj/small'));
  const groups = buildSessionGroups({ sessions, activeSessionId: 1 });
  assert.equal(groups[0].visibleSessions.length, 5);
  assert.equal(groups[0].hiddenCount, 0);
  assert.equal(groups[0].canToggleMore, false);
});

test('[error] handles malformed inputs and non-positive limits safely without crashing', () => {
  const badList = [null, undefined, makeSession(1, 'C:/proj/ok')] as unknown as Session[];
  const groups = buildSessionGroups({
    sessions: badList,
    limitPerGroup: -10,
    query: undefined
  });
  assert.equal(groups.length, 1);
  assert.equal(groups[0].visibleSessions.length, 1);

  assert.deepEqual(buildSessionGroups({ sessions: null as unknown as Session[] }), []);
});

test('[notfound] returns an empty list when no saved chats match the search query', () => {
  const sessions = [makeSession(1, 'C:/proj/alpha', 'Hello world')];
  const groups = buildSessionGroups({ sessions, query: 'does-not-exist-xyz' });
  assert.deepEqual(groups, []);
});

test('[perf] groups and slices 2,000 sessions across 50 projects in O(n) within budget', () => {
  const sessions: Session[] = [];
  for (let i = 0; i < 2000; i++) {
    sessions.push(makeSession(i + 1, `C:/projects/repo-${i % 50}`, `Task number ${i + 1}`));
  }
  const running = new Set<number>([10, 500, 1999]);
  const t0 = performance.now();
  const groups = buildSessionGroups({
    sessions,
    activeSessionId: 1,
    currentProjectPath: 'C:/projects/repo-0',
    runningSessionIds: running
  });
  const elapsed = performance.now() - t0;

  assert.equal(groups.length, 50);
  assert.equal(groups[0].visibleSessions.length, DEFAULT_VISIBLE_PER_GROUP);
  assert.equal(groups[0].hiddenCount, 35);
  assert.ok(elapsed < 100, `expected < 100ms, got ${elapsed.toFixed(1)}ms`);
});
