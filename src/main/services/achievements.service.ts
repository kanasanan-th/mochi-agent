/* Achievement definitions for Mochi. Pure data + pure functions: progression.service.ts
   owns the state and decides when to award them. */
//
/* Every achievement is "a number on the state reaching a target", which keeps
   progress bars trivial and makes them easy to test. */

import type {
  AchievementCategory,
  AchievementDef,
  AchievementProgress,
  AchievementUI,
  Bestiary,
  EventIds,
  MonsterDef,
  ProgressState
} from '../types/progression.types';

const MONSTERS: MonsterDef[] = [
  { id: 'swee', name: 'Swee' },
  { id: 'ghost', name: 'Ghost' },
  { id: 'golem', name: 'Golem' },
  { id: 'bat', name: 'Bat Beastman' },
  { id: 'dragon', name: 'Dragon' }
];
const BOSSES: string[] = ['bat', 'dragon'];
const SKILL_IDS: string[] = [
  'water_blade',
  'slime_bullet',
  'fireball',
  'steel_thread',
  'ice_shards',
  'megiddo',
  'lightning',
  'black_hole',
  'black_flame'
];
const FOOD_KINDS: string[] = ['herb', 'berry', 'mushroom', 'crystal'];

const CATEGORIES: AchievementCategory[] = [
  { id: 'journey', name: 'การเดินทาง' },
  { id: 'battle', name: 'ต่อสู้' },
  { id: 'skill', name: 'สกิล' },
  { id: 'growth', name: 'การเติบโต' },
  { id: 'daily', name: 'ความสม่ำเสมอ' },
  { id: 'life', name: 'ชีวิตในทุ่งหญ้า' }
];

const sum = (obj: Record<string, number> | undefined): number => Object.values(obj || {}).reduce((a, b) => a + b, 0);
const distinct = (obj: Record<string, number> | undefined): number =>
  Object.values(obj || {}).filter((n) => n > 0).length;

const defs: AchievementDef[] = [];
function ach(
  id: string,
  category: AchievementDef['category'],
  name: string,
  desc: string,
  metric: AchievementDef['metric'],
  target: number,
  reward: number,
  extra: { secret?: boolean } = {}
): void {
  defs.push({ id, category, name, desc, metric, target, reward, secret: Boolean(extra.secret) });
}

// Journey: using Mochi
ach('first_words', 'journey', 'คำแรก', 'ส่งข้อความแรกให้ Mochi', (s) => s.counters.prompts, 1, 10);
ach('talk_25', 'journey', 'คู่หูคุยเก่ง', 'ส่งงานสำเร็จ 25 ครั้ง', (s) => s.counters.prompts, 25, 40);
ach('talk_100', 'journey', 'ผู้ใช้ประจำ', 'ส่งงานสำเร็จ 100 ครั้ง', (s) => s.counters.prompts, 100, 90);
ach('talk_500', 'journey', 'คู่หูตลอดกาล', 'ส่งงานสำเร็จ 500 ครั้ง', (s) => s.counters.prompts, 500, 250);
ach('first_edit', 'journey', 'ช่างฝีมือ', 'ให้ Mochi แก้ไฟล์เป็นครั้งแรก', (s) => s.counters.fileEdits, 1, 20);
ach('edit_25', 'journey', 'มือแก้โค้ด', 'งานแก้ไฟล์สำเร็จ 25 ครั้ง', (s) => s.counters.fileEdits, 25, 70);
ach('files_50', 'journey', 'นักเปลี่ยนแปลง', 'แก้ไฟล์สะสม 50 ไฟล์', (s) => s.counters.filesChanged, 50, 60);
ach('files_250', 'journey', 'ผู้ปรับโครงสร้าง', 'แก้ไฟล์สะสม 250 ไฟล์', (s) => s.counters.filesChanged, 250, 150);
ach('listener', 'journey', 'ผู้ฟังที่ดี', 'กดปุ่มจากคำแนะนำของ Mochi เป็นครั้งแรก', (s) => s.counters.insights, 1, 15);
ach('advisee', 'journey', 'รับฟังคำแนะนำ', 'ทำตามคำแนะนำของ Mochi 10 ครั้ง', (s) => s.counters.insights, 10, 60);

// Battle: the bestiary
for (const m of MONSTERS) {
  ach(
    `slay_${m.id}`,
    'battle',
    `ผู้ล้ม ${m.name}`,
    `ชนะ ${m.name} เป็นครั้งแรก`,
    (s) => s.bestiary.monsters[m.id] || 0,
    1,
    BOSSES.includes(m.id) ? 50 : 20
  );
}
ach(
  'bestiary_all',
  'battle',
  'นักล่าตำรามอนสเตอร์',
  'ชนะมอนสเตอร์ครบทุกชนิด',
  (s) => distinct(s.bestiary.monsters),
  MONSTERS.length,
  120
);
ach('victor_25', 'battle', 'ผู้พิชิต', 'ชนะการต่อสู้ 25 ครั้ง', (s) => s.counters.battlesWon, 25, 60);
ach('victor_100', 'battle', 'จอมสังหาร', 'ชนะการต่อสู้ 100 ครั้ง', (s) => s.counters.battlesWon, 100, 160);
ach(
  'boss_hunter',
  'battle',
  'นักล่าบอส',
  'ล้มบอส 10 ตัว',
  (s) => BOSSES.reduce((a, id) => a + (s.bestiary.monsters[id] || 0), 0),
  10,
  120
);
ach('dragon_slayer', 'battle', 'ผู้สังหารมังกร', 'ล้มมังกร 5 ตัว', (s) => s.bestiary.monsters.dragon || 0, 5, 140);
ach('comeback', 'battle', 'ล้มแล้วลุก', 'ทำงานสำเร็จหลังจากงานที่ล้มเหลว', (s) => s.counters.comebacks, 1, 30);

// Skills
ach('arsenal_3', 'skill', 'คลังอาวุธ', 'ใช้สกิลที่ต่างกัน 3 แบบ', (s) => distinct(s.bestiary.skills), 3, 30);
ach('arsenal_6', 'skill', 'จอมเวท', 'ใช้สกิลที่ต่างกัน 6 แบบ', (s) => distinct(s.bestiary.skills), 6, 90);
ach('arsenal_all', 'skill', 'ปรมาจารย์สกิล', 'ใช้สกิลครบทุกแบบ', (s) => distinct(s.bestiary.skills), SKILL_IDS.length, 220);
ach('casts_100', 'skill', 'มือร่ายเวท', 'ร่ายสกิลสะสม 100 ครั้ง', (s) => sum(s.bestiary.skills), 100, 80);
ach('casts_500', 'skill', 'พายุเวท', 'ร่ายสกิลสะสม 500 ครั้ง', (s) => sum(s.bestiary.skills), 500, 200);
ach('pyro', 'skill', 'นักเผา', 'ใช้ Fireball 25 ครั้ง', (s) => s.bestiary.skills.fireball || 0, 25, 60);
ach('void_walker', 'skill', 'ผู้เรียกหลุมดำ', 'ใช้ Black Hole 10 ครั้ง', (s) => s.bestiary.skills.black_hole || 0, 10, 100);
ach('dojo', 'skill', 'ศิษย์สำนัก', 'ซ้อมสกิลกับเป้าฝึก 10 ครั้ง', (s) => s.counters.practices, 10, 50);

// Growth: level and rank
ach('lv_5', 'growth', 'ได้รับนาม', 'ถึงเลเวล 5', (s) => s.level, 5, 40);
ach('lv_10', 'growth', 'สไลม์แห่งเทมเพสต์', 'ถึงเลเวล 10', (s) => s.level, 10, 80);
ach('lv_20', 'growth', 'จอมมาร', 'ถึงเลเวล 20', (s) => s.level, 20, 160);
ach('lv_35', 'growth', 'ราชันย์สไลม์', 'ถึงเลเวล 35', (s) => s.level, 35, 320);

// Daily: showing up
ach('streak_3', 'daily', 'เริ่มติดลม', 'ใช้งานต่อเนื่อง 3 วัน', (s) => s.maxStreak, 3, 30);
ach('streak_7', 'daily', 'หนึ่งสัปดาห์เต็ม', 'ใช้งานต่อเนื่อง 7 วัน', (s) => s.maxStreak, 7, 80);
ach('streak_14', 'daily', 'นิสัยที่ดี', 'ใช้งานต่อเนื่อง 14 วัน', (s) => s.maxStreak, 14, 150);
ach('streak_30', 'daily', 'ไม่เคยขาด', 'ใช้งานต่อเนื่อง 30 วัน', (s) => s.maxStreak, 30, 300);
ach('chest_1', 'daily', 'หีบรายวัน', 'ทำภารกิจรายวันครบทั้ง 3 ข้อ', (s) => s.counters.dailyChests, 1, 30);
ach('chest_7', 'daily', 'นักภารกิจ', 'ทำภารกิจรายวันครบ 7 วัน', (s) => s.counters.dailyChests, 7, 140);
ach('night_owl', 'daily', 'นกฮูกกลางคืน', 'ทำงานสำเร็จช่วงตี 1 ถึงตี 5 จำนวน 5 ครั้ง', (s) => s.counters.lateNight, 5, 40, {
  secret: true
});
ach('early_bird', 'daily', 'นกตื่นเช้า', 'ทำงานสำเร็จช่วง 5 โมงเช้าถึง 8 โมงจำนวน 5 ครั้ง', (s) => s.counters.earlyBird, 5, 40, {
  secret: true
});

// Life on the meadow: eating and idling
ach('snack', 'life', 'ของว่างยามบ่าย', 'กินสมุนไพรครั้งแรก', (s) => s.bestiary.foods.herb || 0, 1, 10);
ach('herbivore', 'life', 'สายกินพืช', 'กินสมุนไพร 30 ครั้ง', (s) => s.bestiary.foods.herb || 0, 30, 70);
ach('gourmet', 'life', 'นักชิมตัวยง', 'ลองกินครบทั้ง 4 ชนิด', (s) => distinct(s.bestiary.foods), FOOD_KINDS.length, 60, {
  secret: true
});
ach('crystal_5', 'life', 'นักสะสมผลึก', 'กินผลึกข้อมูล 5 ชิ้น', (s) => s.bestiary.foods.crystal || 0, 5, 90);
ach('berry_lover', 'life', 'คนรักเบอร์รี่', 'กินเบอร์รี่ 10 ลูก', (s) => s.bestiary.foods.berry || 0, 10, 40);

const ACHIEVEMENTS: AchievementDef[] = defs;

// Counters that events may touch, so unknown ids from the UI are ignored.
const EVENT_IDS: EventIds = {
  monster: new Set(MONSTERS.map((m) => m.id)),
  skill: new Set(SKILL_IDS),
  food: new Set(FOOD_KINDS)
};

function emptyBestiary(): Bestiary {
  return { monsters: {}, skills: {}, foods: {} };
}

// Progress of one achievement for a state: { value, target, done }.
function progressOf(def: AchievementDef, state: ProgressState): AchievementProgress {
  const raw = Number(def.metric(state)) || 0;
  const value = Math.max(0, Math.min(def.target, Math.floor(raw)));
  return { value, target: def.target, done: raw >= def.target };
}

// Achievements the state has now earned but not yet been given.
function newlyEarned(state: ProgressState): AchievementDef[] {
  const have = state.achievements || {};
  return ACHIEVEMENTS.filter((d) => !have[d.id] && progressOf(d, state).done);
}

// The list shown in the UI. Locked secret achievements hide their details.
function listForUI(state: ProgressState): AchievementUI[] {
  const have = state.achievements || {};
  return ACHIEVEMENTS.map((d) => {
    const p = progressOf(d, state);
    const unlockedAt = have[d.id] || 0;
    const hidden = d.secret && !unlockedAt;
    return {
      id: d.id,
      category: d.category,
      name: hidden ? '???' : d.name,
      desc: hidden ? 'ความสำเร็จลับ — ลองใช้ Mochi ไปเรื่อยๆ แล้วจะรู้เอง' : d.desc,
      reward: d.reward,
      value: hidden ? 0 : p.value,
      target: hidden ? 1 : p.target,
      unlockedAt,
      secret: d.secret
    };
  });
}

export {
  ACHIEVEMENTS,
  CATEGORIES,
  MONSTERS,
  BOSSES,
  SKILL_IDS,
  FOOD_KINDS,
  EVENT_IDS,
  emptyBestiary,
  progressOf,
  newlyEarned,
  listForUI
};
