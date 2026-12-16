/* Procedural GLSL sources for the battle VFX. */

export const NOISE = /* glsl */ `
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

export const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;

// ----- shaders for billboard sprites --------------------------------------

export const FIRE_FRAG = /* glsl */ `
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

export const GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor; uniform float uOpacity; uniform float uPower;
  varying vec2 vUv;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    float a = pow(clamp(1.0 - r, 0.0, 1.0), uPower);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), a * a * 0.6), a * uOpacity);
  }
`;

export const RING_FRAG = /* glsl */ `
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

export const SPLAT_FRAG = /* glsl */ `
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

export const HOLE_FRAG = /* glsl */ `
  precision highp float;
  uniform float uOpen; uniform float uOpacity;
  varying vec2 vUv;
  void main() {
    float r = length(vUv * 2.0 - 1.0);
    float a = smoothstep(0.31, 0.27, r) * uOpen;
    gl_FragColor = vec4(0.0, 0.0, 0.0, a * uOpacity);
  }
`;

export const DISK_FRAG = /* glsl */ `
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

export const RIBBON_VERT = /* glsl */ `
  attribute float aSide; attribute float aAlong;
  varying float vSide; varying float vAlong;
  void main() { vSide = aSide; vAlong = aAlong; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
`;
export const RIBBON_FRAG = /* glsl */ `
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

export const GEL_VERT = /* glsl */ `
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
export const GEL_FRAG = /* glsl */ `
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

export const ICE_VERT = /* glsl */ `
  varying vec3 vN; varying vec3 vV;
  void main() {
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
export const ICE_FRAG = /* glsl */ `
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

export const PARTICLE_VERT = /* glsl */ `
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
export const PARTICLE_FRAG = /* glsl */ `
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
