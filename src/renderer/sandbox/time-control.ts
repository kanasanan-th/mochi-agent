import type { SlimeScene } from '../scene/slime3d';

export interface TimeCtl {
  speed: number;
  fixed: boolean;
  step: number;
}

/* Time control shared by the Battle Lab (speed / pause / step) and the frame reviewer, plus the browser-console
   debug helpers (window.__review, __shots, __sheetOff). */
export function installTimeControl(slime: SlimeScene, canvas: HTMLCanvasElement): TimeCtl {
  /* Debug helpers for reviewing VFX frame by frame (used from the browser console).
   Time is fixed at 1/30 s per frame so frames are comparable at any real FPS.
   Time control shared by the Battle Lab (speed / pause / step) and the frame reviewer. */
  const origDelta = slime.clock.getDelta.bind(slime.clock);
  const timeCtl: TimeCtl = { speed: 1, fixed: false, step: 0 };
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
  return timeCtl;
}
