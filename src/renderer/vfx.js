import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Battle VFX. Everything here is procedural (shaders + particles), billboarded
// toward the camera, and owns its own lifetime: call update(dt) every frame.
//
//   fireball      flaming projectile with an ember trail and an explosion
//   slime_bullet  wobbling gel bullet that splats and drips
//   black_hole    accretion disk that pulls debris in, then collapses
//   lightning     jagged sky strike with branches and a screen flash
//   ice_shards    volley of ice spears that shatter into frost
//   impact        shared hit burst (flash, shock ring, sparks, smoke)
// ---------------------------------------------------------------------------

const rand = (a, b) => a + Math.random() * (b - a);
const clamp01 = (x) => Math.min(1, Math.max(0, x));
const smooth = (a, b, x) => {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

const NOISE = /* glsl */ `
  float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
  float vnoise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y);
  }
  float fbm(vec2 p) {
    float a = 0.5; float s = 0.0;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
    return s;
  }
`;

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

// ----- shaders for billboard sprites --------------------------------------

const FIRE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime; uniform float uOpacity;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    // Units of half-height; head at the origin, the flame streams toward -x.
    vec2 q = vec2(p.x * 1.526 - 0.65, p.y);
    float d = length(q);
    float n = fbm(q * 3.2 + vec2(uTime * 5.0, 0.0));
    float n2 = fbm(q * 6.5 + vec2(uTime * 9.0, uTime * 1.7));
    float edge = 0.34 + (n - 0.5) * 0.2;
    float head = smoothstep(edge, edge - 0.07, d);
    float tx = clamp(-q.x / 1.15, 0.0, 1.0);
    float width = mix(0.3, 0.015, tx);
    float wob = (n2 - 0.5) * 0.3 * tx;
    float tail = smoothstep(width, width * 0.25, abs(q.y + wob)) * smoothstep(0.0, 0.1, 0.25 - q.x) * (1.0 - tx);
    tail *= smoothstep(0.22, 0.62, n + (1.0 - tx) * 0.5);
    float dens = max(head, tail * 0.9);
    float heat = clamp(n2 * 0.8 + (1.0 - d / edge) * 0.85 - tx * 0.45, 0.0, 1.0);
    vec3 c = mix(vec3(0.5, 0.04, 0.0), vec3(1.0, 0.33, 0.03), smoothstep(0.0, 0.4, heat));
    c = mix(c, vec3(1.0, 0.7, 0.14), smoothstep(0.35, 0.75, heat));
    c = mix(c, vec3(1.0, 0.95, 0.72), smoothstep(0.8, 1.0, heat) * head);
    gl_FragColor = vec4(c, dens * uOpacity);
  }
`;

const GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor; uniform float uOpacity; uniform float uPower;
  varying vec2 vUv;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    float a = pow(clamp(1.0 - r, 0.0, 1.0), uPower);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), a * a * 0.6), a * uOpacity);
  }
`;

const RING_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor; uniform float uOpacity; uniform float uProgress;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float ang = atan(p.y, p.x);
    float edge = 0.62 + 0.3 * uProgress;
    float wob = (vnoise(vec2(ang * 3.0, uProgress * 4.0)) - 0.5) * 0.08;
    float w = mix(0.14, 0.04, uProgress);
    float ring = smoothstep(w, 0.0, abs(r - edge - wob));
    float inner = smoothstep(edge, edge - 0.5, r) * 0.18;
    gl_FragColor = vec4(mix(uColor, vec3(1.0), ring * 0.55), (ring + inner) * uOpacity * step(r, 1.0));
  }
`;

const SPLAT_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor; uniform float uOpacity; uniform float uProgress; uniform float uSeed;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float ang = atan(p.y, p.x);
    float lobes = vnoise(vec2(ang * 1.5 + uSeed, uSeed)) * 0.07;
    float body = smoothstep(0.56 + lobes, 0.5 + lobes, r);
    // Drips run down from the lower half and stretch as it slides.
    float dripX = vnoise(vec2(p.x * 5.0 + uSeed, 1.0));
    float drip = smoothstep(0.55, 0.8, dripX) * smoothstep(0.1, -0.5, p.y) * smoothstep(-0.2 - uProgress * 0.6, 0.0, p.y + 0.25) * smoothstep(0.38, 0.1, abs(fract(p.x * 2.5 + uSeed) - 0.5));
    float a = clamp(body + drip * 0.5, 0.0, 1.0);
    float rim = smoothstep(0.35, 0.0, abs(r - (0.48 + lobes * 0.5)));
    vec3 c = mix(vec3(0.38, 0.86, 0.95), vec3(0.8, 1.0, 1.0), rim * 0.7 + smoothstep(0.3, -0.2, p.y - 0.15) * 0.15);
    gl_FragColor = vec4(c, a * uOpacity * (0.62 + rim * 0.3));
  }
`;

const HOLE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uOpen; uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    float a = smoothstep(0.31, 0.27, r) * uOpen;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a * uOpacity);
  }
`;

const DISK_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime; uniform float uOpen; uniform float uOpacity;
  varying vec2 vUv;
  ${NOISE}
  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float rr = length(p);
    // Flat accretion disk, seen at a shallow angle.
    vec2 q = vec2(p.x, p.y * 2.6);
    float r = length(q);
    float ang = atan(q.y, q.x);
    float band = smoothstep(0.27, 0.4, r) * smoothstep(1.0, 0.5, r);
    float arms = 0.5 + 0.5 * sin(ang * 2.0 - log(r + 0.02) * 7.0 + uTime * 4.2);
    float n = fbm(vec2(ang * 1.7 + uTime * 1.3, r * 6.0 - uTime * 0.6));
    float disk = band * (0.28 + 0.72 * arms) * (0.45 + n);
    disk *= 0.6 + 0.6 * (0.5 - 0.5 * cos(ang));              // relativistic beaming: one side brighter
    // Light bent over the top and under the bottom of the horizon.
    float lens = smoothstep(0.11, 0.0, abs(rr - 0.38)) * (0.25 + 0.75 * smoothstep(-0.2, 0.9, abs(p.y) * 2.4)) * 0.55;
    float photon = smoothstep(0.035, 0.0, abs(rr - 0.3)) * (0.35 + 0.5 * (0.5 - 0.5 * cos(atan(p.y, p.x) - 0.6 + uTime * 0.7)) + 0.35 * fbm(vec2(atan(p.y, p.x) * 2.0 + uTime, 1.0)));
    vec3 hot = mix(vec3(1.0, 0.5, 0.12), vec3(0.62, 0.22, 1.0), smoothstep(0.32, 0.95, r));
    hot = mix(hot, vec3(1.0, 0.92, 0.72), smoothstep(0.7, 1.2, disk) * 0.7);
    vec3 col = hot * (disk * 1.7 + lens * 1.0) + vec3(1.0, 0.8, 0.55) * photon * 0.65;
    float a = clamp(max(disk, max(lens * 0.9, photon * 0.7)), 0.0, 1.0) * uOpen;
    gl_FragColor = vec4(col, a * uOpacity);
  }
`;

const RIBBON_VERT = /* glsl */ `
  attribute float aSide; attribute float aAlong;
  varying float vSide; varying float vAlong;
  void main() { vSide = aSide; vAlong = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
const RIBBON_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor; uniform vec3 uCore; uniform float uOpacity;
  varying float vSide; varying float vAlong;
  void main() {
    float s = abs(vSide);
    float core = exp(-s * s * 18.0);
    float halo = exp(-s * s * 2.2) * 0.8;
    vec3 c = mix(uColor, uCore, core);
    gl_FragColor = vec4(c, clamp(core + halo, 0.0, 1.0) * uOpacity);
  }
`;

const GEL_VERT = /* glsl */ `
  uniform float uTime;
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 p = position;
    float w = sin(p.x * 7.0 + uTime * 10.0) * sin(p.y * 6.0 - uTime * 8.0) * 0.012;
    p += normal * w;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const GEL_FRAG = /* glsl */ `
  precision highp float;
  uniform float uOpacity;
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 n = normalize(vN); vec3 v = normalize(vV);
    float f = pow(1.0 - abs(dot(n, v)), 2.0);
    float spec = smoothstep(0.86, 0.98, dot(n, normalize(vec3(-0.4, 0.7, 0.6))));
    vec3 c = mix(vec3(0.3, 0.78, 0.95), vec3(0.85, 1.0, 1.0), f);
    c = mix(c, vec3(1.0), spec);
    gl_FragColor = vec4(c, (0.62 + 0.35 * f + spec) * uOpacity);
  }
`;

const ICE_VERT = /* glsl */ `
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const ICE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uOpacity;
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec3 n = normalize(vN); vec3 v = normalize(vV);
    float f = pow(1.0 - abs(dot(n, v)), 1.6);
    float facet = 0.5 + 0.5 * dot(n, normalize(vec3(-0.5, 0.8, 0.4)));
    vec3 c = mix(vec3(0.42, 0.78, 1.0), vec3(0.92, 0.99, 1.0), clamp(f * 0.8 + facet * 0.3, 0.0, 1.0));
    gl_FragColor = vec4(c, (0.7 + 0.3 * f) * uOpacity);
  }
`;

// ----- particles -----------------------------------------------------------

const PARTICLE_VERT = /* glsl */ `
  attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
  uniform float uHeight;
  varying float vA; varying vec3 vC;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = aSize * projectionMatrix[1][1] * uHeight * 0.5 / max(gl_Position.w, 0.01);
    vA = aAlpha; vC = aColor;
  }
`;
const PARTICLE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uHard;
  varying float vA; varying vec3 vC;
  void main() {
    float r = length(gl_PointCoord - 0.5) * 2.0;
    float a = smoothstep(1.0, mix(0.0, 0.7, uHard), r);
    a *= a;
    if (a < 0.01) discard;
    gl_FragColor = vec4(vC, a * vA);
  }
`;

class Particles {
  constructor(scene, view, { max = 160, additive = true, hard = 0 } = {}) {
    this.scene = scene;
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.p = []; // CPU state
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1));
    g.setDrawRange(0, 0);
    this.points = new THREE.Points(
      g,
      new THREE.ShaderMaterial({
        uniforms: { uHeight: view.uHeight, uHard: { value: hard } },
        vertexShader: PARTICLE_VERT,
        fragmentShader: PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
        depthTest: false,
        blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
      })
    );
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    scene.add(this.points);
  }

  emit({
    pos,
    vel = [0, 0, 0],
    life = 0.6,
    size = 0.08,
    sizeEnd = 0,
    color = [1, 1, 1],
    colorEnd = null,
    alpha = 1,
    gravity = 0,
    drag = 0
  }) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({
      x: pos.x,
      y: pos.y,
      z: pos.z,
      vx: vel[0],
      vy: vel[1],
      vz: vel[2],
      life,
      age: 0,
      size,
      sizeEnd,
      color,
      colorEnd: colorEnd || color,
      alpha,
      gravity,
      drag
    });
  }

  update(dt) {
    let n = 0;
    for (let i = this.p.length - 1; i >= 0; i--) {
      const q = this.p[i];
      q.age += dt;
      if (q.age >= q.life) {
        this.p.splice(i, 1);
        continue;
      }
    }
    for (const q of this.p) {
      const k = q.age / q.life;
      q.vy += q.gravity * dt;
      const d = Math.exp(-q.drag * dt);
      q.vx *= d;
      q.vy *= d;
      q.vz *= d;
      q.x += q.vx * dt;
      q.y += q.vy * dt;
      q.z += q.vz * dt;
      this.pos[n * 3] = q.x;
      this.pos[n * 3 + 1] = q.y;
      this.pos[n * 3 + 2] = q.z;
      this.col[n * 3] = q.color[0] + (q.colorEnd[0] - q.color[0]) * k;
      this.col[n * 3 + 1] = q.color[1] + (q.colorEnd[1] - q.color[1]) * k;
      this.col[n * 3 + 2] = q.color[2] + (q.colorEnd[2] - q.color[2]) * k;
      this.size[n] = q.size + (q.sizeEnd - q.size) * k;
      this.alpha[n] = q.alpha * (1 - k) * Math.min(1, q.age * 18);
      n++;
    }
    const g = this.points.geometry;
    g.setDrawRange(0, n);
    for (const a of ['position', 'aColor', 'aSize', 'aAlpha']) g.attributes[a].needsUpdate = true;
  }

  get alive() {
    return this.p.length > 0;
  }

  dispose() {
    this.scene.remove(this.points);
    this.points.geometry.dispose();
    this.points.material.dispose();
  }
}

// ----- the system ------------------------------------------------------------

const hex = (c) => {
  const k = new THREE.Color(c);
  return [k.r, k.g, k.b];
};

export class VfxSystem {
  constructor(scene) {
    this.scene = scene;
    this.list = [];
    this.timers = [];
    this.camera = null;
    this.view = { uHeight: { value: 300 } };
    this.t = 0;
  }

  setView(camera, heightPx) {
    this.camera = camera;
    this.view.uHeight.value = heightPx || 300;
  }

  schedule(delay, fn) {
    this.timers.push({ left: delay, fn });
  }

  update(dt) {
    this.t += dt;
    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.left -= dt;
      if (tm.left <= 0) {
        this.timers.splice(i, 1);
        tm.fn();
      }
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const fx = this.list[i];
      fx.age += dt;
      const alive = fx.update(dt, fx.age);
      if (alive === false) {
        fx.dispose();
        this.list.splice(i, 1);
      }
    }
  }

  clear() {
    this.timers.length = 0;
    for (const fx of this.list) fx.dispose();
    this.list.length = 0;
  }

  dispose() {
    this.clear();
  }

  get busy() {
    return this.list.length > 0;
  }

  // -- helpers ---------------------------------------------------------------

  _add(fx) {
    fx.age = 0;
    this.list.push(fx);
    return fx;
  }

  _billboard(material, w, h, order = 6) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
    m.renderOrder = order;
    this.scene.add(m);
    return m;
  }

  _face(mesh) {
    if (this.camera) mesh.quaternion.copy(this.camera.quaternion);
  }

  _mat(frag, uniforms, additive = true, depthTest = false) {
    return new THREE.ShaderMaterial({
      uniforms,
      vertexShader: QUAD_VERT,
      fragmentShader: frag,
      transparent: true,
      depthWrite: false,
      depthTest,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending
    });
  }

  // -- shared hit burst -------------------------------------------------------

  impact(
    at,
    {
      color = 0xffb060,
      color2 = 0xffffff,
      power = 1,
      sparks = 22,
      smoke = false,
      ground = false,
      groundY = 0,
      drops = false
    } = {}
  ) {
    const c1 = hex(color);
    const c2 = hex(color2);
    const parts = new Particles(this.scene, this.view, { max: 90, additive: !drops, hard: 0.5 });
    const smokeP = smoke ? new Particles(this.scene, this.view, { max: 30, additive: false }) : null;
    for (let i = 0; i < sparks * power; i++) {
      const a = rand(0, Math.PI * 2);
      const e = rand(0.6, 2.6) * (0.7 + 0.5 * power);
      parts.emit({
        pos: at,
        vel: [Math.cos(a) * e, Math.abs(Math.sin(a)) * e * 0.9 + rand(0, 1), rand(-0.6, 0.6)],
        life: rand(0.35, 0.8),
        size: rand(0.03, 0.07) * (drops ? 1.4 : 1),
        sizeEnd: 0.005,
        color: c2,
        colorEnd: c1,
        gravity: drops ? -5.5 : -3.2,
        drag: 1.1
      });
    }
    if (smokeP) {
      for (let i = 0; i < 8 * power; i++) {
        smokeP.emit({
          pos: at.clone().add(new THREE.Vector3(rand(-0.1, 0.1), rand(-0.05, 0.1), rand(-0.05, 0.1))),
          vel: [rand(-0.5, 0.5), rand(0.2, 0.9), rand(-0.2, 0.2)],
          life: rand(0.7, 1.3),
          size: rand(0.18, 0.3) * power,
          sizeEnd: rand(0.45, 0.7) * power,
          color: [0.16, 0.13, 0.12],
          colorEnd: [0.05, 0.05, 0.05],
          alpha: 0.55,
          drag: 1.2
        });
      }
    }
    const flash = this._billboard(
      this._mat(GLOW_FRAG, {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: 1 },
        uPower: { value: 1.6 }
      }),
      1,
      1
    );
    flash.position.copy(at);
    const ring = this._billboard(
      this._mat(RING_FRAG, {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: 1 },
        uProgress: { value: 0 }
      }),
      1,
      1
    );
    ring.position.copy(at);
    let gring = null;
    if (ground) {
      gring = this._billboard(
        this._mat(
          RING_FRAG,
          { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 1 }, uProgress: { value: 0 } },
          true,
          true
        ),
        1,
        1,
        5
      );
      gring.rotation.x = -Math.PI / 2;
      gring.position.set(at.x, groundY + 0.05, at.z);
    }
    const dur = 0.7;
    this._add({
      update: (dt, age) => {
        const k = age / dur;
        parts.update(dt);
        smokeP?.update(dt);
        this._face(flash);
        this._face(ring);
        const fk = clamp01(age / 0.22);
        flash.scale.setScalar((0.45 + fk * 1.4) * power);
        flash.material.uniforms.uOpacity.value = (1 - fk) * 1.2;
        flash.visible = fk < 1;
        const rk = clamp01(age / 0.5);
        ring.scale.setScalar((0.35 + rk * 1.7) * power);
        ring.material.uniforms.uProgress.value = rk;
        ring.material.uniforms.uOpacity.value = (1 - rk) * 0.9;
        if (gring) {
          gring.scale.setScalar((0.4 + rk * 3.0) * power);
          gring.material.uniforms.uProgress.value = rk;
          gring.material.uniforms.uOpacity.value = (1 - rk) * 0.8;
        }
        return k < 1 || parts.alive || (smokeP && smokeP.alive);
      },
      dispose: () => {
        parts.dispose();
        smokeP?.dispose();
        for (const m of [flash, ring, gring]) {
          if (!m) continue;
          this.scene.remove(m);
          m.geometry.dispose();
          m.material.dispose();
        }
      }
    });
  }

  // -- skills -----------------------------------------------------------------

  fireball(from, to, { onHit } = {}) {
    const T = 0.58;
    const core = this._billboard(
      this._mat(FIRE_FRAG, { uTime: { value: 0 }, uOpacity: { value: 1 } }, false),
      2.9,
      1.9
    );
    const halo = this._billboard(
      this._mat(GLOW_FRAG, {
        uColor: { value: new THREE.Color(0xff5a0a) },
        uOpacity: { value: 0.28 },
        uPower: { value: 2.0 }
      }),
      1.6,
      1.6,
      5
    );
    const flame = new Particles(this.scene, this.view, { max: 140 });
    const smoke = new Particles(this.scene, this.view, { max: 60, additive: false });
    const pos = from.clone();
    let hit = false;
    this._add({
      update: (dt, age) => {
        const k = clamp01(age / T);
        if (k < 1) {
          const e = k * k * 0.55 + k * 0.45;
          pos.lerpVectors(from, to, e);
          pos.y += Math.sin(Math.PI * k) * 0.28;
          const grow = smooth(0, 0.18, k);
          core.visible = halo.visible = true;
          core.scale.setScalar(grow);
          halo.scale.setScalar(grow * (1 + Math.sin(age * 40) * 0.06));
          core.position.copy(pos).add(new THREE.Vector3(-0.4 * grow, 0, 0));
          core.renderOrder = 6.5;
          halo.position.copy(pos);
          this._face(core);
          this._face(halo);
          core.material.uniforms.uTime.value = age;
          for (let i = 0; i < 3; i++) {
            flame.emit({
              pos: pos.clone().add(new THREE.Vector3(rand(-0.28, 0), rand(-0.06, 0.06), rand(-0.04, 0.04))),
              vel: [rand(-1.2, -0.2), rand(0.1, 0.7), rand(-0.1, 0.1)],
              life: rand(0.25, 0.5),
              size: rand(0.1, 0.17),
              sizeEnd: 0.02,
              color: [1, 0.5, 0.1],
              colorEnd: [0.55, 0.05, 0.0],
              alpha: 0.7,
              drag: 1.5
            });
          }
          if (Math.random() < 0.7) {
            flame.emit({
              pos,
              vel: [rand(-1.5, -0.4), rand(-0.2, 1.1), rand(-0.4, 0.4)],
              life: rand(0.5, 0.9),
              size: 0.035,
              sizeEnd: 0.005,
              color: [1, 0.85, 0.4],
              gravity: -0.8,
              drag: 0.6
            });
          }
          if (Math.random() < 0.45) {
            smoke.emit({
              pos: pos.clone().add(new THREE.Vector3(-0.2, 0.04, 0)),
              vel: [rand(-0.4, 0), rand(0.2, 0.6), 0],
              life: rand(0.6, 1.0),
              size: 0.1,
              sizeEnd: 0.32,
              color: [0.2, 0.15, 0.13],
              colorEnd: [0.06, 0.06, 0.06],
              alpha: 0.4,
              drag: 1
            });
          }
        } else if (!hit) {
          hit = true;
          core.visible = halo.visible = false;
          this.impact(to, {
            color: 0xff7a1a,
            color2: 0xfff1b0,
            power: 1.5,
            sparks: 26,
            smoke: true,
            ground: true,
            groundY: to.y - 0.34
          });
          for (let i = 0; i < 34; i++) {
            const a = rand(0, Math.PI * 2);
            flame.emit({
              pos: to,
              vel: [Math.cos(a) * rand(0.4, 2.0), rand(0.2, 2.2), Math.sin(a) * 0.5],
              life: rand(0.45, 0.95),
              size: rand(0.2, 0.36),
              sizeEnd: 0.02,
              color: [1, 0.6, 0.15],
              colorEnd: [0.5, 0.05, 0],
              alpha: 0.9,
              drag: 1.4
            });
          }
          onHit?.();
        }
        flame.update(dt);
        smoke.update(dt);
        return k < 1 || flame.alive || smoke.alive;
      },
      dispose: () => {
        flame.dispose();
        smoke.dispose();
        for (const m of [core, halo]) {
          this.scene.remove(m);
          m.geometry.dispose();
          m.material.dispose();
        }
      }
    });
  }

  slimeBullet(from, to, { onHit } = {}) {
    const T = 0.5;
    const mat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uOpacity: { value: 1 } },
      vertexShader: GEL_VERT,
      fragmentShader: GEL_FRAG,
      transparent: true,
      depthWrite: false
    });
    const blob = new THREE.Mesh(new THREE.SphereGeometry(0.15, 32, 24), mat);
    blob.renderOrder = 6;
    this.scene.add(blob);
    const drops = new Particles(this.scene, this.view, { max: 120, additive: false, hard: 0.3 });
    const glint = new Particles(this.scene, this.view, { max: 40, additive: true });
    const pos = from.clone();
    let hit = false;
    let splat = null;
    let splatAge = 0;
    this._add({
      update: (dt, age) => {
        const k = clamp01(age / T);
        mat.uniforms.uTime.value = age;
        if (k < 1) {
          const e = Math.pow(k, 1.35);
          pos.lerpVectors(from, to, e);
          pos.y += Math.sin(Math.PI * k) * 0.04;
          blob.position.copy(pos);
          blob.rotation.z = age * 9;
          const stretch = 1 + 0.1 * Math.sin(Math.PI * Math.min(1, k * 1.3));
          blob.scale.set(stretch, 1 / Math.sqrt(stretch), 1 / Math.sqrt(stretch));
          for (let i = 0; i < 2; i++) {
            drops.emit({
              pos: pos.clone().add(new THREE.Vector3(rand(-0.12, 0), rand(-0.06, 0.06), rand(-0.04, 0.04))),
              vel: [rand(-0.6, 0), rand(-0.2, 0.4), rand(-0.1, 0.1)],
              life: rand(0.35, 0.6),
              size: rand(0.035, 0.07),
              sizeEnd: 0.015,
              color: [0.4, 0.85, 0.97],
              colorEnd: [0.3, 0.7, 0.9],
              alpha: 0.85,
              gravity: -2.4,
              drag: 1.2
            });
          }
          if (Math.random() < 0.5)
            glint.emit({
              pos,
              vel: [rand(-0.4, 0.2), rand(-0.2, 0.4), 0],
              life: 0.3,
              size: 0.045,
              sizeEnd: 0,
              color: [0.8, 1, 1]
            });
        } else if (!hit) {
          hit = true;
          blob.visible = false;
          // Splat on the target, plus a spray of droplets.
          splat = this._billboard(
            this._mat(
              SPLAT_FRAG,
              {
                uColor: { value: new THREE.Color(0x5fd6f2) },
                uOpacity: { value: 1 },
                uProgress: { value: 0 },
                uSeed: { value: rand(0, 20) }
              },
              false
            ),
            0.8,
            0.8,
            7
          );
          splat.position.copy(to).add(new THREE.Vector3(-0.12, 0, 0.25));
          this.impact(to, { color: 0x6fe0ff, color2: 0xe6ffff, power: 0.9, sparks: 18, drops: true });
          for (let i = 0; i < 26; i++) {
            const a = rand(0, Math.PI * 2);
            const e = rand(0.5, 2.2);
            drops.emit({
              pos: to,
              vel: [Math.cos(a) * e - 0.5, Math.abs(Math.sin(a)) * e + 0.3, rand(-0.3, 0.5)],
              life: rand(0.5, 0.95),
              size: rand(0.04, 0.1),
              sizeEnd: 0.02,
              color: [0.45, 0.88, 0.98],
              colorEnd: [0.3, 0.7, 0.9],
              alpha: 0.9,
              gravity: -5,
              drag: 0.7
            });
          }
          onHit?.();
        }
        if (splat) {
          splatAge += dt;
          const sk = clamp01(splatAge / 0.14);
          const slide = clamp01(splatAge / 1.0);
          this._face(splat);
          const sz = 0.3 + 0.5 * (1 - Math.pow(1 - sk, 3));
          splat.scale.set(sz, sz * (1 + slide * 0.3), 1);
          splat.position.y -= dt * 0.12 * slide;
          splat.material.uniforms.uProgress.value = slide;
          splat.material.uniforms.uOpacity.value = 1 - smooth(0.45, 1.0, splatAge);
        }
        drops.update(dt);
        glint.update(dt);
        return k < 1 || splatAge < 1.0 || drops.alive;
      },
      dispose: () => {
        drops.dispose();
        glint.dispose();
        this.scene.remove(blob);
        blob.geometry.dispose();
        mat.dispose();
        if (splat) {
          this.scene.remove(splat);
          splat.geometry.dispose();
          splat.material.dispose();
        }
      }
    });
  }

  blackHole(at, { duration = 1.9 } = {}) {
    const size = 2.3;
    const hole = this._billboard(
      this._mat(HOLE_FRAG, { uOpen: { value: 0 }, uOpacity: { value: 1 } }, false),
      size,
      size,
      6
    );
    const disk = this._billboard(
      this._mat(DISK_FRAG, { uTime: { value: 0 }, uOpen: { value: 0 }, uOpacity: { value: 1 } }),
      size,
      size,
      7
    );
    const glow = this._billboard(
      this._mat(GLOW_FRAG, {
        uColor: { value: new THREE.Color(0x7a3cff) },
        uOpacity: { value: 0.0 },
        uPower: { value: 2.2 }
      }),
      3.4,
      3.4,
      5
    );
    const flash = this._billboard(
      this._mat(GLOW_FRAG, {
        uColor: { value: new THREE.Color(0xe6d2ff) },
        uOpacity: { value: 0 },
        uPower: { value: 1.4 }
      }),
      1,
      1,
      8
    );
    const dust = new Particles(this.scene, this.view, { max: 260 });
    const bodies = [];
    for (let i = 0; i < 26; i++)
      bodies.push({ ang: rand(0, Math.PI * 2), rad: rand(0.5, 1.15), spd: rand(0.8, 1.6), warm: Math.random() < 0.45 });
    const centre = at.clone();
    let burst = false;
    this._add({
      update: (dt, age) => {
        const k = age / duration;
        const open = smooth(0, 0.22, k) * (1 - smooth(0.86, 1.0, k));
        const spin = 0.55 + 0.45 * open;
        for (const m of [hole, disk, glow, flash]) {
          m.position.copy(centre);
          this._face(m);
        }
        const sc = 0.15 + 0.85 * smooth(0, 0.26, k) - 0.8 * smooth(0.86, 1.0, k);
        hole.scale.setScalar(Math.max(0.001, sc));
        disk.scale.setScalar(Math.max(0.001, sc));
        glow.scale.setScalar(Math.max(0.001, sc * (1 + Math.sin(age * 9) * 0.04)));
        hole.material.uniforms.uOpen.value = open;
        disk.material.uniforms.uOpen.value = open;
        disk.material.uniforms.uTime.value = age * spin;
        glow.material.uniforms.uOpacity.value = open * 0.6;
        // Debris spirals in toward the horizon and leaves streaks behind.
        for (const b of bodies) {
          const w = b.spd * (1.8 / (b.rad + 0.15));
          b.ang += w * dt * (0.7 + open);
          b.rad -= dt * (0.28 + 0.4 * (1.2 - b.rad)) * open;
          if (b.rad < 0.14 || k > 0.88) {
            b.rad = rand(0.8, 1.2) * (k > 0.88 ? 0.5 : 1);
            b.ang = rand(0, Math.PI * 2);
          }
          if (open < 0.3) continue;
          const px = centre.x + Math.cos(b.ang) * b.rad * sc * 1.05;
          const py = centre.y + Math.sin(b.ang) * b.rad * sc * 0.36;
          dust.emit({
            pos: new THREE.Vector3(px, py, centre.z + 0.05),
            vel: [0, 0, 0],
            life: 0.32,
            size: 0.05 * (0.6 + b.rad),
            sizeEnd: 0.006,
            color: b.warm ? [1, 0.6, 0.2] : [0.72, 0.5, 1],
            colorEnd: [0.3, 0.1, 0.6],
            alpha: 0.9
          });
        }
        // Final collapse: a bright pinch and an outward burst.
        const cp = smooth(0.9, 1.0, k);
        flash.scale.setScalar(0.3 + cp * 2.2);
        flash.material.uniforms.uOpacity.value = cp * (1 - smooth(0.985, 1.0, k)) * 1.1;
        if (k > 0.9 && !burst) {
          burst = true;
          this.impact(centre, { color: 0xa96bff, color2: 0xffffff, power: 1.7, sparks: 30, smoke: false });
        }
        dust.update(dt);
        return k < 1 || dust.alive;
      },
      dispose: () => {
        dust.dispose();
        for (const m of [hole, disk, glow, flash]) {
          this.scene.remove(m);
          m.geometry.dispose();
          m.material.dispose();
        }
      }
    });
  }

  // Jagged ribbon helper: builds the strip geometry for a polyline.
  _bolt(color, core) {
    const MAX = 80;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAX * 2 * 3), 3));
    geo.setAttribute('aSide', new THREE.BufferAttribute(new Float32Array(MAX * 2), 1));
    geo.setAttribute('aAlong', new THREE.BufferAttribute(new Float32Array(MAX * 2), 1));
    geo.setIndex(new THREE.BufferAttribute(new Uint16Array((MAX - 1) * 6), 1));
    const mesh = new THREE.Mesh(
      geo,
      new THREE.ShaderMaterial({
        uniforms: {
          uColor: { value: new THREE.Color(color) },
          uCore: { value: new THREE.Color(core) },
          uOpacity: { value: 1 }
        },
        vertexShader: RIBBON_VERT,
        fragmentShader: RIBBON_FRAG,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide
      })
    );
    mesh.frustumCulled = false;
    mesh.renderOrder = 7;
    this.scene.add(mesh);
    mesh.userData.set = (pts, width) => {
      const pa = geo.attributes.position;
      const sa = geo.attributes.aSide;
      const la = geo.attributes.aAlong;
      const n = Math.min(pts.length, MAX);
      for (let i = 0; i < n; i++) {
        const a = pts[Math.max(0, i - 1)];
        const b = pts[Math.min(n - 1, i + 1)];
        let tx = b.x - a.x;
        let ty = b.y - a.y;
        const l = Math.hypot(tx, ty) || 1;
        tx /= l;
        ty /= l;
        const nx = -ty;
        const ny = tx;
        const w = width * (0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, (i + 0.5) / n)));
        pa.setXYZ(i * 2, pts[i].x + nx * w, pts[i].y + ny * w, pts[i].z);
        pa.setXYZ(i * 2 + 1, pts[i].x - nx * w, pts[i].y - ny * w, pts[i].z);
        sa.setX(i * 2, 1);
        sa.setX(i * 2 + 1, -1);
        la.setX(i * 2, i / n);
        la.setX(i * 2 + 1, i / n);
      }
      const idx = geo.index;
      for (let i = 0; i < n - 1; i++) {
        const o = i * 6;
        const v = i * 2;
        idx.setX(o, v);
        idx.setX(o + 1, v + 1);
        idx.setX(o + 2, v + 2);
        idx.setX(o + 3, v + 1);
        idx.setX(o + 4, v + 3);
        idx.setX(o + 5, v + 2);
      }
      geo.setDrawRange(0, (n - 1) * 6);
      pa.needsUpdate = true;
      sa.needsUpdate = true;
      la.needsUpdate = true;
      idx.needsUpdate = true;
    };
    return mesh;
  }

  _jag(from, to, segs, amp) {
    const pts = [];
    for (let i = 0; i <= segs; i++) {
      const k = i / segs;
      const p = new THREE.Vector3().lerpVectors(from, to, k);
      if (i > 0 && i < segs) {
        p.x += rand(-amp, amp) * (1 - k * 0.5);
        p.y += rand(-amp, amp) * 0.25;
      }
      pts.push(p);
    }
    return pts;
  }

  lightning(at, { onHit } = {}) {
    const top = new THREE.Vector3(at.x + rand(-0.35, 0.1), at.y + 1.35, at.z + 0.1);
    const main = this._bolt(0x7fb4ff, 0xffffff);
    const branches = [this._bolt(0x7fb4ff, 0xe9f2ff), this._bolt(0x7fb4ff, 0xe9f2ff)];
    const arcs = [this._bolt(0x9cc8ff, 0xffffff), this._bolt(0x9cc8ff, 0xffffff), this._bolt(0x9cc8ff, 0xffffff)];
    const flash = this._billboard(
      this._mat(GLOW_FRAG, {
        uColor: { value: new THREE.Color(0x9cc4ff) },
        uOpacity: { value: 0 },
        uPower: { value: 0.7 }
      }),
      4.2,
      4.2,
      4
    );
    const sparks = new Particles(this.scene, this.view, { max: 80, hard: 0.6 });
    const dur = 0.55;
    let acc = 1;
    let struck = false;
    const target = at.clone();
    target.z += 0.1;
    this._add({
      update: (dt, age) => {
        const k = age / dur;
        acc += dt;
        if (acc > 0.04) {
          // re-roll the path ~25x/s so it flickers
          acc = 0;
          const pts = this._jag(top, target, 16, 0.2);
          main.userData.set(pts, 0.13);
          branches.forEach((b, i) => {
            const s = pts[5 + i * 4];
            const e = s.clone().add(new THREE.Vector3(rand(-0.6, 0.6), -rand(0.3, 0.6), 0));
            b.userData.set(this._jag(s, e, 6, 0.12), 0.075);
          });
          arcs.forEach((a) => {
            const s = target.clone().add(new THREE.Vector3(rand(-0.2, 0.2), rand(-0.3, 0.3), 0));
            const e = s.clone().add(new THREE.Vector3(rand(-0.4, 0.4), rand(-0.3, 0.3), 0));
            a.userData.set(this._jag(s, e, 5, 0.07), 0.055);
          });
        }
        // Two strikes: a precursor flicker, then the main hit.
        const env = k < 0.12 ? 0.45 + 0.4 * Math.sin(age * 90) : k < 0.2 ? 0.1 : 1 - smooth(0.35, 1, k);
        main.material.uniforms.uOpacity.value = Math.max(0, env) * (1.0 + Math.random() * 0.4);
        branches.forEach((b) => {
          b.material.uniforms.uOpacity.value = Math.max(0, env) * 0.7;
        });
        arcs.forEach((a) => {
          a.material.uniforms.uOpacity.value = k > 0.2 ? Math.max(0, env) * (Math.random() < 0.6 ? 1 : 0) : 0;
        });
        flash.position.copy(target);
        this._face(flash);
        flash.material.uniforms.uOpacity.value = k > 0.2 ? (1 - smooth(0.2, 0.55, k)) * 0.45 : 0;
        if (k > 0.2 && !struck) {
          struck = true;
          this.impact(at, {
            color: 0x7fb4ff,
            color2: 0xffffff,
            power: 1.2,
            sparks: 26,
            ground: true,
            groundY: at.y - 0.34
          });
          onHit?.();
        }
        sparks.update(dt);
        return k < 1 || sparks.alive;
      },
      dispose: () => {
        sparks.dispose();
        for (const m of [main, ...branches, ...arcs, flash]) {
          this.scene.remove(m);
          m.geometry.dispose();
          m.material.dispose();
        }
      }
    });
  }

  iceShards(from, to, { onHit } = {}) {
    const N = 5;
    let geo = new THREE.ConeGeometry(0.07, 0.7, 6, 1);
    geo.rotateZ(-Math.PI / 2); // tip points +x
    geo = geo.toNonIndexed();
    geo.computeVertexNormals(); // faceted, like cut ice
    const mat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 1 } },
      vertexShader: ICE_VERT,
      fragmentShader: ICE_FRAG,
      transparent: true,
      depthWrite: false
    });
    const mist = new Particles(this.scene, this.view, { max: 160 });
    const frost = new Particles(this.scene, this.view, { max: 120, additive: false, hard: 0.4 });
    const shards = [];
    for (let i = 0; i < N; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.renderOrder = 6;
      m.visible = false;
      this.scene.add(m);
      const fan = i - (N - 1) / 2;
      const start = from.clone().add(new THREE.Vector3(rand(-0.05, 0.05), fan * 0.17 + 0.08, rand(-0.1, 0.1)));
      const end = to.clone().add(new THREE.Vector3(rand(-0.05, 0.05), fan * 0.06, rand(-0.08, 0.08)));
      m.rotation.order = 'ZYX';
      shards.push({
        m,
        start,
        end,
        delay: i * 0.07,
        T: rand(0.3, 0.38),
        off: end.clone().sub(to),
        angle: Math.atan2(end.y - start.y, end.x - start.x),
        spin: rand(-5, 5),
        done: false
      });
    }
    let hits = 0;
    this._add({
      update: (dt, age) => {
        let live = false;
        for (const s of shards) {
          const k = (age - s.delay) / s.T;
          if (k < 0) {
            live = true;
            continue;
          }
          if (k < 1) {
            live = true;
            s.m.visible = true;
            const p = new THREE.Vector3().lerpVectors(s.start, s.end, k * k * 0.5 + k * 0.5);
            s.m.position.copy(p);
            s.m.rotation.z = s.angle;
            s.m.rotation.x = age * s.spin;
            s.m.scale.setScalar(0.5 + 0.6 * smooth(0, 0.2, k));
            mist.emit({
              pos: p,
              vel: [rand(-0.5, 0), rand(-0.2, 0.3), 0],
              life: rand(0.25, 0.45),
              size: rand(0.05, 0.1),
              sizeEnd: 0.01,
              color: [0.8, 0.95, 1],
              colorEnd: [0.4, 0.7, 1],
              alpha: 0.8,
              drag: 1.2
            });
          } else if (!s.done) {
            s.done = true;
            s.m.visible = false;
            const p = to.clone().add(s.off);
            hits++;
            for (let i = 0; i < 9; i++) {
              const a = rand(0, Math.PI * 2);
              frost.emit({
                pos: p,
                vel: [Math.cos(a) * rand(0.4, 1.8) - 0.4, Math.abs(Math.sin(a)) * rand(0.3, 1.6), rand(-0.3, 0.3)],
                life: rand(0.4, 0.8),
                size: rand(0.03, 0.07),
                sizeEnd: 0.01,
                color: [0.85, 0.97, 1],
                colorEnd: [0.5, 0.8, 1],
                alpha: 0.95,
                gravity: -4,
                drag: 0.8
              });
            }
            if (hits === N) {
              this.impact(to, {
                color: 0x8fd8ff,
                color2: 0xffffff,
                power: 1.25,
                sparks: 24,
                ground: true,
                groundY: to.y - 0.34
              });
              for (let i = 0; i < 22; i++) {
                mist.emit({
                  pos: to.clone().add(new THREE.Vector3(rand(-0.15, 0.15), rand(-0.3, 0.2), rand(-0.1, 0.2))),
                  vel: [rand(-0.7, 0.7), rand(0, 0.5), rand(-0.2, 0.3)],
                  life: rand(0.6, 1.2),
                  size: rand(0.12, 0.24),
                  sizeEnd: 0.4,
                  color: [0.78, 0.94, 1],
                  colorEnd: [0.55, 0.8, 1],
                  alpha: 0.5,
                  drag: 1.4
                });
              }
              onHit?.();
            }
          }
        }
        mist.update(dt);
        frost.update(dt);
        return live || mist.alive || frost.alive;
      },
      dispose: () => {
        mist.dispose();
        frost.dispose();
        for (const s of shards) this.scene.remove(s.m);
        geo.dispose();
        mat.dispose();
      }
    });
  }
}
