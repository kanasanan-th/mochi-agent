import { $ } from '../utils/dom';

export interface SandboxPrefs {
  meadow: boolean;
  battle: boolean;
  cosmetics: { darkAura: boolean; magicRing: boolean; halo: boolean; crown: boolean; prism: boolean };
}

/* Cosmetics & World toggles. */
export function setupCosmeticToggles(prefs: SandboxPrefs, syncPrefs: () => void): void {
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
}
