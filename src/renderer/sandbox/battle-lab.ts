import type { SlimeScene } from '../scene/slime3d';
import type { TimeCtl } from './time-control';
import { $, byId } from '../utils/dom';

export interface BattleLabContext {
  slime: SlimeScene;
  resetSlime: () => void;
  timeCtl: TimeCtl;
  activeTitle: HTMLElement;
  activeWhen: HTMLElement;
}

/* Battle Lab: pick a monster and a skill, then replay, slow down, pause, step. */
export function setupBattleLab({ slime, resetSlime, timeCtl, activeTitle, activeWhen }: BattleLabContext): void {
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
