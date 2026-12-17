import type { SlimeScene } from '../scene/slime3d';

/* One animation or behaviour the lab can replay. `_el` is its card, set when the cards are built. */
export interface LabItem {
  id: string;
  name: string;
  when: string;
  run: () => void;
  _el?: HTMLElement;
}

export interface LabGroup {
  title: string;
  items: LabItem[];
}

export function buildLabGroups(slime: SlimeScene, resetSlime: () => void): LabGroup[] {
  return [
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
}
