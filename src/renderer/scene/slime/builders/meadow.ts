import * as THREE from 'three';
import { get2d } from '../canvas';

/* Painterly anime meadow texture (curved sunlit grass blades + golden foxtail stalks). */
export function makeMeadowTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 192;
  const ctx = get2d(c);

  // Soft feathered meadow hill base (emerald base -> sunlit lime top)
  const hillGrad = ctx.createLinearGradient(0, 192, 0, 96);
  hillGrad.addColorStop(0, 'rgba(62, 148, 52, 0.92)');
  hillGrad.addColorStop(0.55, 'rgba(132, 209, 68, 0.88)');
  hillGrad.addColorStop(1, 'rgba(218, 240, 108, 0.0)');
  ctx.fillStyle = hillGrad;
  ctx.beginPath();
  ctx.moveTo(16, 176);
  ctx.quadraticCurveTo(256, 98, 496, 176);
  ctx.quadraticCurveTo(256, 194, 16, 176);
  ctx.fill();

  // Helper: draw one curved, tapered anime grass blade with sunlit gradient
  const drawBlade = (
    bx: number,
    by: number,
    h: number,
    lean: number,
    w: number,
    tipColor: string,
    baseColor: string
  ) => {
    const grad = ctx.createLinearGradient(bx, by, bx + lean, by - h);
    grad.addColorStop(0, baseColor);
    grad.addColorStop(0.65, '#8ee04c');
    grad.addColorStop(1, tipColor);
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(bx - w, by);
    ctx.quadraticCurveTo(bx + lean * 0.35 - w * 0.3, by - h * 0.55, bx + lean, by - h);
    ctx.quadraticCurveTo(bx + lean * 0.45 + w * 0.3, by - h * 0.5, bx + w, by);
    ctx.closePath();
    ctx.fill();
  };

  // Dense painterly grass blades across the X-axis
  for (let i = 0; i < 95; i++) {
    const t = i / 94;
    const bx = 26 + t * 460 + Math.sin(i * 12.7) * 6;
    const edgeFade = Math.sin(t * Math.PI); // shorter at far edges, lush across center & flanks
    const by = 172 - edgeFade * 10 + Math.cos(i * 5.3) * 5;
    const h = (38 + (i % 5) * 14) * (0.45 + edgeFade * 0.65);
    const lean = (t - 0.5) * 32 + Math.sin(i * 3.7) * 18;
    const w = 2.4 + (i % 3) * 0.9;
    const tip = i % 3 === 0 ? '#e5f682' : i % 2 === 0 ? '#c3ef68' : '#a4e65a';
    const base = i % 2 === 0 ? '#459e3d' : '#58b447';
    drawBlade(bx, by, h, lean, w, tip, base);
  }

  // Delicate golden-green foxtail / meadow wheat stalks on left & right flanks (matching reference!)
  const drawStalk = (sx: number, sy: number, h: number, lean: number) => {
    ctx.strokeStyle = '#6db843';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(sx + lean * 0.4, sy - h * 0.55, sx + lean, sy - h);
    ctx.stroke();

    // Sunlit wheat/foxtail grains along upper 42% of stalk
    for (let g = 0; g < 8; g++) {
      const p = 0.58 + (g / 7) * 0.4;
      const gx = sx + lean * p;
      const gy = sy - h * p;
      const ang = Math.atan2(-h, lean);
      ctx.fillStyle = g > 4 ? '#edf595' : '#cbe86b';
      for (const side of [-1, 1]) {
        ctx.save();
        ctx.translate(gx, gy);
        ctx.rotate(ang + side * 0.65);
        ctx.beginPath();
        ctx.ellipse(0, -4, 2.2, 5.2, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }
    }
  };

  drawStalk(64, 174, 96, -24);
  drawStalk(92, 172, 112, -10);
  drawStalk(418, 172, 116, 14);
  drawStalk(446, 174, 102, 26);
  drawStalk(466, 176, 86, 34);

  // Soft horizontal & bottom fade so there are zero hard edges
  ctx.globalCompositeOperation = 'destination-in';
  const mask = ctx.createRadialGradient(256, 132, 80, 256, 132, 252);
  mask.addColorStop(0, 'rgba(0,0,0,1)');
  mask.addColorStop(0.78, 'rgba(0,0,0,0.95)');
  mask.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = mask;
  ctx.fillRect(0, 0, 512, 192);

  const tex = new THREE.CanvasTexture(c);
  tex.needsUpdate = true;
  return tex;
}

export function makeTuftTexture(): THREE.CanvasTexture {
  const tuftCanvas = document.createElement('canvas');
  tuftCanvas.width = 96;
  tuftCanvas.height = 96;
  const tctx = get2d(tuftCanvas);
  const drawTuftBlade = (x: number, h: number, lean: number, col: string) => {
    const g = tctx.createLinearGradient(x, 90, x + lean, 90 - h);
    g.addColorStop(0, '#4ea842');
    g.addColorStop(0.6, '#9ce656');
    g.addColorStop(1, col);
    tctx.fillStyle = g;
    tctx.beginPath();
    tctx.moveTo(x - 5, 90);
    tctx.quadraticCurveTo(x + lean * 0.4, 90 - h * 0.55, x + lean, 90 - h);
    tctx.quadraticCurveTo(x + lean * 0.5 + 4, 90 - h * 0.5, x + 5, 90);
    tctx.closePath();
    tctx.fill();
  };
  drawTuftBlade(44, 62, -22, '#daf278');
  drawTuftBlade(48, 76, -4, '#ecfa96');
  drawTuftBlade(52, 66, 20, '#d0ef6e');
  const tuftTex = new THREE.CanvasTexture(tuftCanvas);
  return tuftTex;
}
