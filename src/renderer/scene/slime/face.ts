import type * as THREE from 'three';

/* The slice of slime state the face painter reads. */
export interface FaceParams {
  state: string;
  effort: string;
  mode: string;
  lookCurrent: THREE.Vector2;
  blinkAmount: number;
  sleeping: boolean;
  yawnAmt: number;
  eatT: number;
}

/* Paints the eyes and brows onto the face canvas (projected onto the dome by the body shader). */
export function drawFace(ctx: CanvasRenderingContext2D, p: FaceParams, t: number): void {
  const W = ctx.canvas.width;
  const H = ctx.canvas.height;
  ctx.clearRect(0, 0, W, H);

  const INK = 'rgba(30, 72, 128, 0.92)';
  const high = p.effort === 'high';

  // Eye tracking: the whole face drifts towards the cursor.
  let lookX = p.lookCurrent.x * 26;
  let lookY = -p.lookCurrent.y * 12;
  if (p.state === 'thinking') {
    const spd = high ? 7 : 2.6;
    lookX = Math.cos(t * spd) * 12;
    lookY = -5 + Math.sin(t * spd) * 4;
  }

  const cy = 96 + lookY;
  const lx = 93 + lookX;
  const rx = 227 + lookX;
  const blink = p.blinkAmount > 0 ? 1 - Math.sin(p.blinkAmount * Math.PI) * 0.65 : 1;

  const dash = (cx: number, cyy: number, half: number, tilt: number, bend: number, width: number) => {
    ctx.save();
    ctx.translate(cx, cyy);
    ctx.rotate(tilt);
    ctx.strokeStyle = INK;
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(-half, 0);
    ctx.quadraticCurveTo(0, bend, half, 0);
    ctx.stroke();
    ctx.restore();
  };

  /* Always keep the EXACT same long, sleek Rimuru horizontal eye strokes!
     Emotions are expressed purely via eyebrows & subtle expression lines (NO mouth!). */
  let expression = p.state;
  if (p.state === 'idle') {
    if (p.sleeping) expression = 'sleep';
    else if (p.yawnAmt > 0.05) expression = 'yawn';
  }
  if (p.eatT >= 0 && p.state === 'idle') expression = 'eat';

  const eyeLen = 26 * blink; // Longer, sleeker Rimuru eye strokes
  const eyeY = expression === 'sleep' ? cy + 7 : cy;
  dash(lx, eyeY, eyeLen, 0.04, 1.5, 6);
  dash(rx, eyeY, eyeLen, -0.04, 1.5, 6);

  // Eyebrows / expression lines above the consistent long eyes
  const brow = (cx: number, y: number, half: number, tilt: number, curve = 0, w = 4.2) => {
    dash(cx, y, half, tilt, curve, w);
  };

  switch (expression) {
    case 'happy':
      // Relaxed upturned brows (cool satisfaction, no mouth)
      brow(lx, cy - 22, 16, -0.14, -5, 4);
      brow(rx, cy - 22, 16, 0.14, -5, 4);
      break;
    case 'excited':
      // Sharp confident battle-ready brows + sleek temple energy lines
      brow(lx, cy - 20, 18, 0.26, -3, 4.8);
      brow(rx, cy - 20, 18, -0.26, -3, 4.8);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx + 38, cy - 26);
      ctx.lineTo(rx + 48, cy - 34);
      ctx.moveTo(rx + 42, cy - 14);
      ctx.lineTo(rx + 52, cy - 16);
      ctx.stroke();
      break;
    case 'thinking': {
      // Focused inward-slanted brows (steeper & stronger on High Effort)
      const tilt = high ? 0.36 : 0.22;
      brow(lx, cy - (high ? 18 : 20), 19, tilt, 1, high ? 5.2 : 4.2);
      brow(rx, cy - (high ? 18 : 20), 19, -tilt, 1, high ? 5.2 : 4.2);
      break;
    }
    case 'confused':
      // Asymmetric raised right brow
      brow(lx, cy - 19, 16, 0.06, 0, 4.2);
      brow(rx, cy - 28, 17, -0.26, -5, 4.2);
      break;
    case 'error':
      // Heavy stressed furrowed brows + subtle cross-tick on temple
      brow(lx, cy - 18, 17, -0.28, 4, 4.5);
      brow(rx, cy - 18, 17, 0.28, 4, 4.5);
      ctx.strokeStyle = INK;
      ctx.lineWidth = 3.5;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx + 36, cy - 28);
      ctx.lineTo(rx + 46, cy - 18);
      ctx.moveTo(rx + 46, cy - 28);
      ctx.lineTo(rx + 36, cy - 18);
      ctx.stroke();
      break;
    case 'dragging':
      // Slightly raised alert brows
      brow(lx, cy - 25, 15, -0.18, -3, 4);
      brow(rx, cy - 25, 15, 0.18, -3, 4);
      break;
    case 'yawn':
    case 'sleep':
      // Soft relaxed brows
      brow(lx, eyeY - 20, 15, -0.1, 3, 3.6);
      brow(rx, eyeY - 20, 15, 0.1, 3, 3.6);
      break;
    default:
      // Idle & eat: clean iconic Rimuru long horizontal eyes with no clutter
      break;
  }

  // Reading glasses while working in Ask mode.
  if (p.state === 'thinking' && p.mode === 'ask') {
    ctx.strokeStyle = INK;
    ctx.lineWidth = 4.5;
    for (const ex of [lx, rx]) {
      ctx.beginPath();
      ctx.arc(ex, cy, 27, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(lx + 27, cy - 2);
    ctx.lineTo(rx - 27, cy - 2);
    ctx.stroke();
  }
}
