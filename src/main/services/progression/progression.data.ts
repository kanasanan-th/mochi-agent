import type { CosmeticKey, Rank, SkillUnlock, SkinKey } from '../../types/progression.types';

const RANKS: Rank[] = [
  { minLevel: 1, id: 'slime', name: 'Slime', titleTh: 'สไลม์เริ่มต้น' },
  { minLevel: 5, id: 'named', name: 'Named Slime', titleTh: 'สไลม์ผู้ได้รับนาม' },
  { minLevel: 10, id: 'tempest', name: 'Tempest Slime', titleTh: 'สไลม์แห่งเทมเพสต์' },
  { minLevel: 20, id: 'demon', name: 'Demon Slime', titleTh: 'สไลม์จอมมาร' },
  { minLevel: 35, id: 'sovereign', name: 'True Slime Sovereign', titleTh: 'ราชันย์สไลม์' }
];

const COSMETIC_UNLOCKS: Record<CosmeticKey, number> = {
  darkAura: 2,
  magicRing: 3,
  halo: 5,
  crown: 10,
  prism: 15
};

const COSMETIC_KEYS: readonly CosmeticKey[] = ['darkAura', 'magicRing', 'halo', 'crown', 'prism'];

const SKIN_UNLOCKS: Record<SkinKey, number> = {
  aqua: 1,
  forest: 3,
  ember: 6,
  sakura: 10,
  void: 15
};

const SKIN_KEYS: readonly SkinKey[] = ['aqua', 'forest', 'ember', 'sakura', 'void'];

const SKILL_UNLOCKS: SkillUnlock[] = [
  { id: 'water_blade', name: 'Water Blade', minLevel: 1 },
  { id: 'slime_bullet', name: 'Slime Bullet', minLevel: 2 },
  { id: 'fireball', name: 'Fireball', minLevel: 3 },
  { id: 'steel_thread', name: 'Sticky Steel Thread', minLevel: 5 },
  { id: 'ice_shards', name: 'Ice Shards', minLevel: 7 },
  { id: 'megiddo', name: 'Megiddo', minLevel: 10 },
  { id: 'lightning', name: 'Lightning Strike', minLevel: 13 },
  { id: 'black_hole', name: 'Black Hole', minLevel: 16 },
  { id: 'black_flame', name: 'Black Flame', minLevel: 20 }
];

const HERB_COOLDOWN_MS = 30_000;
const DAILY_CHEST_BONUS = 80;

export {
  RANKS,
  COSMETIC_UNLOCKS,
  COSMETIC_KEYS,
  SKIN_UNLOCKS,
  SKIN_KEYS,
  SKILL_UNLOCKS,
  HERB_COOLDOWN_MS,
  DAILY_CHEST_BONUS
};
