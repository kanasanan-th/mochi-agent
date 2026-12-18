import type { Session } from '../../shared/types/slime-api';
import { folderName } from '../utils/format';

export const DEFAULT_VISIBLE_PER_GROUP = 5;

export interface SessionGroupView {
  key: string;
  projectPath: string;
  label: string;
  sessions: Session[];
  visibleSessions: Session[];
  totalCount: number;
  hiddenCount: number;
  expanded: boolean;
  showAll: boolean;
  canToggleMore: boolean;
  hasActive: boolean;
  hasRunning: boolean;
}

export interface BuildSessionGroupsInput {
  sessions: Session[];
  query?: string;
  activeSessionId?: number | null;
  currentProjectPath?: string | null;
  runningSessionIds?: ReadonlySet<number>;
  expandedOverrides?: Record<string, boolean>;
  showAllOverrides?: Record<string, boolean>;
  limitPerGroup?: number;
}

function normalizeLimit(limit: unknown): number {
  const n = Math.floor(Number(limit));
  return Number.isFinite(n) && n >= 1 ? n : DEFAULT_VISIBLE_PER_GROUP;
}

export function toggleGroupFlag(
  overrides: Record<string, boolean>,
  key: string,
  currentEffectiveValue: boolean
): Record<string, boolean> {
  return { ...overrides, [key]: !currentEffectiveValue };
}

/* Groups saved chats by project path (newest group first) and computes which
   groups are expanded and how many chats are visible per group. */
export function buildSessionGroups(input: BuildSessionGroupsInput): SessionGroupView[] {
  const list = Array.isArray(input.sessions) ? input.sessions : [];
  if (!list.length) return [];

  const q = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
  const isSearching = q.length > 0;
  const activeId = input.activeSessionId ?? null;
  const currentProject = typeof input.currentProjectPath === 'string' ? input.currentProjectPath : '';
  const running = input.runningSessionIds ?? new Set<number>();
  const expandedOverrides = input.expandedOverrides ?? {};
  const showAllOverrides = input.showAllOverrides ?? {};
  const limit = normalizeLimit(input.limitPerGroup ?? DEFAULT_VISIBLE_PER_GROUP);

  const grouped = new Map<string, Session[]>();
  for (const s of list) {
    if (!s || typeof s !== 'object') continue;
    const projectPath = typeof s.project_path === 'string' ? s.project_path : '';
    if (isSearching) {
      const hay = `${s.title || ''} ${projectPath ? folderName(projectPath) : 'no project'}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    let bucket = grouped.get(projectPath);
    if (!bucket) {
      bucket = [];
      grouped.set(projectPath, bucket);
    }
    bucket.push(s);
  }

  if (!grouped.size) return [];

  const entries = Array.from(grouped.entries()).map(([projectPath, sessions]) => {
    const activeIndex = activeId !== null ? sessions.findIndex((s) => s.id === activeId) : -1;
    const hasActive = activeIndex !== -1;
    const hasRunning = sessions.some((s) => running.has(s.id));
    const isCurrentProject = currentProject !== '' && projectPath === currentProject;
    return { projectPath, sessions, activeIndex, hasActive, hasRunning, isCurrentProject };
  });

  const anyDefaultMatch = entries.some((e) => e.hasActive || e.isCurrentProject);

  return entries.map((entry, idx) => {
    const key = entry.projectPath;
    const defaultExpanded = entry.hasActive || entry.isCurrentProject || (!anyDefaultMatch && idx === 0);
    const hasExplicitExpanded = Object.prototype.hasOwnProperty.call(expandedOverrides, key);
    const expanded = isSearching ? true : hasExplicitExpanded ? Boolean(expandedOverrides[key]) : defaultExpanded;

    const totalCount = entry.sessions.length;
    const activeBeyondLimit = entry.activeIndex >= limit;
    const hasExplicitShowAll = Object.prototype.hasOwnProperty.call(showAllOverrides, key);
    const showAll = isSearching ? true : hasExplicitShowAll ? Boolean(showAllOverrides[key]) : activeBeyondLimit;

    const visibleSessions = !expanded ? [] : showAll ? entry.sessions : entry.sessions.slice(0, limit);
    const hiddenCount = expanded ? Math.max(0, totalCount - visibleSessions.length) : 0;
    const canToggleMore = expanded && !isSearching && totalCount > limit;

    return {
      key,
      projectPath: entry.projectPath,
      label: entry.projectPath ? folderName(entry.projectPath) : 'No project',
      sessions: entry.sessions,
      visibleSessions,
      totalCount,
      hiddenCount,
      expanded,
      showAll,
      canToggleMore,
      hasActive: entry.hasActive,
      hasRunning: entry.hasRunning
    };
  });
}
