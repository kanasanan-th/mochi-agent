import * as THREE from 'three';

// Colours are authored in plain sRGB and written straight to the canvas, so
// colour management is switched off (what you pick is what you get).
THREE.ColorManagement.enabled = false;

const PALETTES = {
  idle:            { top: '#a3dcf7', bottom: '#63b4e8', deep: '#3f88cf', glow: '#9fe3ff', glowAmt: 0.0 },
  error:           { top: '#b3b8d6', bottom: '#848bb8', deep: '#5c6291', glow: '#cdd6ff', glowAmt: 0.0 },
  sleeping:        { top: '#93c6e6', bottom: '#5a9dd0', deep: '#3a73b0', glow: '#9fe3ff', glowAmt: 0.0 },
  dragging:        { top: '#b0e3f9', bottom: '#70bdeb', deep: '#4a94d4', glow: '#9fe3ff', glowAmt: 0.0 },
  happy:           { top: '#a9e9e2', bottom: '#66c4d2', deep: '#3f95b9', glow: '#b6fff0', glowAmt: 0.06 },
  excited:         { top: '#b9defa', bottom: '#74b6ee', deep: '#4b84d2', glow: '#ffe09a', glowAmt: 0.22 },
  confused:        { top: '#b6c8f2', bottom: '#8099dc', deep: '#5a70c0', glow: '#cdd6ff', glowAmt: 0.0 },
  thinking_low:    { top: '#95c9f0', bottom: '#55a0dc', deep: '#376fba', glow: '#a6d4ff', glowAmt: 0.08 },
  thinking_medium: { top: '#a3b9f1', bottom: '#6585da', deep: '#4964bf', glow: '#b3c0ff', glowAmt: 0.2 },
  thinking_high:   { top: '#cdeeff', bottom: '#7ec9f6', deep: '#4da3ea', glow: '#ffe7a0', glowAmt: 0.62 }
};

const toColor = (hex) => new THREE.Color(hex);

// Seconds without any mouse movement or activity before the slime naps.
const SLEEP_AFTER = 45;
const LOOK_HOME = new THREE.Vector2(0, -0.1);
const LOOK_TMP = new THREE.Vector2();

// ---------------------------------------------------------------------------
// Pixel-art particle sprites (same visual language as the UI)
// ---------------------------------------------------------------------------
const PIXEL_SPRITES = {
  sparkles: {
    fill: '#e6f7ff',
    outline: '#2d6fa8',
    rows: [
      '...#...',
      '...#...',
      '..###..',
      '#######',
      '..###..',
      '...#...',
      '...#...'
    ]
  },
  stars: {
    fill: '#f3c94b',
    outline: '#2b1d10',
    rows: [
      '....#....',
      '....#....',
      '...###...',
      '#########',
      '.#######.',
      '..#####..',
      '..##.##..',
      '.##...##.',
      '.#.....#.'
    ]
  },
  lightning: {
    fill: '#f6d24f',
    outline: '#2b1d10',
    rows: [
      '.....##',
      '....##.',
      '...##..',
      '..#####',
      '....##.',
      '...##..',
      '..##...',
      '.##....'
    ]
  },
  exclaim: {
    fill: '#f3c94b',
    outline: '#2b1d10',
    rows: [
      '.##.',
      '.##.',
      '.##.',
      '.##.',
      '.##.',
      '....',
      '.##.',
      '.##.'
    ]
  },
  question: {
    fill: '#cdd6ff',
    outline: '#26305f',
    rows: [
      '.###.',
      '#...#',
      '....#',
      '...#.',
      '..#..',
      '..#..',
      '.....',
      '..#..'
    ]
  },
  file: {
    fill: '#f2f4f8',
    outline: '#2d6fa8',
    rows: [
      '####..',
      '#####.',
      '######',
      '######',
      '######',
      '######',
      '######'
    ]
  },
  zzz: {
    fill: '#e6f7ff',
    outline: '#2d6fa8',
    rows: [
      '#####',
      '...#.',
      '..#..',
      '.#...',
      '#####'
    ]
  },
  bubbles: {
    fill: '#cfeeff',
    outline: null,
    rows: [
      '..##..',
      '.#..#.',
      '#....#',
      '#....#',
      '.#..#.',
      '..##..'
    ]
  }
};

function makePixelTexture(def) {
  const rows = def.rows;
  const w = rows[0].length;
  const h = rows.length;
  const pad = def.outline ? 1 : 0;
  const canvas = document.createElement('canvas');
  canvas.width = w + pad * 2;
  canvas.height = h + pad * 2;
  const ctx = canvas.getContext('2d');

  const filled = (x, y) => y >= 0 && y < h && x >= 0 && x < w && rows[y][x] === '#';

  if (def.outline) {
    ctx.fillStyle = def.outline;
    for (let y = -1; y <= h; y++) {
      for (let x = -1; x <= w; x++) {
        if (filled(x, y)) continue;
        if (filled(x - 1, y) || filled(x + 1, y) || filled(x, y - 1) || filled(x, y + 1)) {
          ctx.fillRect(x + pad, y + pad, 1, 1);
        }
      }
    }
  }
  ctx.fillStyle = def.fill;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (filled(x, y)) ctx.fillRect(x + pad, y + pad, 1, 1);
    }
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.magFilter = THREE.NearestFilter;
  tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  return { tex, aspect: canvas.width / canvas.height, pixels: canvas.height };
}

function makeGlowTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2 - 6);
  g.addColorStop(0, 'rgba(255,214,120,0.9)');
  g.addColorStop(0.45, 'rgba(255,190,90,0.35)');
  g.addColorStop(1, 'rgba(255,190,90,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  return new THREE.CanvasTexture(canvas);
}

// ---------------------------------------------------------------------------
// Shaders
// ---------------------------------------------------------------------------
const BODY_VERT = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vP = position;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const BODY_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uDeep;
  uniform vec3 uGlow;
  uniform float uGlowAmt;
  uniform float uBack;
  uniform sampler2D uFace;
  uniform vec4 uFaceRect;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;

  void main() {
    vec3 n = normalize(vN);
    vec3 v = normalize(vV);

    // Far wall of the jelly: darker, gives the body its depth.
    if (uBack > 0.5) {
      float e = pow(1.0 - abs(dot(n, v)), 1.4);
      vec3 c = mix(uDeep, uBottom, 0.25) + uGlow * uGlowAmt * 0.25;
      gl_FragColor = vec4(c, 0.34 + 0.22 * e);
      return;
    }

    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.4);
    float h = clamp((vP.y + 0.5) / 1.4, 0.0, 1.0);
    float front = smoothstep(0.1, 0.55, n.z);

    // Flat two-tone body, lighter towards the top.
    vec3 col = mix(uBottom, uTop, smoothstep(0.05, 0.9, h));

    // Darker inner mass with a crisp edge, like the slime reference sheet.
    vec2 q = vec2(vP.x * 0.8, (vP.y + 0.02) * 1.45);
    float blob = 1.0 - smoothstep(0.50, 0.545, length(q));
    col = mix(col, uDeep, blob * 0.45 * front);

    // Two-step toon shading from the upper left.
    vec3 L = normalize(vec3(-0.5, 0.75, 0.55));
    float lit = smoothstep(0.30, 0.34, dot(n, L));
    col = mix(col * 0.94, col * 1.05 + 0.02, lit);

    // Pale rim.
    col = mix(col, vec3(0.88, 0.97, 1.0), fres * 0.5);

    // Hard-edged highlights.
    vec2 hp = vP.xy - vec2(-0.5, 0.56);
    float ca = cos(-0.55);
    float sa = sin(-0.55);
    vec2 r = vec2(ca * hp.x - sa * hp.y, sa * hp.x + ca * hp.y);
    float hl = 1.0 - smoothstep(0.94, 1.0, length(r / vec2(0.30, 0.07)));
    vec2 hp2 = (vP.xy - vec2(-0.14, 0.70)) / vec2(0.06, 0.045);
    float hl2 = 1.0 - smoothstep(0.9, 1.0, length(hp2));
    float shine = clamp(hl + hl2, 0.0, 1.0) * smoothstep(0.1, 0.45, n.z);
    col = mix(col, vec3(1.0), shine * 0.95);

    col += uGlow * uGlowAmt * (0.3 + fres * 0.9);

    // Face is drawn into a canvas and projected onto the front of the dome.
    vec2 fuv = (vP.xy - uFaceRect.xy) / (uFaceRect.zw - uFaceRect.xy);
    float inRect = step(0.0, fuv.x) * step(fuv.x, 1.0) * step(0.0, fuv.y) * step(fuv.y, 1.0);
    vec4 f = texture2D(uFace, fuv) * inRect;
    float faceMask = f.a * smoothstep(0.35, 0.7, n.z);
    col = mix(col, f.rgb, faceMask);

    float alpha = mix(0.80, 0.93, fres);
    alpha = max(alpha, faceMask);
    alpha = max(alpha, shine);
    gl_FragColor = vec4(col, alpha);
  }
`;

const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const RING_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uAlpha;
  uniform vec3 uColor;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);

    float outer = smoothstep(0.014, 0.0, abs(r - 0.92));
    float mid   = smoothstep(0.010, 0.0, abs(r - 0.70));
    float inner = smoothstep(0.010, 0.0, abs(r - 0.46));

    // Rune band between the outer and middle rings.
    float cells = 28.0;
    float ang = (a + uTime * 0.35) / 6.2831853 * cells;
    float id = floor(ang);
    float seg = fract(ang);
    float band = step(0.76, r) * step(r, 0.87);
    float rune = band * step(0.18, seg) * step(seg, 0.82) * step(0.45, hash(id));

    // Counter-rotating ticks on the inner ring.
    float ang2 = (a - uTime * 0.5) / 6.2831853 * 12.0;
    float tick = step(0.50, r) * step(r, 0.62) * step(fract(ang2), 0.12);

    float edge = smoothstep(1.0, 0.9, r);
    float v = clamp(outer + mid * 0.8 + inner * 0.7 + rune * 0.8 + tick * 0.7, 0.0, 1.0);
    gl_FragColor = vec4(uColor, v * uAlpha * edge);
  }
`;

export class SlimeScene {
  constructor(canvas) {
    this.canvas = canvas;
    this.state = 'idle';
    this.effort = 'medium';
    this.stateTimer = 0;
    this.isSpeaking = false;

    this.lookTarget = new THREE.Vector2(0, 0);
    this.lookCurrent = new THREE.Vector2(0, 0);

    this.blinkTimer = 3.0;
    this.blinkAmount = 0;

    this.squashY = 1.0;
    this.squashVel = 0.0;
    this.hopY = 0.0;
    this.hopVel = 0.0;
    this.dragTilt = new THREE.Vector2(0, 0);
    this.dragTiltTarget = new THREE.Vector2(0, 0);

    // Idle life: small fidgets and a nap when nobody has moved the mouse for
    // a while.
    this.idleFor = 0;
    this.sleeping = false;
    this.cursorStill = 0;
    this.rawCursor = new THREE.Vector2(0, 0);
    this.fidget = null; // { type, age, dur, flag }
    this.fidgetTimer = 6 + Math.random() * 5;
    this.yawnAmt = 0;
    this.mode = 'edit';
    this.eatT = -1;
    this.eatGulped = false;
    this.hatAmt = 0;

    this.runePulse = 0;
    this.particles = [];
    this.sprites = {};
    this.ambientAccum = 0;

    this._initRenderer();
    this._initScene();
    this._buildSlime();
    this._buildHat();
    this._buildRing();
    this._buildAura();
    for (const [name, def] of Object.entries(PIXEL_SPRITES)) {
      this.sprites[name] = makePixelTexture(def);
    }

    this.clock = new THREE.Clock();
    this.animFrameId = null;
    this._animate = this._animate.bind(this);
    this._animate();
  }

  _initRenderer() {
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      alpha: true,
      premultipliedAlpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    this.renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(this.canvas.clientWidth || 250, this.canvas.clientHeight || 250, false);
    this.renderer.setClearColor(0x000000, 0);
  }

  _initScene() {
    this.scene = new THREE.Scene();
    // The camera frames far more than the slime itself so squash, hops and
    // particles never reach the canvas border (that would look like a frame).
    this.camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    this.camera.position.set(0, 1.15, 6.0);
    this.camera.lookAt(0, 0.12, 0);
  }

  // Plump dome with a flatter underside, after the slime reference sheet.
  _sculptSlimePoint(x, y, z) {
    let sx = x * 1.22;
    let sz = z * 1.12;
    let sy = y;
    if (sy < 0) {
      sy *= 0.5;
      const flare = 1 + Math.abs(sy) * 0.5;
      sx *= flare;
      sz *= flare;
    } else {
      sy *= 0.9;
    }
    return new THREE.Vector3(sx, sy, sz);
  }

  _buildSlime() {
    this.slimeRoot = new THREE.Group();
    this.scene.add(this.slimeRoot);

    const geo = new THREE.SphereGeometry(1.0, 72, 54);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const p = this._sculptSlimePoint(pos.getX(i), pos.getY(i), pos.getZ(i));
      pos.setXYZ(i, p.x, p.y, p.z);
    }
    geo.computeVertexNormals();

    // Face canvas: 1.6 x 0.9 local units, 200 px per unit.
    this.faceCanvas = document.createElement('canvas');
    this.faceCanvas.width = 320;
    this.faceCanvas.height = 180;
    this.faceCtx = this.faceCanvas.getContext('2d');
    this.faceTexture = new THREE.CanvasTexture(this.faceCanvas);
    this.faceTexture.generateMipmaps = false;
    this.faceTexture.minFilter = THREE.LinearFilter;

    const palette = PALETTES.idle;
    this.uniforms = {
      uTop: { value: toColor(palette.top) },
      uBottom: { value: toColor(palette.bottom) },
      uDeep: { value: toColor(palette.deep) },
      uGlow: { value: toColor(palette.glow) },
      uGlowAmt: { value: 0 },
      uBack: { value: 0 },
      uFace: { value: this.faceTexture },
      uFaceRect: { value: new THREE.Vector4(-0.8, -0.12, 0.8, 0.78) }
    };

    const makeMat = (back) => {
      const uniforms = { ...this.uniforms, uBack: { value: back ? 1 : 0 } };
      return new THREE.ShaderMaterial({
        uniforms,
        vertexShader: BODY_VERT,
        fragmentShader: BODY_FRAG,
        transparent: true,
        depthWrite: false,
        side: back ? THREE.BackSide : THREE.FrontSide
      });
    };

    this.backMesh = new THREE.Mesh(geo, makeMat(true));
    this.backMesh.renderOrder = 1;
    this.frontMesh = new THREE.Mesh(geo, makeMat(false));
    this.frontMesh.renderOrder = 2;
    this.slimeRoot.add(this.backMesh, this.frontMesh);
  }

  // A small hard hat, worn while Mochi works in Edit mode.
  _buildHat() {
    const fill = new THREE.MeshBasicMaterial({ color: 0xe8a838 });
    const edge = new THREE.MeshBasicMaterial({ color: 0x1b140e });
    const edgeBack = new THREE.MeshBasicMaterial({ color: 0x1b140e, side: THREE.BackSide });
    const cap = new THREE.SphereGeometry(0.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);

    const dome = new THREE.Mesh(cap, fill);
    dome.scale.set(1, 0.78, 1);
    const outline = new THREE.Mesh(cap, edgeBack);
    outline.scale.set(1.09, 0.88, 1.09);
    const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.64, 0.64, 0.07, 40), fill);
    const brimEdge = new THREE.Mesh(new THREE.CylinderGeometry(0.69, 0.69, 0.12, 40), edge);
    brimEdge.position.y = -0.005;
    const ridge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 0.9), new THREE.MeshBasicMaterial({ color: 0xf4cf74 }));
    ridge.position.y = 0.36;

    this.hat = new THREE.Group();
    this.hat.add(brimEdge, brim, outline, dome, ridge);
    this.hat.position.set(0, 0.83, 0.04);
    this.hat.rotation.x = 0.1;
    this.hat.visible = false;
    for (const m of this.hat.children) m.renderOrder = 5;
    this.slimeRoot.add(this.hat);
  }

  _buildRing() {
    this.ringUniforms = {
      uTime: { value: 0 },
      uAlpha: { value: 0 },
      uColor: { value: toColor('#6fd3ff') }
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: this.ringUniforms,
      vertexShader: RING_VERT,
      fragmentShader: RING_FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.ring = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 3.0), mat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.y = -0.5;
    this.ring.renderOrder = 0;
    this.scene.add(this.ring);
  }

  _buildAura() {
    const mat = new THREE.SpriteMaterial({
      map: makeGlowTexture(),
      transparent: true,
      opacity: 0,
      depthWrite: false
    });
    this.aura = new THREE.Sprite(mat);
    this.aura.scale.set(3.0, 3.0, 1);
    this.aura.position.set(0, 0.25, -0.6);
    this.aura.renderOrder = 0;
    this.scene.add(this.aura);
  }

  // -------------------------------------------------------------------------
  // Face
  // -------------------------------------------------------------------------
  _drawFace(t) {
    const ctx = this.faceCtx;
    const W = this.faceCanvas.width;
    const H = this.faceCanvas.height;
    ctx.clearRect(0, 0, W, H);

    const INK = 'rgba(30, 72, 128, 0.92)';
    const high = this.effort === 'high';

    // Eye tracking: the whole face drifts towards the cursor.
    let lookX = this.lookCurrent.x * 26;
    let lookY = -this.lookCurrent.y * 12;
    if (this.state === 'thinking') {
      const spd = high ? 7 : 2.6;
      lookX = Math.cos(t * spd) * 12;
      lookY = -5 + Math.sin(t * spd) * 4;
    }

    const cy = 96 + lookY;
    const lx = 93 + lookX;
    const rx = 227 + lookX;
    const blink = this.blinkAmount > 0 ? 1 - Math.sin(this.blinkAmount * Math.PI) * 0.65 : 1;

    const dash = (cx, cyy, half, tilt, bend, width) => {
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

    const oval = (cx, cyy, rxx, ryy) => {
      ctx.fillStyle = INK;
      ctx.beginPath();
      ctx.ellipse(cx, cyy, rxx, ryy, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(cx - rxx * 0.3, cyy - ryy * 0.35, Math.max(2, rxx * 0.28), 0, Math.PI * 2);
      ctx.fill();
    };

    let mouth = null; // 'smile' | 'o' | 'wave' | 'open' | 'sleep' | 'yawn'

    let expression = this.state;
    if (this.state === 'idle') {
      if (this.sleeping) expression = 'sleep';
      else if (this.yawnAmt > 0.05) expression = 'yawn';
    }
    if (this.eatT >= 0 && this.state === 'idle') expression = 'eat';

    switch (expression) {
      case 'happy':
        dash(lx, cy + 4, 15 * blink, 0, -11, 6);
        dash(rx, cy + 4, 15 * blink, 0, -11, 6);
        mouth = 'smile';
        break;
      case 'eat':
        oval(lx, cy - 2, 8.5, 12);
        oval(rx, cy - 2, 8.5, 12);
        mouth = 'eat';
        break;
      case 'error': {
        // Crossed-out eyes.
        for (const ex of [lx, rx]) {
          ctx.strokeStyle = INK;
          ctx.lineWidth = 5.5;
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(ex - 9, cy - 8);
          ctx.lineTo(ex + 9, cy + 8);
          ctx.moveTo(ex + 9, cy - 8);
          ctx.lineTo(ex - 9, cy + 8);
          ctx.stroke();
        }
        mouth = 'wave';
        break;
      }
      case 'sleep':
        dash(lx, cy + 6, 15, 0, 8, 5.5);
        dash(rx, cy + 6, 15, 0, 8, 5.5);
        mouth = 'sleep';
        break;
      case 'yawn':
        dash(lx, cy + 2, 14, 0.22, -3, 6);
        dash(rx, cy + 2, 14, -0.22, -3, 6);
        mouth = 'yawn';
        break;
      case 'excited':
        oval(lx, cy, 8.5, 13 * blink);
        oval(rx, cy, 8.5, 13 * blink);
        mouth = 'open';
        break;
      case 'confused':
        dash(lx, cy + 3, 14, 0.0, 0, 6);
        dash(rx, cy - 6, 14, -0.42, 0, 6);
        mouth = 'wave';
        break;
      case 'thinking': {
        const tilt = high ? 0.5 : 0.28;
        dash(lx, cy, 17, tilt, 0, high ? 7.5 : 6.5);
        dash(rx, cy, 17, -tilt, 0, high ? 7.5 : 6.5);
        break;
      }
      case 'dragging':
        dash(lx, cy - 2, 14, -0.3, 0, 6.5);
        dash(rx, cy - 2, 14, 0.3, 0, 6.5);
        mouth = 'o';
        break;
      default:
        // Resting face: two short dashes, as on the reference sheet.
        dash(lx, cy, 17 * blink, 0.03, 3, 6);
        dash(rx, cy, 17 * blink, -0.03, 3, 6);
    }

    if (this.isSpeaking) mouth = 'speak';

    const mx = (lx + rx) / 2;
    const my = cy + 36;
    ctx.strokeStyle = INK;
    ctx.fillStyle = INK;
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (mouth === 'smile') {
      ctx.beginPath();
      ctx.moveTo(mx - 12, my - 2);
      ctx.quadraticCurveTo(mx, my + 10, mx + 12, my - 2);
      ctx.stroke();
    } else if (mouth === 'o') {
      ctx.beginPath();
      ctx.ellipse(mx, my + 2, 6, 7, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mouth === 'wave') {
      ctx.beginPath();
      ctx.moveTo(mx - 14, my);
      ctx.quadraticCurveTo(mx - 7, my - 7, mx, my);
      ctx.quadraticCurveTo(mx + 7, my + 7, mx + 14, my);
      ctx.stroke();
    } else if (mouth === 'open') {
      ctx.beginPath();
      ctx.ellipse(mx, my + 1, 8, 9, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mouth === 'eat') {
      const o = this.eatOpen || 0;
      ctx.beginPath();
      ctx.ellipse(mx, my + 2, 6 + o * 11, 3 + o * 17, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mouth === 'sleep') {
      const r = 3.5 + (0.5 + 0.5 * Math.sin(t * 1.25)) * 2;
      ctx.beginPath();
      ctx.ellipse(mx, my + 2, r, r * 1.1, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mouth === 'yawn') {
      const a = this.yawnAmt;
      ctx.beginPath();
      ctx.ellipse(mx, my + 2, 5 + a * 7, 3 + a * 12, 0, 0, Math.PI * 2);
      ctx.fill();
    } else if (mouth === 'speak') {
      const open = 0.5 + 0.5 * Math.sin(t * 20);
      ctx.beginPath();
      ctx.ellipse(mx, my + 1, 8 + open * 3, 3 + open * 8, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Reading glasses while working in Ask mode.
    if (this.state === 'thinking' && this.mode === 'ask') {
      ctx.strokeStyle = INK;
      ctx.lineWidth = 4.5;
      for (const ex of [lx, rx]) {
        ctx.beginPath();
        ctx.arc(ex, cy, 25, 0, Math.PI * 2);
        ctx.stroke();
      }
      ctx.beginPath();
      ctx.moveTo(lx + 25, cy - 2);
      ctx.lineTo(rx - 25, cy - 2);
      ctx.stroke();
    }

    this.faceTexture.needsUpdate = true;
  }

  // -------------------------------------------------------------------------
  // Public API
  // -------------------------------------------------------------------------
  // Ask = glasses while working, Edit = hard hat while working.
  setMode(mode) {
    this.mode = mode === 'ask' ? 'ask' : 'edit';
  }

  // Swallow a file: mouth opens, gulp, the body bulges for a moment.
  eat() {
    this._poke();
    this.eatT = 0;
    this.eatGulped = false;
    this.emitParticles('file', 1);
  }

  setSpeaking(speaking) {
    this.isSpeaking = Boolean(speaking);
  }

  updateCursor(normX, normY) {
    // Any real mouse movement, anywhere on screen, counts as the user being here.
    if (Math.abs(normX - this.rawCursor.x) + Math.abs(normY - this.rawCursor.y) > 0.004) {
      this.cursorStill = 0;
      this._poke();
    }
    this.rawCursor.set(normX, normY);
    this.lookTarget.set(THREE.MathUtils.clamp(normX, -1, 1), THREE.MathUtils.clamp(normY, -1, 1));
  }

  // Resets the nap timer and wakes the slime up with a little start.
  _poke() {
    this.idleFor = 0;
    if (this.sleeping) {
      this.sleeping = false;
      this._bounce(0.32, 1.6);
      this.emitParticles('exclaim', 1);
    }
  }

  _bounce(strength, hop) {
    this.squashVel -= strength * 12;
    if (hop > 0) this.hopVel = Math.max(this.hopVel, Math.min(hop, 3.4));
  }

  _startFidget() {
    const pool = ['stretch', 'bubbles', 'bubbles'];
    if (this.cursorStill > 2.5) pool.push('look', 'look');
    if (this.idleFor > 20) pool.push('yawn', 'yawn');
    const type = pool[Math.floor(Math.random() * pool.length)];
    const dur = { look: 2.6, stretch: 1.6, yawn: 2.2, bubbles: 0.2 }[type];
    this.fidget = { type, age: 0, dur, flag: false };
    if (type === 'bubbles') this.emitParticles('bubbles', 3);
  }

  setDragVelocity(vx, vy) {
    this.dragTiltTarget.set(
      THREE.MathUtils.clamp(vx * 0.025, -0.38, 0.38),
      THREE.MathUtils.clamp(vy * 0.02, -0.25, 0.25)
    );
  }

  triggerBounce(strength = 0.28, hop = 0.0) {
    this._poke();
    this._bounce(strength, hop);
  }

  setState(newState, { effort = this.effort, effect = null, duration = 0 } = {}) {
    this._poke();
    this.fidget = null;
    this.state = newState;
    this.effort = effort;
    this.stateTimer = duration;

    if (newState === 'happy') {
      this.triggerBounce(0.3, 2.6);
      this.emitParticles(effect || 'sparkles', 7);
    } else if (newState === 'excited') {
      this.triggerBounce(0.42, 3.2);
      this.emitParticles(effect || 'exclaim', 5);
      this.runePulse = 1;
    } else if (newState === 'error') {
      this.squashVel -= 7;
    } else if (newState === 'confused') {
      this.triggerBounce(0.2, 1.2);
      this.emitParticles(effect || 'question', 1);
    } else if (newState === 'dragging') {
      this.triggerBounce(0.22, 0);
    } else if (newState === 'thinking') {
      this.runePulse = 1;
    } else if (effect && effect !== 'none') {
      this.emitParticles(effect, 4);
    }
  }

  emitParticles(type = 'sparkles', count = 6) {
    if (!type || type === 'none') return;

    if (type === 'runes') {
      this.runePulse = 1;
      return;
    }

    const sprite = this.sprites[type];
    if (!sprite) return;
    if (this.particles.length > 48) return;

    const isSign = type === 'exclaim' || type === 'question';

    for (let i = 0; i < count; i++) {
      const mat = new THREE.SpriteMaterial({ map: sprite.tex, transparent: true, depthTest: false });
      const s = new THREE.Sprite(mat);

      let size = 0.034 * sprite.pixels;
      let x;
      let y;
      let vx;
      let vy;
      let maxAge;
      let gravity;

      if (type === 'zzz') {
        size = 0.04 * sprite.pixels * (0.8 + Math.random() * 0.4);
        x = 0.42 + Math.random() * 0.12;
        y = 0.85;
        vx = 0.16;
        vy = 0.2;
        maxAge = 2.4;
        gravity = 0;
      } else if (type === 'file') {
        // A file flying into the mouth.
        size = 0.05 * sprite.pixels;
        x = 1.1;
        y = 1.05;
        vx = -2.4;
        vy = -1.55;
        maxAge = 0.46;
        gravity = 0;
      } else if (isSign) {
        size = 0.05 * sprite.pixels;
        x = (Math.random() - 0.5) * 0.2;
        y = 1.15;
        vx = 0;
        vy = 0.25;
        maxAge = 1.5;
        gravity = 0;
      } else {
        const ang = Math.PI * (0.12 + Math.random() * 0.76);
        const r = 0.7 + Math.random() * 0.5;
        x = Math.cos(ang) * r;
        y = 0.1 + Math.sin(ang) * r * 0.75;
        vx = Math.cos(ang) * (0.15 + Math.random() * 0.3);
        vy = 0.25 + Math.random() * 0.45;
        maxAge = 0.9 + Math.random() * 0.7;
        gravity = type === 'bubbles' ? 0.05 : -0.18;
        size *= 0.8 + Math.random() * 0.5;
      }

      s.position.set(x, y, 0.8);
      s.scale.set(size * sprite.aspect, size, 1);
      s.renderOrder = 6;
      this.scene.add(s);
      this.particles.push({ sprite: s, vx, vy, gravity, age: 0, maxAge, baseW: size * sprite.aspect, baseH: size, sign: isSign });
    }
  }

  _targetPalette() {
    if (this.state === 'thinking') return PALETTES[`thinking_${this.effort}`] || PALETTES.thinking_medium;
    if (this.state === 'idle' && this.sleeping) return PALETTES.sleeping;
    return PALETTES[this.state] || PALETTES.idle;
  }

  // -------------------------------------------------------------------------
  // Frame loop
  // -------------------------------------------------------------------------
  _animate() {
    this.animFrameId = requestAnimationFrame(this._animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const t = this.clock.elapsedTime;
    const high = this.effort === 'high';

    if (this.stateTimer > 0) {
      this.stateTimer -= dt;
      if (this.stateTimer <= 0 && !['dragging', 'thinking'].includes(this.state)) {
        // Pulling itself back together after a failure.
        if (this.state === 'error') this._bounce(0.3, 1.4);
        this.state = 'idle';
      }
    }

    // Idle life -------------------------------------------------------------
    let eatOpen = 0;
    if (this.eatT >= 0) {
      this.eatT += dt;
      const e = this.eatT;
      eatOpen = e < 0.45 ? Math.min(1, e / 0.3) : Math.max(0, 1 - (e - 0.45) / 0.28);
      if (e >= 0.45 && !this.eatGulped) {
        this.eatGulped = true;
        this.squashVel += 2.6;
      }
      if (e > 1.4) this.eatT = -1;
    }
    this.eatOpen = eatOpen;
    const idleish = this.state === 'idle' && !this.isSpeaking && this.eatT < 0;
    this.cursorStill += dt;
    if (idleish) {
      this.idleFor += dt;
      if (!this.sleeping && this.idleFor > SLEEP_AFTER) {
        this.sleeping = true;
        this.fidget = null;
        this.ambientAccum = 0;
      }
    } else {
      this.idleFor = 0;
      this.sleeping = false;
      this.fidget = null;
    }

    if (idleish && !this.sleeping) {
      if (this.fidget) {
        this.fidget.age += dt;
        if (this.fidget.age >= this.fidget.dur) this.fidget = null;
      } else if ((this.fidgetTimer -= dt) <= 0) {
        this._startFidget();
        this.fidgetTimer = 7 + Math.random() * 7;
      }
    }

    const fid = this.fidget;
    const fp = fid ? fid.age / fid.dur : 0;
    const env = fid ? Math.sin(Math.PI * Math.min(1, fp)) : 0;
    this.yawnAmt = fid?.type === 'yawn' ? env : Math.max(0, this.yawnAmt - dt * 4);

    // Colours ---------------------------------------------------------------
    const p = this._targetPalette();
    const k = Math.min(1, dt * 5);
    this.uniforms.uTop.value.lerp(toColor(p.top), k);
    this.uniforms.uBottom.value.lerp(toColor(p.bottom), k);
    this.uniforms.uDeep.value.lerp(toColor(p.deep), k);
    this.uniforms.uGlow.value.lerp(toColor(p.glow), k);

    let glow = p.glowAmt;
    let auraTarget = 0;
    let ringTarget = 0;
    if (this.state === 'thinking') {
      const pulse = high ? 0.22 : this.effort === 'medium' ? 0.08 : 0.03;
      glow += Math.sin(t * (high ? 12 : 5)) * pulse;
      auraTarget = high ? 0.55 + Math.sin(t * 12) * 0.15 : this.effort === 'medium' ? 0.12 : 0;
      ringTarget = high ? 0.95 : this.effort === 'medium' ? 0.55 : 0.3;
    } else if (this.state === 'excited') {
      auraTarget = 0.25;
      ringTarget = 0.55;
    }
    ringTarget = Math.max(ringTarget, this.runePulse * 0.8);
    this.runePulse = Math.max(0, this.runePulse - dt * 0.7);

    const set = (m, key, v) => { m.material.uniforms[key].value = v; };
    for (const mesh of [this.backMesh, this.frontMesh]) {
      mesh.material.uniforms.uTop.value.copy(this.uniforms.uTop.value);
      mesh.material.uniforms.uBottom.value.copy(this.uniforms.uBottom.value);
      mesh.material.uniforms.uDeep.value.copy(this.uniforms.uDeep.value);
      mesh.material.uniforms.uGlow.value.copy(this.uniforms.uGlow.value);
      set(mesh, 'uGlowAmt', Math.max(0, glow));
    }
    this.aura.material.opacity += (auraTarget - this.aura.material.opacity) * Math.min(1, dt * 6);
    this.ringUniforms.uAlpha.value += (ringTarget - this.ringUniforms.uAlpha.value) * Math.min(1, dt * 5);
    this.ringUniforms.uTime.value = t;
    this.ringUniforms.uColor.value.set(high && this.state === 'thinking' ? '#ffcf6a' : '#6fd3ff');

    // Squash & stretch --------------------------------------------------------
    let rest = 1.0 + Math.sin(t * 2.6) * 0.04;
    if (this.isSpeaking) rest += Math.sin(t * 15) * 0.025;
    if (this.state === 'dragging') rest = 1.12 + Math.sin(t * 10) * 0.03;
    else if (this.state === 'thinking') {
      const f = high ? 15 : this.effort === 'medium' ? 8 : 4;
      const a = high ? 0.075 : this.effort === 'medium' ? 0.05 : 0.03;
      rest = 1.0 + Math.sin(t * f) * a;
    } else if (this.state === 'excited') rest = 1.0 + Math.sin(t * 11) * 0.07;
    else if (this.state === 'error') rest = 0.58 + Math.sin(t * 3) * 0.012;
    else if (this.eatT >= 0) rest = this.eatT < 0.45 ? 1.0 : 1.0 + 0.14 * Math.max(0, 1 - (this.eatT - 0.45) / 0.9);
    else if (this.sleeping) rest = 1.0 + Math.sin(t * 1.25) * 0.055 - 0.03;
    else if (fid?.type === 'stretch') rest = 1.0 + env * 0.13;
    else if (fid?.type === 'yawn') rest = 1.0 + env * 0.06;

    this.squashVel += (rest - this.squashY) * 140 * dt;
    this.squashVel *= Math.exp(-10.5 * dt);
    this.squashY += this.squashVel * dt;
    const sy = THREE.MathUtils.clamp(this.squashY, this.state === 'error' ? 0.42 : 0.72, 1.2);
    const sxz = 1 / Math.sqrt(sy);

    if (this.hopY > 0 || this.hopVel !== 0) {
      this.hopVel -= 13.5 * dt;
      this.hopY += this.hopVel * dt;
      if (this.hopY <= 0) {
        this.hopY = 0;
        if (Math.abs(this.hopVel) > 1.1) this.squashVel -= Math.abs(this.hopVel) * 2.0;
        this.hopVel = 0;
      }
    }
    if (this.state === 'excited' && this.hopY === 0 && Math.sin(t * 7) > 0.88) this.hopVel = 2.2;

    this.slimeRoot.scale.set(sxz, sy, sxz);

    // Props worn while working.
    const hatTarget = this.state === 'thinking' && this.mode === 'edit' ? 1 : 0;
    this.hatAmt += (hatTarget - this.hatAmt) * Math.min(1, dt * 9);
    this.hat.visible = this.hatAmt > 0.03;
    // Counter the body's squash so the hat keeps its own shape.
    this.hat.scale.set(this.hatAmt / sxz, this.hatAmt / sy, this.hatAmt / sxz);

    // Shake while thinking hard ---------------------------------------------
    let shakeX = 0;
    let shakeY = 0;
    if (this.state === 'thinking') {
      const amp = high ? 0.06 : this.effort === 'medium' ? 0.016 : 0.004;
      const spd = high ? 46 : 24;
      shakeX = Math.sin(t * spd) * amp;
      shakeY = Math.cos(t * spd * 1.3) * amp * 0.6;

      this.ambientAccum += dt;
      const every = high ? 0.22 : this.effort === 'medium' ? 0.6 : 1.4;
      if (this.ambientAccum >= every) {
        this.ambientAccum = 0;
        this.emitParticles(high ? 'lightning' : this.effort === 'medium' ? 'sparkles' : 'bubbles', 1);
      }
    } else if (this.state === 'idle') {
      this.ambientAccum += dt;
      if (this.sleeping && this.ambientAccum >= 1.9) {
        this.ambientAccum = 0;
        this.emitParticles('zzz', 1);
      } else if (!this.sleeping && this.ambientAccum >= 4) {
        this.ambientAccum = 0;
        this.emitParticles('bubbles', 1);
      }
    }

    const lift = this.state === 'dragging' ? 0.16 : 0;
    this.slimeRoot.position.set(shakeX, -0.02 + lift + this.hopY + shakeY, 0);
    this.aura.position.y = 0.25 + this.hopY * 0.5;

    // Look + tilt ---------------------------------------------------------------
    // A "look around" fidget glances left, right, then back to the cursor.
    let lookGoal = this.lookTarget;
    let lookSpeed = 9;
    if (this.sleeping) {
      lookGoal = LOOK_HOME;
      lookSpeed = 2;
    } else if (fid?.type === 'look' && fp < 0.75) {
      LOOK_TMP.set(fp < 0.38 ? -0.8 : 0.8, 0.12);
      lookGoal = LOOK_TMP;
      lookSpeed = 6;
    }
    this.lookCurrent.lerp(lookGoal, Math.min(1, dt * lookSpeed));
    this.dragTilt.lerp(this.dragTiltTarget, Math.min(1, dt * 10));
    this.dragTiltTarget.multiplyScalar(Math.exp(-6 * dt));

    let idleTilt = 0;
    if (this.sleeping) idleTilt = 0.05 + Math.sin(t * 0.5) * 0.03;

    const confusedTilt = this.state === 'confused' ? 0.14 + Math.sin(t * 3.2) * 0.04 : 0;
    this.slimeRoot.rotation.y = this.lookCurrent.x * 0.3;
    this.slimeRoot.rotation.x = -this.lookCurrent.y * 0.12 + this.dragTilt.y;
    this.slimeRoot.rotation.z = -this.dragTilt.x + confusedTilt + idleTilt;

    this.blinkTimer -= dt;
    if (this.blinkTimer <= 0) {
      this.blinkAmount = 1;
      this.blinkTimer = 2.8 + Math.random() * 3.5;
    }
    if (this.blinkAmount > 0) this.blinkAmount = Math.max(0, this.blinkAmount - dt * 7);

    this._drawFace(t);

    // Particles -------------------------------------------------------------------
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.age += dt;
      if (q.age >= q.maxAge) {
        this.scene.remove(q.sprite);
        q.sprite.material.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      q.vy += q.gravity * dt;
      q.sprite.position.x += q.vx * dt;
      q.sprite.position.y += q.vy * dt;

      const life = 1 - q.age / q.maxAge;
      let alpha = Math.min(1, life * 2.2);
      if (q.sign) alpha = Math.min(1, q.age * 8, life * 2.5);
      // Fade out before reaching the edge of the canvas.
      const ex = Math.max(0, 1 - Math.max(0, Math.abs(q.sprite.position.x) - 1.1) / 0.4);
      const ey = Math.max(0, 1 - Math.max(0, q.sprite.position.y - 1.15) / 0.4);
      q.sprite.material.opacity = alpha * ex * ey;
      const pop = q.sign ? Math.min(1, q.age * 6) : 0.7 + life * 0.3;
      q.sprite.scale.set(q.baseW * pop, q.baseH * pop, 1);
    }

    this.renderer.render(this.scene, this.camera);
  }

  dispose() {
    if (this.animFrameId) cancelAnimationFrame(this.animFrameId);
    this.faceTexture?.dispose();
    this.renderer.dispose();
  }
}
