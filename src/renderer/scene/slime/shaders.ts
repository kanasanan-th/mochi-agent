/* GLSL sources for the slime body, flames, skill effects and rune ring. */

export const BODY_VERT = /* glsl */ `
  uniform float uCrawlPhase;
  uniform float uCrawlAmt;
  uniform float uCrawlDir;
  uniform vec2 uInertia;
  uniform float uRipple;
  uniform float uTime;
  varying vec3 vN;
  varying vec3 vV;
  varying vec3 vP;
  void main() {
    vec3 p = position;
    float topMask = clamp((p.y + 0.42) * 0.85, 0.0, 1.0);
    float baseMask = clamp(1.0 - (p.y + 0.5) * 0.72, 0.0, 1.0);

    // 1. Soft-body inertia lag: upper gel dome trails acceleration & overshoots on stop
    p.x += uInertia.x * topMask * topMask * 0.42;
    p.y += uInertia.y * topMask * 0.28;
    // Volume-preserving lateral bulge when vertically compressed by inertia
    float bulge = clamp(-uInertia.y * 0.16, -0.14, 0.18);
    p.x *= 1.0 + bulge * baseMask;
    p.z *= 1.0 + bulge * baseMask;

    // 2. Peristaltic fluid crawl wave along travel axis
    if (uCrawlAmt > 0.001) {
      float along = p.x * uCrawlDir;
      float wave = sin(uCrawlPhase - along * 2.2);
      p.x += uCrawlDir * wave * 0.12 * baseMask * uCrawlAmt;
      p.y += cos(uCrawlPhase - along * 1.9) * 0.075 * topMask * uCrawlAmt;
      p.x += uCrawlDir * (p.y + 0.45) * 0.07 * sin(uCrawlPhase) * uCrawlAmt;
      // Volume-preserving inchworm: lengthen along the travel axis, then thin
      // the other two axes by 1/sqrt(stretch) so the body never changes volume.
      float stretch = 1.0 + 0.12 * sin(uCrawlPhase - 0.6) * uCrawlAmt;
      p.x *= stretch;
      float thin = inversesqrt(stretch);
      p.z *= thin;
      p.y = (p.y + 0.5) * thin - 0.5;
    }

    // 3. Damped surface-tension ripple on impacts, eating, or casting skills
    if (uRipple > 0.002) {
      float rWave = sin(length(position.xz) * 7.5 - uTime * 18.0 + position.y * 4.0);
      p += normal * (rWave * 0.045 * uRipple * topMask);
    }

    // Keep underside softly clinging to ground plane
    p.y = max(p.y, -0.52);

    vP = position;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

export const BODY_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uTop;
  uniform vec3 uBottom;
  uniform vec3 uDeep;
  uniform vec3 uGlow;
  uniform float uGlowAmt;
  uniform float uBack;
  uniform float uDusk;
  uniform float uTime;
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
      gl_FragColor = vec4(c, 0.26 + 0.30 * e);
      return;
    }

    float ndv = clamp(dot(n, v), 0.0, 1.0);
    float fres = pow(1.0 - ndv, 2.4);
    float h = clamp((vP.y + 0.5) / 1.4, 0.0, 1.0);
    float front = smoothstep(0.1, 0.55, n.z);

    // Smooth translucent 3D dome gradient (lighter near top, deeper at base).
    vec3 col = mix(uBottom, uTop, smoothstep(0.0, 0.88, h));

    // Soft subsurface core depth hugging the lower base & right curve
    // (no centered dark oval under the eyes that could read like a mouth).
    float baseDepth = smoothstep(0.38, -0.38, vP.y) * smoothstep(-0.2, 0.55, vP.x * 0.45 + 0.35);
    col = mix(col, uDeep, baseDepth * 0.36);

    // Smooth 3D directional shading from upper-left + soft bounce rim.
    vec3 L = normalize(vec3(-0.48, 0.78, 0.55));
    float ndl = clamp(dot(n, L), 0.0, 1.0);
    float lit = smoothstep(0.18, 0.62, ndl);
    col = mix(col * 0.90, col * 1.07 + 0.02, lit);

    // Pale rim.
    col = mix(col, vec3(0.88, 0.97, 1.0), fres * 0.5);

    // --- Gel interior (calibrated against a Cycles reference of the same body) ---
    // Thickness: the dome is deepest where the view ray runs through the middle,
    // so absorption deepens the colour there and thins toward the silhouette.
    float thick = pow(ndv, 0.8) * clamp((vP.y + 0.55) / 1.0, 0.25, 1.0);
    col = mix(col, uDeep * 1.08, thick * 0.22);

    // Nucleus: a soft glowing core floating inside the gel (bobs gently, and
    // brightens with the state's glow). Seen through the front wall, so it is
    // tinted by the gel and never reads as a hard sticker.
    vec2 cpos = vec2(0.04 * sin(uTime * 0.7), -0.2 + 0.05 * sin(uTime * 1.1));
    float cd = length((vP.xy - cpos) * vec2(1.0, 1.15));
    float core = exp(-cd * cd * 22.0);
    float halo = exp(-cd * cd * 5.0);
    vec3 coreCol = mix(uGlow, vec3(0.78, 0.95, 1.0), 0.5);
    float seen = smoothstep(0.0, 0.5, n.z);
    col += coreCol * (core * (0.05 + uGlowAmt * 0.3) + halo * 0.02) * seen;

    // Suspended micro-bubbles drifting upward, parallaxed by the view angle.
    float bub = 0.0;
    for (int i = 0; i < 6; i++) {
      float fi = float(i);
      float seed = fract(sin(fi * 12.9898 + 4.1) * 43758.5453);
      float seed2 = fract(sin(fi * 78.233 + 1.7) * 43758.5453);
      float life = fract(uTime * (0.025 + seed * 0.03) + seed2);
      vec2 bp = vec2((seed - 0.5) * 1.15 + 0.05 * sin(uTime * 0.6 + fi), -0.3 + life * 0.95) + n.xy * 0.04;
      float br = 0.018 + seed2 * 0.03;
      float d = length(vP.xy - bp);
      float ring = smoothstep(br, br * 0.8, d) - smoothstep(br * 0.8, br * 0.45, d);
      float spec = smoothstep(br * 0.45, 0.0, length(vP.xy - bp - vec2(-br * 0.35, br * 0.35)));
      bub += (ring * 0.35 + spec * 0.5) * smoothstep(0.0, 0.1, life) * smoothstep(1.0, 0.8, life);
    }
    col = mix(col, vec3(0.92, 0.98, 1.0), clamp(bub, 0.0, 0.7) * seen);

    // Environment reflection: soft sky dome + window, strongest at grazing angles.
    vec3 rv = reflect(-v, n);
    vec3 sky = mix(vec3(0.62, 0.78, 0.95), vec3(0.96, 0.99, 1.0), smoothstep(-0.2, 0.9, rv.y));
    float win = smoothstep(0.55, 0.62, dot(rv, normalize(vec3(-0.5, 0.7, 0.5))));
    col = mix(col, sky, fres * 0.28 + win * 0.18);

    // Dusk: the forest light is cooler and dimmer than the meadow's.
    col *= mix(vec3(1.0), vec3(0.84, 0.95, 0.94), uDusk);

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

    // Clearer gel: you can see the nucleus and bubbles through the front wall.
    float alpha = mix(0.46, 0.88, fres);
    alpha = max(alpha, faceMask);
    alpha = max(alpha, shine);
    gl_FragColor = vec4(col, alpha);
  }
`;

// Stylised-but-organic flame: a teardrop mask whose edge is eroded by scrolling
// noise (hard core, soft licking tips), with a hot rim colour near the edge.
export const FLAME_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const FLAME_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uSeed;
  uniform vec3 uBase;
  uniform vec3 uHot;
  varying vec2 vUv;

  float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(h21(i), h21(i + vec2(1, 0)), f.x), mix(h21(i + vec2(0, 1)), h21(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec2 p = vec2(vUv.x * 2.0 - 1.0, vUv.y);
    // Teardrop: wide near the base, pinched toward the tip.
    float width = mix(0.78, 0.05, pow(vUv.y, 0.85));
    float sway = (vnoise(vec2(vUv.y * 2.5 - uTime * 1.8, uSeed)) - 0.5) * 0.45 * vUv.y;
    float d = abs(p.x - sway) / max(width, 0.001);
    float n = vnoise(vec2(p.x * 3.0 + uSeed, vUv.y * 4.0 - uTime * 2.6)) * 0.6
            + vnoise(vec2(p.x * 7.0 - uSeed, vUv.y * 9.0 - uTime * 4.2)) * 0.4;
    float edge = d + (n - 0.5) * 0.8 * (0.3 + vUv.y);
    float body = 1.0 - smoothstep(0.55, 1.0, edge);
    body *= smoothstep(0.0, 0.12, vUv.y) * (1.0 - smoothstep(0.78, 1.0, vUv.y + (n - 0.5) * 0.3));
    float rim = smoothstep(0.35, 0.95, edge) * body;
    vec3 col = mix(uBase, uHot, rim * 0.9 + vUv.y * 0.25);
    gl_FragColor = vec4(col, body * uOpacity);
  }
`;

// Skill effects: additive glow quads drawn procedurally.
//   kind 0 = Water Blade crescent with a trailing wake
//   kind 1 = Megiddo beam (white-hot core, jittering halo)
//   kind 2 = Steel Thread (thin bright filament with travelling shimmer)
export const FX_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uOpacity;
  uniform float uKind;
  uniform float uSeed;
  uniform vec3 uColor;
  uniform vec3 uCore;
  varying vec2 vUv;

  float h11(float n) { return fract(sin(n * 91.345 + uSeed) * 47453.5453); }
  float vn(float x) { float i = floor(x); float f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float a = 0.0;
    float coreW = 0.0;
    if (uKind < 0.5) {
      // Crescent: outer disc minus an offset disc, tapering into a wake to the left.
      float outer = length(p - vec2(0.25, 0.0));
      float inner = length(p - vec2(-0.05, 0.0));
      float arc = smoothstep(0.62, 0.55, outer) * smoothstep(0.46, 0.56, inner);
      float tail = smoothstep(-0.95, -0.2, p.x) * smoothstep(0.38, 0.0, abs(p.y)) * 0.55 * step(p.x, 0.0);
      float halo = smoothstep(0.85, 0.3, outer) * 0.35;
      a = clamp(arc + tail + halo * smoothstep(0.35, 0.65, inner), 0.0, 1.0);
      coreW = arc;
    } else if (uKind < 1.5) {
      // Vertical beam: Gaussian core + wide halo, edges jitter like plasma.
      float jit = (vn(vUv.y * 14.0 - uTime * 40.0) - 0.5) * 0.14;
      float x = abs(p.x + jit);
      float core = exp(-x * x * 55.0);
      float halo = exp(-x * x * 5.0) * 0.7;
      float ends = smoothstep(0.0, 0.08, vUv.y) * smoothstep(1.0, 0.7, vUv.y);
      a = clamp(core + halo, 0.0, 1.0) * ends;
      coreW = core;
    } else {
      float y = abs(p.y);
      float core = exp(-y * y * 60.0);
      float halo = exp(-y * y * 6.0) * 0.35;
      float shimmer = 0.65 + 0.35 * sin(vUv.x * 60.0 - uTime * 50.0);
      float ends = smoothstep(0.0, 0.05, vUv.x) * smoothstep(1.0, 0.95, vUv.x);
      a = clamp(core * shimmer + halo, 0.0, 1.0) * ends;
      coreW = core;
    }
    vec3 col = mix(uColor, uCore, clamp(coreW, 0.0, 1.0));
    gl_FragColor = vec4(col, a * uOpacity);
  }
`;

export const RING_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export const RING_FRAG = /* glsl */ `
  precision highp float;
  uniform float uTime;
  uniform float uAlpha;
  uniform float uLine;
  uniform vec3 uColor;
  varying vec2 vUv;

  float hash(float n) { return fract(sin(n * 91.345) * 47453.5453); }

  void main() {
    vec2 p = vUv * 2.0 - 1.0;
    float r = length(p);
    float a = atan(p.y, p.x);

    float outer = smoothstep(0.014 * uLine, 0.0, abs(r - 0.92));
    float mid   = smoothstep(0.010 * uLine, 0.0, abs(r - 0.70));
    float inner = smoothstep(0.010 * uLine, 0.0, abs(r - 0.46));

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

/* Fresnel-style glow shared by the nucleus and its halo, and the micro-bubbles. */
export const VIEW_VERT = /* glsl */ `
  varying vec3 vN; varying vec3 vV;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vN = normalize(normalMatrix * normal);
    vV = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }`;

export const GLOW_FRAG = /* glsl */ `
  precision highp float;
  uniform vec3 uColor; uniform float uPower; uniform float uOpacity; uniform float uStrength;
  varying vec3 vN; varying vec3 vV;
  void main(){
    float ndv = abs(dot(normalize(vN), normalize(vV)));
    float c = pow(ndv, uPower);
    gl_FragColor = vec4(mix(uColor, vec3(1.0), c * 0.55) * uStrength, c * uOpacity);
  }`;

export const BUBBLE_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vN; varying vec3 vV;
  void main(){
    float ndv = abs(dot(normalize(vN), normalize(vV)));
    float rim = pow(1.0 - ndv, 2.2);
    float spec = smoothstep(0.82, 1.0, dot(normalize(vN), normalize(vec3(-0.4, 0.6, 0.7))));
    gl_FragColor = vec4(mix(vec3(0.75, 0.97, 1.0), vec3(1.0), spec), 0.10 + rim * 0.6 + spec * 0.5);
  }`;

/* Flat ground quads (shadow and caustic). */
export const FLAT_VERT =
  'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }';

export const SHADOW_FRAG = /* glsl */ `
  precision highp float; uniform float uOpacity; varying vec2 vUv;
  void main(){ float r = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(0.01, 0.04, 0.03, smoothstep(1.0, 0.15, r) * uOpacity); }`;

export const CAUSTIC_FRAG = /* glsl */ `
  precision highp float; uniform float uOpacity; uniform vec3 uColor; varying vec2 vUv;
  void main(){ float r = length(vUv - 0.5) * 2.0; float a = pow(smoothstep(0.9, 0.0, r), 2.0) * uOpacity;
    gl_FragColor = vec4(mix(uColor, vec3(0.7, 1.0, 0.9), 0.4), a); }`;

/* Column of light the slime warps in on: soft streaks, brightest at the floor. */
export const WARP_FRAG = /* glsl */ `
  precision highp float;
  uniform float uOpacity; uniform float uTime; varying vec2 vUv;
  void main(){
    float h = vUv.y;                              // 0 = floor, 1 = top
    float fade = pow(1.0 - h, 1.6) * smoothstep(0.0, 0.06, h);
    float streak = 0.45 + 0.55 * pow(abs(sin(vUv.x * 62.83 + uTime * 3.0)), 4.0);
    vec3 col = mix(vec3(0.45, 0.85, 1.0), vec3(1.0), pow(1.0 - h, 3.0));
    gl_FragColor = vec4(col, fade * streak * uOpacity);
  }`;
