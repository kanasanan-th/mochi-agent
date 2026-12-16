import * as THREE from 'three';
import { RIBBON_FRAG, RIBBON_VERT } from '../shaders';
import { rand } from '../math';
import type { VfxContext } from '../types';

/** A ribbon mesh plus a setter that rebuilds its strip from a polyline. */
export interface Bolt {
  mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  set: (pts: THREE.Vector3[], width: number) => void;
}

// Jagged ribbon helper: builds the strip geometry for a polyline.
export function createBolt(ctx: VfxContext, color: number, core: number): Bolt {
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
  ctx.scene.add(mesh);
  const set = (pts: THREE.Vector3[], width: number): void => {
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
    const idx = geo.index as THREE.BufferAttribute;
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
  return { mesh, set };
}

export function jag(from: THREE.Vector3, to: THREE.Vector3, segs: number, amp: number): THREE.Vector3[] {
  const pts: THREE.Vector3[] = [];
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
