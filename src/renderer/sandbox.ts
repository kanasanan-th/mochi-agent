import { SlimeScene } from './scene/slime3d';
import { $, byId, query } from './utils/dom';
import { installTimeControl } from './sandbox/time-control';
import { buildLabGroups, type LabItem } from './sandbox/lab-items';
import { setupBattleLab } from './sandbox/battle-lab';
import { setupCosmeticToggles, type SandboxPrefs } from './sandbox/cosmetics';

const canvas = byId('sandbox-canvas', HTMLCanvasElement);
const slime = new SlimeScene(canvas);
window.__slime = slime;

const timeCtl = installTimeControl(slime, canvas);
slime.renderer.setSize(300, 300, false);

// Track mouse over stage so eye tracking works live in sandbox
window.addEventListener('mousemove', (e) => {
  const r = canvas.getBoundingClientRect();
  const nx = (e.clientX - (r.left + r.width / 2)) / (r.width * 1.4);
  const ny = -((e.clientY - (r.top + r.height / 2)) / (r.height * 1.4));
  slime.updateCursor(nx, ny);
});

const prefs: SandboxPrefs = {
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

const GROUPS = buildLabGroups(slime, resetSlime);

const root = $('groups-root');
const activeTitle = $('active-title');
const activeWhen = $('active-when');

setupBattleLab({ slime, resetSlime, timeCtl, activeTitle, activeWhen });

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

setupCosmeticToggles(prefs, syncPrefs);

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
