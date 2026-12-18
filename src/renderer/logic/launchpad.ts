import type { Session } from '../../shared/types/slime-api';
import { folderName } from '../utils/format';

export const MAX_RECENT_CHATS = 3;

export interface LaunchpadPill {
  id: string;
  label: string;
  prompt: string;
  action?: 'pick-project';
}

export interface LaunchpadData {
  hasProject: boolean;
  projectName: string;
  scopeLabel: string;
  mode: 'ask' | 'edit';
  pills: LaunchpadPill[];
  recentSessions: Session[];
}

export interface BuildLaunchpadInput {
  projectPath?: string | null;
  scopePath?: string | null;
  mode?: string | null;
  activeSessionId?: number | null;
  sessions?: Session[] | null;
  maxRecent?: number;
}

const PROJECT_PILLS: LaunchpadPill[] = [
  { id: 'explain', label: 'อธิบายโค้ด', prompt: 'ช่วยอธิบายโครงสร้างและจุดเริ่มต้นของโปรเจกต์นี้ให้หน่อย' },
  { id: 'playbook', label: 'เริ่ม Playbook', prompt: '/playbook ' },
  { id: 'bug', label: 'ตรวจบั๊ก', prompt: 'ช่วยตรวจโค้ดที่เพิ่งแก้ไขล่าสุดว่ามีบั๊กหรือจุดเสี่ยงไหม' },
  { id: 'refactor', label: 'Refactor', prompt: 'ช่วยวางแผน refactor ส่วนที่ซับซ้อนในโปรเจกต์นี้ให้หน่อย' }
];

const NO_PROJECT_PILLS: LaunchpadPill[] = [
  { id: 'pick-project', label: 'เลือกโฟลเดอร์โปรเจกต์', prompt: '', action: 'pick-project' },
  { id: 'ask-general', label: 'ถามเรื่องโค้ดทั่วไป', prompt: 'ช่วยอธิบาย ' },
  { id: 'playbook', label: 'เริ่ม Playbook', prompt: '/playbook ' }
];

export function buildLaunchpadData(input: BuildLaunchpadInput | null | undefined): LaunchpadData {
  const safe = input && typeof input === 'object' ? input : {};
  const projectPath = typeof safe.projectPath === 'string' ? safe.projectPath.trim() : '';
  const hasProject = projectPath.length > 0;
  const scopeRaw = typeof safe.scopePath === 'string' ? safe.scopePath.trim() : '';
  const scopeLabel = scopeRaw || 'all';
  const mode: 'ask' | 'edit' = safe.mode === 'ask' ? 'ask' : 'edit';
  const activeId = safe.activeSessionId ?? null;
  const maxRecent =
    typeof safe.maxRecent === 'number' && Number.isFinite(safe.maxRecent) && safe.maxRecent >= 1
      ? Math.floor(safe.maxRecent)
      : MAX_RECENT_CHATS;

  const list = Array.isArray(safe.sessions) ? safe.sessions : [];
  const recentSessions: Session[] = [];
  if (hasProject) {
    for (const s of list) {
      if (!s || typeof s !== 'object') continue;
      if (s.project_path !== projectPath) continue;
      if (activeId !== null && s.id === activeId) continue;
      if ((s.message_count || 0) <= 0) continue;
      recentSessions.push(s);
      if (recentSessions.length >= maxRecent) break;
    }
  }

  return {
    hasProject,
    projectName: hasProject ? folderName(projectPath) : '',
    scopeLabel,
    mode,
    pills: hasProject ? PROJECT_PILLS : NO_PROJECT_PILLS,
    recentSessions
  };
}
