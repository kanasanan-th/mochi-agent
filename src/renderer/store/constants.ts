import type { Effort } from '../../shared/types/slime-api';
import type { UiTab } from '../types/ui';

const UI_TABS: UiTab[] = ['chat', 'jobs', 'history', 'achievements', 'productivity', 'plugins'];
export const isUiTab = (value: string): value is UiTab => UI_TABS.some((t) => t === value);

export const STATUS_COLORS: Record<string, string> = {
  idle: '#8fd0f4',
  dragging: '#9fdcf8',
  thinking: '#a3b9f1',
  thinking_high: '#ffcf6a',
  happy: '#8fe0d6',
  excited: '#ffe09a',
  confused: '#c0b2f2',
  error: '#f0857a'
};
export const EFFORT_OPTIONS: { id: Effort; label: string; level: number; hint: string }[] = [
  { id: 'low', label: 'Low', level: 1, hint: 'fast' },
  { id: 'medium', label: 'Medium', level: 2, hint: 'balanced' },
  { id: 'high', label: 'High', level: 3, hint: 'thorough' }
];
export const LOG_TAGS: Record<string, string> = {
  start: 'job',
  run: 'run',
  scope: 'scope',
  info: 'info',
  diag: 'cli',
  out: 'out',
  ok: 'ok',
  err: 'error',
  warn: 'warn'
};
export const SKILL_NAMES: Record<string, string> = {
  water_blade: 'Water Blade',
  slime_bullet: 'Slime Bullet',
  fireball: 'Fireball',
  steel_thread: 'Sticky Steel Thread',
  ice_shards: 'Ice Shards',
  megiddo: 'Megiddo',
  lightning: 'Lightning Strike',
  black_hole: 'Black Hole',
  black_flame: 'Black Flame'
};
// Treats other than the herb: a little reaction in the bubble, no XP.
export const FOOD_LINES: Record<string, string> = {
  berry: 'หวานเจี๊ยบ! เบอร์รี่สีม่วงอร่อยจัง',
  mushroom: 'ฟู่ว! เห็ดนี้ทำให้ตัวผมกระโดดเด้งเลย',
  crystal: 'ผลึกข้อมูล! พลังเต็มเปี่ยม ขอลองสกิลหน่อย'
};
// Files given to Mochi as context for the next message ---------------------------
export const MAX_ATTACHED = 8;
// ---------------------------------------------------------------------------
// Achievements: events batched to the engine, unlock announcements, the view
// ---------------------------------------------------------------------------
export const MONSTER_INFO = [
  { id: 'swee', name: 'Swee', boss: false },
  { id: 'ghost', name: 'Ghost', boss: false },
  { id: 'golem', name: 'Golem', boss: false },
  { id: 'bat', name: 'Bat Beastman', boss: true },
  { id: 'dragon', name: 'Dragon', boss: true }
];
export const SKILL_LEVELS: Record<string, number> = {
  water_blade: 1,
  slime_bullet: 2,
  fireball: 3,
  steel_thread: 5,
  ice_shards: 7,
  megiddo: 10,
  lightning: 13,
  black_hole: 16,
  black_flame: 20
};
