import * as THREE from 'three';

/* Tuning constants for the slime scene. */

// Seconds without any mouse movement or activity before the slime naps.
export const SLEEP_AFTER = 45;
export const LOOK_HOME = new THREE.Vector2(0, -0.1);
export const LOOK_TMP = new THREE.Vector2();
/* Battle staging: the slime shrinks to BATTLE_SLIME_SCALE so both monsters tower
   over it, and the two stand apart so the wide camera can frame them together. */
export const MONSTER_X = 1.15;
export const BOSS_X = 1.35;
export const SLIME_BATTLE_X = -0.78;
export const BATTLE_SLIME_SCALE = 0.55;
// Camera distance multipliers that keep the slime close to the same on-screen size when idle and in a fight.
export const IDLE_DISTANCE = 1.2;
export const BATTLE_DISTANCE = 0.88;
/* Scene intro: the arena and monster grow in with a little overshoot,
   and the slime warps in on a column of light. */
export const INTRO_FOREST = 0.55;
export const INTRO_MONSTER_DELAY = 0.3;
export const INTRO_MONSTER = 0.6;
export const INTRO_SLIME_DELAY = 0.25;
export const INTRO_SLIME = 0.5;
export const INTRO_TOTAL = 1.5;
export const FOREST_WIDTH = 4.3;
export const FOREST_POS = { x: 0.3, y: -0.06, z: 0.0 };

/* How long each idle fidget lasts, in seconds. */
export const FIDGET_DURATIONS: Record<string, number> = {
  look: 2.6,
  stretch: 1.6,
  yawn: 2.2,
  bubbles: 0.2,
  wiggle: 1.4,
  peek: 3.0,
  hop2: 1.3,
  sneeze: 1.7
};

/* Seconds after a cast at which the older sprite skills land their hit. */
export const SKILL_HIT_DELAY: Record<string, number> = {
  water_blade: 0.34,
  steel_thread: 0.12,
  black_flame: 0.1,
  megiddo: 0.14
};

/* Skills that kick the camera hard when they leave the slime. */
export const HEAVY_CAST_SKILLS: readonly string[] = ['megiddo', 'black_hole', 'lightning'];

/* Skills offered per kind of work, in priority order. */
export const SKILLS_BY_EFFORT: Record<'high' | 'edit' | 'default', readonly string[]> = {
  high: ['megiddo', 'black_hole', 'black_flame', 'lightning', 'fireball'],
  edit: ['steel_thread', 'fireball', 'ice_shards', 'slime_bullet', 'lightning'],
  default: ['water_blade', 'slime_bullet', 'fireball', 'ice_shards']
};
