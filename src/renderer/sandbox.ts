import { SlimeScene } from './scene/slime3d';
import { $, byId, query } from './utils/dom';

const canvas = byId('sandbox-canvas', HTMLCanvasElement);
const slime = new SlimeScene(canvas);
window.__slime = slime;

/* Debug helpers for reviewing VFX frame by frame (used from the browser console).
   Time is fixed at 1/30 s per frame so frames are comparable at any real FPS.
   Time control shared by the Battle Lab (speed / pause / step) and the frame reviewer. */
const origDelta = slime.clock.getDelta.bind(slime.clock);
const timeCtl = { speed: 1, fixed: false, step: 0 };
slime.clock.getDelta = () => {
  const d = origDelta();
  if (timeCtl.fixed) return 1 / 30;
  if (timeCtl.speed === 0) {
    const s = timeCtl.step;
    timeCtl.step = 0;
    return s;
  }
  return d * timeCtl.speed;
};
window.__review = async (id, times, mon = 'golem', cols = 2, pos = '50% 55%') => {
  timeCtl.fixed = true;
  slime.startBattle({ mode: 'edit', effort: 'medium', unlockedSkills: [id], skill: id, monster: mon });
  slime.battle.castTimer = 99;
  while (slime.intro) await new Promise((r) => requestAnimationFrame(r));
  for (let i = 0; i < 20; i++) await new Promise((r) => requestAnimationFrame(r));
  slime._spawnSkillFx(id);
  document.getElementById('dbgsheet')?.remove();
  const ov = document.createElement('div');
  ov.id = 'dbgsheet';
  const W = innerWidth;
  const H = innerHeight;
  ov.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;background:#111;z-index:99999;display:flex;flex-wrap:wrap;`;
  document.body.appendChild(ov);
  const t0 = slime.vfx.t;
  const imgs = [];
  for (const t of times) {
    while (slime.vfx.t - t0 < t) await new Promise((r) => requestAnimationFrame(r));
    slime.renderer.render(slime.scene, slime.camera);
    const im = new Image();
    im.src = canvas.toDataURL('image/png');
    im.style.cssText = `width:${W / cols}px;height:${H / Math.ceil(times.length / cols)}px;object-fit:cover;object-position:${pos};`;
    imgs.push(im);
  }
  imgs.forEach((i) => ov.appendChild(i));
  timeCtl.fixed = false;
};
// Captures frames at the given game times (seconds from now) into a contact sheet.
window.__shots = async (times, cols = 2, pos = '50% 55%') => {
  timeCtl.fixed = true;
  document.getElementById('dbgsheet')?.remove();
  const ov = document.createElement('div');
  ov.id = 'dbgsheet';
  const W = innerWidth;
  const H = innerHeight;
  ov.style.cssText = `position:fixed;left:0;top:0;width:${W}px;height:${H}px;background:#111;z-index:99999;display:flex;flex-wrap:wrap;`;
  document.body.appendChild(ov);
  const t0 = slime.vfx.t;
  const imgs = [];
  for (const t of times) {
    while (slime.vfx.t - t0 < t) await new Promise((r) => requestAnimationFrame(r));
    slime.renderer.render(slime.scene, slime.camera);
    const im = new Image();
    im.src = canvas.toDataURL('image/png');
    im.style.cssText = `width:${W / cols}px;height:${H / Math.ceil(times.length / cols)}px;object-fit:cover;object-position:${pos};`;
    imgs.push(im);
  }
  imgs.forEach((i) => ov.appendChild(i));
  timeCtl.fixed = false;
};
window.__sheetOff = () => document.getElementById('dbgsheet')?.remove();
slime.renderer.setSize(300, 300, false);

// Track mouse over stage so eye tracking works live in sandbox
window.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  const nx = (e.clientX - (r.left + r.width / 2)) / (r.width * 1.4);
  const ny = -((e.clientY - (r.top + r.height / 2)) / (r.height * 1.4));
  slime.updateCursor(nx, ny);
});

const prefs = {
  meadow: true,
  battle: true,
  cosmetics: { darkAura: false, magicRing: false, halo: false, crown: false, prism: false }
};
const syncPrefs = () => slime.setRpgPrefs(prefs);
syncPrefs();

function resetSlime() {
  slime.finishBattle(false, true);
  slime.setSpeaking(false);
  slime.sleeping = false;
  slime.fidget = null;
  slime.herbVisible = false;
  if (slime.herb) slime.herb.visible = false;
  slime.grazingTuft = null;
  slime.setState('idle', { effort: 'medium' });
}

/* One animation or behaviour the lab can replay. `_el` is its card, set when the cards are built. */
interface LabItem {
  id: string;
  name: string;
  when: string;
  run: () => void;
  _el?: HTMLElement;
}

const GROUPS: { title: string; items: LabItem[] }[] = [
  {
    title: '1. สถานะหลัก & การเคลื่อนไหว (Core States)',
    items: [
      {
        id: 'idle_hop',
        name: 'Idle + Elastic Hop (กระโดดเดินเล่น)',
        when: 'เกิดตอนว่าง (ไม่หลับ): สไลม์จะหันหน้าไปทิศที่เดินแล้วกระโดดเด้งดึ๋งแบบมีแรงเฉื่อยซ้าย–ขวาบนทุ่งหญ้า และนิ่งสงบตอนหยุด',
        run: () => {
          resetSlime();
          slime.strollTarget = slime.strollX >= 0 ? -0.74 : 0.74;
          slime.strollTimer = 99;
        }
      },
      {
        id: 'idle_magic',
        name: 'Special · Magic Practice (ร่ายเวทเล่น)',
        when: 'พฤติกรรมพิเศษตอนว่าง: สไลม์ลอยตัวขึ้น ปลดปล่อยวงแหวนเวท + ลูกแก้วมานาหมุนรอบตัว แล้วระเบิดพลังเวทก่อนลงพื้น',
        run: () => {
          resetSlime();
          slime.castIdleMagic();
        }
      },
      {
        id: 'sleep',
        name: 'Sleep (หลับ + Zzz)',
        when: 'เกิดอัตโนมัติเมื่อไม่ขยับเมาส์เกิน 45 วินาที: หลับตาพริ้ม สีเข้มลง ลอย Zzz (ขยับเมาส์แล้วจะตื่นพร้อม !)',
        run: () => {
          resetSlime();
          slime.strollX = 0;
          slime.strollTarget = 0;
          slime.idleFor = 50;
          slime.sleeping = true;
          slime.emitParticles('zzz', 2);
        }
      },
      {
        id: 'dragging',
        name: 'Dragging (ลากย้ายตำแหน่ง)',
        when: 'เกิดตอนคลิกค้างที่ตัวสไลม์แล้วลากย้ายตำแหน่งบนหน้าจอ: ลอยตัวขึ้น ยืดตัวและเอียงตามแรงเหวี่ยงเมาส์',
        run: () => {
          resetSlime();
          slime.setState('dragging');
          slime.setDragVelocity(14, -4);
        }
      },
      {
        id: 'speaking',
        name: 'Speaking (กำลังพูดสตรีมคำตอบ)',
        when: 'เกิดระหว่าง Mochi กำลังพิมพ์สตรีมคำตอบลงแชทหรือ bubble เหนือตัวสไลม์: ปากขยับพูดตามจังหวะ',
        run: () => {
          resetSlime();
          slime.setSpeaking(true);
        }
      }
    ]
  },
  {
    title: '2. การทำงาน & อารมณ์ตอบกลับ (Working & Emotions)',
    items: [
      {
        id: 'think_ask',
        name: 'Thinking · Ask (ใส่แว่นตา)',
        when: 'เกิดตอนรอ AI ตอบในโหมด Ask (Effort Low/Medium): สไลม์ใส่แว่นตา + วงแหวนเวทเรืองแสงอ่อน ๆ',
        run: () => {
          resetSlime();
          slime.setMode('ask');
          slime.setState('thinking', { effort: 'medium' });
        }
      },
      {
        id: 'think_edit',
        name: 'Thinking · Edit',
        when: 'เกิดตอนรอ AI แก้โค้ดในโหมด Edit (Effort Low/Medium): สไลม์คิดงานแบบสงบ',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'medium' });
        }
      },
      {
        id: 'think_high',
        name: 'Thinking · High Effort (โฟกัสพลังสูง)',
        when: 'เกิดตอนส่งงานระดับ Effort High: สายตาคมเข้ม เรืองแสงทอง ตัวสั่นแรง + ยิงประกายสายฟ้า',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
        }
      },
      {
        id: 'happy',
        name: 'Happy (สำเร็จ / มั่นใจ)',
        when: 'เกิดเมื่อ AI ตอบกลับสำเร็จหรืองานเสร็จเรียบร้อย: ตาโค้งคมมั่นใจ + ยิงประกาย sparkles',
        run: () => {
          resetSlime();
          slime.setState('happy', { effect: 'sparkles' });
        }
      },
      {
        id: 'excited',
        name: 'Excited (ตื่นเต้น / Level Up)',
        when: 'เกิดเมื่อได้คำตอบสำคัญหรือตอน Level Up / วิวัฒนาการ: เด้งตัว + วงแหวนเวท + ยิง stars / exclaim',
        run: () => {
          resetSlime();
          slime.setState('excited', { effect: 'stars' });
        }
      },
      {
        id: 'confused',
        name: 'Confused (สงสัย / ข้อมูลไม่พอ)',
        when: 'เกิดเมื่อคำสั่งกำกวมหรือ AI ต้องการข้อมูลเพิ่มเติม: เลิกคิ้วข้างเดียว + เอียงคอ + ลอย ?',
        run: () => {
          resetSlime();
          slime.setState('confused', { effect: 'question' });
        }
      },
      {
        id: 'error',
        name: 'Error (ล้มเหลว / CLI พัง)',
        when: 'เกิดเมื่อ CLI ล้มเหลวหรือทำงานผิดพลาด: ตาเป็นกากบาท X X ตัวล้มแบนลงและสีหม่นลง',
        run: () => {
          resetSlime();
          slime.setState('error');
        }
      }
    ]
  },
  {
    title: '3. พฤติกรรมตอนว่าง & การกิน (Idle Fidgets & Eating)',
    items: [
      {
        id: 'fidget_stretch',
        name: 'Stretch (ยืดตัว)',
        when: 'สุ่มทำอัตโนมัติระหว่างว่าง (idle): ยืดตัวสูงขึ้นแล้วหดกลับลงมาอย่างนุ่มนวล',
        run: () => {
          resetSlime();
          slime.fidget = { type: 'stretch', age: 0, dur: 2.0, flag: false };
        }
      },
      {
        id: 'fidget_yawn',
        name: 'Yawn (หาว)',
        when: 'สุ่มทำอัตโนมัติเมื่อว่างเกิน 20 วินาที (ก่อนเข้าโหมดหลับ): ตาหรี่ลงและอ้าปากหาว',
        run: () => {
          resetSlime();
          slime.fidget = { type: 'yawn', age: 0, dur: 2.4, flag: false };
        }
      },
      {
        id: 'fidget_look',
        name: 'Look Around (มองซ้าย–ขวา)',
        when: 'สุ่มทำอัตโนมัติเมื่อเมาส์นิ่งเกิน 2.5 วินาที: เหลือบมองซ้าย ขวา แล้วหันกลับ',
        run: () => {
          resetSlime();
          slime.fidget = { type: 'look', age: 0, dur: 2.6, flag: false };
        }
      },
      {
        id: 'eat_grass',
        name: 'Eat Grass (กระดึ๊บไปกินหญ้า)',
        when: 'สุ่มทำระหว่างเดินเล่นบนทุ่งหญ้า: กระดึ๊บไปหากอหญ้าด้านข้าง อ้าปากกิน + พ่นใบหญ้า (กอหญ้าจะค่อย ๆ งอกใหม่)',
        run: () => {
          resetSlime();
          const tuft = slime.edibleTufts?.[0];
          if (tuft) {
            tuft.userData.regrow = 1;
            slime.grazingTuft = tuft;
            slime.strollTarget = tuft.userData.x * 0.65;
            slime.strollTimer = 99;
          }
        }
      },
      {
        id: 'eat_herb',
        name: 'Eat Hipokute Herb (กินสมุนไพร)',
        when: 'เกิดเมื่อสมุนไพร Hipokute เรืองแสงงอกบนทุ่งหญ้า: สไลม์กระดึ๊บไปกิน + รับ +2 Magicules (cooldown 30 วิ)',
        run: () => {
          resetSlime();
          slime.herbVisible = true;
          slime.herbX = 1.02;
          slime.herb.position.x = 1.02;
          slime.herb.visible = true;
          slime.strollTarget = 1.02 * 0.68;
          slime.strollTimer = 99;
        }
      },
      {
        id: 'eat_file',
        name: 'Eat File · Predator (กินไฟล์แนบ)',
        when: 'เกิดตอนลากไฟล์จากเครื่องมาวางบนตัวสไลม์: ไฟล์ลอยพุ่งเข้าปาก สไลม์อ้าปากกลืนและแนบเป็น context ให้ข้อความถัดไป',
        run: () => {
          resetSlime();
          slime.eat('file');
        }
      }
    ]
  },
  {
    title: '4. ระบบต่อสู้ RPG สไตล์ Tensura (Prompt-to-Battle)',
    items: [
      {
        id: 'battle_water',
        name: 'Skill · Water Blade (คมมีดวารี)',
        when: 'เกิดตอนส่ง Prompt โหมด Ask หรือเลเวลเริ่มต้น (Lv.1+): มอนสเตอร์บั๊กโผล่ด้านขวา และสไลม์ยิงคลื่นน้ำสีฟ้าฟัน',
        run: () => {
          resetSlime();
          slime.setMode('ask');
          slime.setState('thinking', { effort: 'low' });
          slime.startBattle({ mode: 'ask', effort: 'low', unlockedSkills: ['water_blade'] });
        }
      },
      {
        id: 'battle_thread',
        name: 'Skill · Sticky Steel Thread (ใยเหล็กเหนียว)',
        when: 'เกิดตอนส่ง Prompt โหมด Edit เมื่อปลดล็อกเลเวล 5+ (Named Slime): ยิงเส้นใยเงินพุ่งมัด/ตัดมอนสเตอร์',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'medium' });
          slime.startBattle({ mode: 'edit', effort: 'medium', unlockedSkills: ['water_blade', 'steel_thread'] });
        }
      },
      {
        id: 'battle_megiddo',
        name: 'Skill · Megiddo (เมกิโด้)',
        when: 'เกิดตอนส่งงานระดับ High Effort เมื่อถึงเลเวล 10+ (Tempest Slime): ลำแสงหยดน้ำ 3 เส้นพุ่งจากฟ้าใส่มอนสเตอร์บอส',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
          slime.startBattle({
            mode: 'edit',
            effort: 'high',
            unlockedSkills: ['water_blade', 'steel_thread', 'megiddo']
          });
        }
      },
      {
        id: 'battle_flame',
        name: 'Skill · Black Flame (เพลิงทมิฬ)',
        when: 'เกิดตอนส่งงาน High Effort (ปลดล็อก Lv.20 Demon Slime): ลูกไฟทมิฬระเบิดใส่มอนสเตอร์',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
          slime.startBattle({ mode: 'edit', effort: 'high', unlockedSkills: ['water_blade', 'black_flame'] });
        }
      },
      {
        id: 'monster_swee',
        name: 'Monster · Swee',
        when: 'ศัตรูทั่วไป (Ask / effort ต่ำ-กลาง)',
        run: () => {
          resetSlime();
          slime.setMode('ask');
          slime.setState('thinking', { effort: 'low' });
          slime.startBattle({
            mode: 'ask',
            effort: 'low',
            unlockedSkills: ['water_blade', 'steel_thread', 'megiddo'],
            monster: 'swee'
          });
        }
      },
      {
        id: 'monster_ghost',
        name: 'Monster · Ghost',
        when: 'ศัตรูทั่วไป (Ask / effort ต่ำ-กลาง)',
        run: () => {
          resetSlime();
          slime.setMode('ask');
          slime.setState('thinking', { effort: 'low' });
          slime.startBattle({
            mode: 'ask',
            effort: 'low',
            unlockedSkills: ['water_blade', 'steel_thread', 'megiddo'],
            monster: 'ghost'
          });
        }
      },
      {
        id: 'monster_golem',
        name: 'Monster · Golem',
        when: 'ศัตรูหนัก เจอเมื่อส่งงานโหมด Edit',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'medium' });
          slime.startBattle({
            mode: 'edit',
            effort: 'medium',
            unlockedSkills: ['water_blade', 'steel_thread', 'megiddo'],
            monster: 'golem'
          });
        }
      },
      {
        id: 'monster_bat',
        name: 'Monster · Bat Beastman',
        when: 'บอส เจอเมื่อ High Effort',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
          slime.startBattle({
            mode: 'edit',
            effort: 'high',
            unlockedSkills: ['water_blade', 'steel_thread', 'megiddo'],
            monster: 'bat'
          });
        }
      },
      {
        id: 'monster_dragon',
        name: 'Monster · Dragon',
        when: 'บอส เจอเมื่อ High Effort',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
          slime.startBattle({
            mode: 'edit',
            effort: 'high',
            unlockedSkills: ['water_blade', 'steel_thread', 'megiddo'],
            monster: 'dragon'
          });
        }
      },
      {
        id: 'vfx_fireball',
        name: 'VFX · Fireball (ลูกไฟ)',
        when: 'ลูกไฟพุ่งเป็นวงโค้ด ทิ้งเปลวและประกาย ระเบิดพร้อมควันและคลื่นกระแทกพื้น',
        run: () => {
          resetSlime();
          slime.setMode('ask');
          slime.setState('thinking', { effort: 'medium' });
          slime.startBattle({
            mode: 'ask',
            effort: 'medium',
            unlockedSkills: ['fireball'],
            skill: 'fireball',
            monster: 'golem'
          });
        }
      },
      {
        id: 'vfx_slime_bullet',
        name: 'VFX · Slime Bullet (กระสุนสไลม์)',
        when: 'กระสุนเจลสั่นไหวพุ่งไปกระแทก แตกเป็นรอยสาดและหยดไหลลง',
        run: () => {
          resetSlime();
          slime.setMode('ask');
          slime.setState('thinking', { effort: 'medium' });
          slime.startBattle({
            mode: 'ask',
            effort: 'medium',
            unlockedSkills: ['slime_bullet'],
            skill: 'slime_bullet',
            monster: 'golem'
          });
        }
      },
      {
        id: 'vfx_black_hole',
        name: 'VFX · Black Hole (หลุมดำ)',
        when: 'หลุมดำจานสสารหมุนวนดูดเศษพลังงาน แล้วยุบตัวระเบิด',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
          slime.startBattle({
            mode: 'edit',
            effort: 'high',
            unlockedSkills: ['black_hole'],
            skill: 'black_hole',
            monster: 'golem'
          });
        }
      },
      {
        id: 'vfx_lightning',
        name: 'VFX · Lightning Strike (ฟ้าผ่า)',
        when: 'สายฟ้าฟาดจากฟ้ามีกิ่งแขนง แสงวาบ และประกายไฟฟ้ารอบเป้าหมาย',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'high' });
          slime.startBattle({
            mode: 'edit',
            effort: 'high',
            unlockedSkills: ['lightning'],
            skill: 'lightning',
            monster: 'golem'
          });
        }
      },
      {
        id: 'vfx_ice_shards',
        name: 'VFX · Ice Shards (หอกน้ำแข็ง)',
        when: 'หอกน้ำแข็งยิงเป็นชุดแตกเป็นเกล็ดและหมอกเย็น',
        run: () => {
          resetSlime();
          slime.setMode('edit');
          slime.setState('thinking', { effort: 'medium' });
          slime.startBattle({
            mode: 'edit',
            effort: 'medium',
            unlockedSkills: ['ice_shards'],
            skill: 'ice_shards',
            monster: 'golem'
          });
        }
      },
      {
        id: 'battle_win',
        name: 'Predator Finish (กลืนกิน Magicules)',
        when: 'เกิดทันทีเมื่อ AI ตอบกลับสำเร็จ: มอนสเตอร์แตกสลายเป็นลูกแก้ว Magicules 6 ลูกพุ่งดูดเข้าตัวสไลม์เพื่อเพิ่ม XP',
        run: () => {
          resetSlime();
          slime.startBattle({ mode: 'edit', effort: 'medium', unlockedSkills: ['water_blade'] });
          setTimeout(() => {
            slime.finishBattle(true);
            slime.setState('happy', { effect: 'sparkles' });
          }, 350);
        }
      }
    ]
  }
];

const root = $('groups-root');
const activeTitle = $('active-title');
const activeWhen = $('active-when');

// ---------------------------------------------------------------------------
// Battle Lab: pick a monster and a skill, then replay, slow down, pause, step.
// ---------------------------------------------------------------------------
{
  const SKILLS = [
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
  const MONSTERS = ['swee', 'ghost', 'golem', 'bat', 'dragon'];
  const selMon = byId('lab-monster', HTMLSelectElement);
  const selSkill = byId('lab-skill', HTMLSelectElement);
  selMon.innerHTML = ['random', ...MONSTERS].map((m) => `<option value="${m}">${m}</option>`).join('');
  selSkill.innerHTML = ['random', ...SKILLS].map((m) => `<option value="${m}">${m}</option>`).join('');
  selMon.value = 'golem';
  selSkill.value = 'fireball';
  const btnPause = $('lab-pause');
  const btnLoop = $('lab-loop');
  const speed = byId('lab-speed', HTMLInputElement);
  const speedV = $('lab-speed-v');
  // Idle life: fidgets, skill practice (uses the Skill picker) and treats.
  slime.setIdleSkills(SKILLS);
  const IDLE = [
    'stretch',
    'wiggle',
    'peek',
    'hop2',
    'sneeze',
    'yawn',
    'look',
    'bubbles',
    'magic',
    'practice',
    'food:herb',
    'food:berry',
    'food:mushroom',
    'food:crystal'
  ];
  const selIdle = byId('lab-idle', HTMLSelectElement);
  selIdle.innerHTML = IDLE.map((m) => `<option value="${m}">${m}</option>`).join('');
  selIdle.value = 'practice';
  $('lab-idle-play').addEventListener('click', () => {
    const v = selIdle.value;
    resetSlime();
    slime.strollX = 0;
    slime.strollTarget = 0;
    if (v.startsWith('food:')) {
      slime._spawnFood(v.slice(5));
    } else {
      slime.forceFidget(v, { skill: selSkill.value === 'random' ? undefined : selSkill.value });
    }
    activeTitle.textContent = `Idle · ${v}`;
    activeWhen.textContent =
      v === 'practice'
        ? `ซ้อมสกิล ${selSkill.value} กับเป้าฝึก`
        : v.startsWith('food:')
          ? 'ของกินโผล่ที่ทุ่งหญ้า สไลม์จะเดินไปกิน'
          : 'พฤติกรรมตอนว่าง';
  });

  // Load every monster up front and show whether each one is ready (or why not).
  const status = $('lab-status');
  const refreshStatus = () => {
    status.innerHTML = [...MONSTERS, 'forest']
      .map((id) => {
        const node = id === 'forest' ? slime.forest : slime.monsters[id];
        const err = node?.userData?.error;
        const ready = id === 'forest' ? Boolean(slime.forest) : node?.userData?.modelReady;
        const cls = err ? 'bad' : ready ? 'ok' : '';
        const txt = err ? '✗ ' + id : ready ? '✓ ' + id : '… ' + id;
        return `<span class="lab-chip ${cls}" title="${err || ''}">${txt}</span>`;
      })
      .join('');
  };
  for (const id of MONSTERS) slime._monsterModel(id);
  refreshStatus();
  setInterval(refreshStatus, 600);

  let loop = true;
  let paused = false;
  let prevSpeed = 1;

  const setSpeed = (v: number) => {
    timeCtl.speed = v;
    speed.value = String(v || prevSpeed);
    speedV.textContent = v === 0 ? 'paused' : `${Number(v).toFixed(2)}×`;
  };
  const start = () => {
    resetSlime();
    const mon = selMon.value === 'random' ? undefined : selMon.value;
    const skill = selSkill.value === 'random' ? undefined : selSkill.value;
    const boss = mon === 'bat' || mon === 'dragon';
    slime.setMode('edit');
    slime.setState('thinking', { effort: boss ? 'high' : 'medium' });
    slime.startBattle({ mode: 'edit', effort: boss ? 'high' : 'medium', unlockedSkills: SKILLS, monster: mon, skill });
    if (!loop) slime.battle.castTimer = 999;
    activeTitle.textContent = `Lab · ${selMon.value} / ${selSkill.value}`;
    activeWhen.textContent = 'ใช้ Pause/Step/Speed เพื่อดูทีละเฟรม และ Cast เพื่อยิงสกิลซ้ำ';
  };
  const cast = () => {
    if (!slime.battle.active) start();
    const id = selSkill.value === 'random' ? SKILLS[Math.floor(Math.random() * SKILLS.length)] : selSkill.value;
    slime._spawnSkillFx(id);
  };
  $('lab-start').addEventListener('click', start);
  // Open straight into a battle so the monsters are visible without any clicking.
  setTimeout(start, 600);
  $('lab-cast').addEventListener('click', cast);
  btnPause.addEventListener('click', () => {
    paused = !paused;
    if (paused) {
      prevSpeed = timeCtl.speed || 1;
      setSpeed(0);
    } else setSpeed(prevSpeed);
    btnPause.textContent = paused ? '▶ Resume' : '⏸ Pause';
  });
  $('lab-step').addEventListener('click', () => {
    if (!paused) btnPause.click();
    timeCtl.step = 1 / 30;
  });
  btnLoop.addEventListener('click', () => {
    loop = !loop;
    btnLoop.textContent = `↻ Loop: ${loop ? 'on' : 'off'}`;
    if (!loop && slime.battle.active) slime.battle.castTimer = 999;
    if (loop && slime.battle.active) slime.battle.castTimer = 0.3;
  });
  speed.addEventListener('input', () => {
    paused = false;
    btnPause.textContent = '⏸ Pause';
    prevSpeed = Number(speed.value);
    setSpeed(prevSpeed);
  });
}

const allCards: HTMLElement[] = [];

function selectItem(item: LabItem, cardEl: HTMLElement) {
  allCards.forEach((c) => c.classList.remove('active'));
  cardEl.classList.add('active');
  activeTitle.textContent = item.name;
  activeWhen.textContent = item.when;
  item.run();
}

for (const g of GROUPS) {
  const sec = document.createElement('section');
  sec.className = 'group';
  sec.innerHTML = `<div class="sec-label">${g.title}</div><div class="grid"></div>`;
  const grid = query(sec, '.grid', HTMLElement);
  for (const item of g.items) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'anim-card';
    btn.innerHTML = `<span class="anim-name">${item.name}</span><span class="anim-when">${item.when}</span>`;
    btn.addEventListener('click', () => {
      stopCycle();
      selectItem(item, btn);
    });
    grid.appendChild(btn);
    allCards.push(btn);
    item._el = btn;
  }
  root.appendChild(sec);
}

// Cosmetics & World toggles
const cosRoot = $('cos-toggles');
const cosDefs = [
  {
    label: 'Grass Meadow',
    get: () => prefs.meadow,
    toggle: () => {
      prefs.meadow = !prefs.meadow;
    }
  },
  {
    label: 'Dark Aura (Lv.2)',
    get: () => prefs.cosmetics.darkAura,
    toggle: () => {
      prefs.cosmetics.darkAura = !prefs.cosmetics.darkAura;
    }
  },
  {
    label: 'Magic Orbs (Lv.3)',
    get: () => prefs.cosmetics.magicRing,
    toggle: () => {
      prefs.cosmetics.magicRing = !prefs.cosmetics.magicRing;
    }
  },
  {
    label: 'Radiant Halo (Lv.5)',
    get: () => prefs.cosmetics.halo,
    toggle: () => {
      prefs.cosmetics.halo = !prefs.cosmetics.halo;
    }
  },
  {
    label: 'Crown (Lv.10)',
    get: () => prefs.cosmetics.crown,
    toggle: () => {
      prefs.cosmetics.crown = !prefs.cosmetics.crown;
    }
  },
  {
    label: 'Prism Sheen (Lv.15)',
    get: () => prefs.cosmetics.prism,
    toggle: () => {
      prefs.cosmetics.prism = !prefs.cosmetics.prism;
    }
  }
];
for (const d of cosDefs) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `pill${d.get() ? ' on' : ''}`;
  b.textContent = d.label;
  b.addEventListener('click', () => {
    d.toggle();
    b.classList.toggle('on', d.get());
    syncPrefs();
  });
  cosRoot.appendChild(b);
}

// Auto-Play Cycle button
const flatItems = GROUPS.flatMap((g) => g.items);
const cardOf = (item: LabItem): HTMLElement => {
  if (!item._el) throw new Error(`No card for ${item.id}`);
  return item._el;
};
const btnCycle = $('btn-cycle');
let cycleTimer: ReturnType<typeof setInterval> | null = null;
let cycleIdx = 0;

function stopCycle() {
  if (!cycleTimer) return;
  clearInterval(cycleTimer);
  cycleTimer = null;
  btnCycle.classList.remove('on');
  btnCycle.textContent = 'Auto-Play ทั้งหมด';
}

btnCycle.addEventListener('click', () => {
  if (cycleTimer) {
    stopCycle();
    return;
  }
  btnCycle.classList.add('on');
  btnCycle.textContent = 'หยุด Auto-Play';
  const step = () => {
    const it = flatItems[cycleIdx % flatItems.length];
    selectItem(it, cardOf(it));
    cardOf(it).scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    cycleIdx++;
  };
  step();
  cycleTimer = setInterval(step, 3200);
});

// Start on Idle + Fluid Crawl
selectItem(flatItems[0], cardOf(flatItems[0]));
