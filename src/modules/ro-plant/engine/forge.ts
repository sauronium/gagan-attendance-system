import * as THREE from 'three';

/**
 * Drop-in replacements for three's primitives. The plant builders call `new THREE.BoxGeometry(...)`
 * and so on; handing them this object instead gives every part a machined edge, enough segments
 * to look round, and the information `compact.ts` needs to lay textures out in metres.
 * Overall dimensions never change, so nozzles, supports and colliders stay where they were.
 */

export type UvInfo =
  | { kind: 'cyl'; r: number; h: number }
  | { kind: 'sphere'; r: number }
  | { kind: 'torus'; R: number; r: number; arc: number };

const tag = <T extends THREE.BufferGeometry>(g: T, info: UvInfo): T => {
  g.userData.uvInfo = info;
  return g;
};

/** Box with a small rounded arris. Falls back to a plain box when the part is too thin to show one. */
function bevelBox(w = 1, h = 1, d = 1): THREE.BufferGeometry {
  const min = Math.min(w, h, d);
  const r = Math.min(0.014, min * 0.16);
  if (min < 0.018) return new THREE.BoxGeometry(w, h, d);
  const g = new THREE.BoxGeometry(w, h, d, 3, 3, 3);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const half = [w / 2, h / 2, d / 2];
  const v = [0, 0, 0];
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v[0] = pos.getX(i); v[1] = pos.getY(i); v[2] = pos.getZ(i);
    const c = [0, 0, 0];
    for (let a = 0; a < 3; a++) {
      const H = half[a];
      const t = v[a] / H; // -1, -1/3, 1/3, 1
      const edge = Math.abs(t) > 0.9;
      c[a] = Math.sign(t) * (H - r); // both outer and inner rows sit on the inset core
      v[a] = edge ? Math.sign(t) : 0;
    }
    n.set(v[0], v[1], v[2]).normalize();
    pos.setXYZ(i, c[0] + n.x * r, c[1] + n.y * r, c[2] + n.z * r);
    nor.setXYZ(i, n.x, n.y, n.z);
  }
  return g;
}

const roundSegs = (r: number, asked: number) => Math.max(asked, Math.min(96, Math.ceil(14 + r * 44)));

/** Closed cylinder / cone with a rounded rim; hex bolts and other low-count prisms get flat faces. */
function cylinder(
  rt = 1, rb = 1, h = 1, rs = 32, hs = 1, open = false, ts = 0, tl = Math.PI * 2,
): THREE.BufferGeometry {
  const r = Math.max(rt, rb);
  if (rs <= 8 && !open) {
    const flat = new THREE.CylinderGeometry(rt, rb, h, rs, 1, open, ts, tl);
    const g = flat.toNonIndexed();
    g.computeVertexNormals();
    return tag(g, { kind: 'cyl', r, h });
  }
  const segs = roundSegs(r, rs);
  const c = Math.min(0.007, h * 0.16, Math.min(rt, rb) * 0.16);
  if (open || tl < 6.28 || c < 0.0008 || hs > 1) {
    return tag(new THREE.CylinderGeometry(rt, rb, h, segs, hs, open, ts, tl), { kind: 'cyl', r, h });
  }

  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [];
  const slope = (rb - rt) / h;
  const inv = 1 / Math.hypot(1, slope);
  // Side: rim-top, side-top, side-bottom, rim-bottom; the rim rows blend into the cap normals
  const rows = [
    { r: rt - c, y: h / 2, nr: 0.38, ny: 0.92 },
    { r: rt - slope * -c * 0, y: h / 2 - c, nr: inv, ny: slope * inv },
    { r: rb, y: -h / 2 + c, nr: inv, ny: slope * inv },
    { r: rb - c, y: -h / 2, nr: 0.38, ny: -0.92 },
  ];
  for (const row of rows) {
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const s = Math.sin(a), k = Math.cos(a);
      P.push(row.r * s, row.y, row.r * k);
      N.push(row.nr * s, row.ny, row.nr * k);
      U.push(i / segs, row.y / h + 0.5);
    }
  }
  const W = segs + 1;
  for (let j = 0; j < 3; j++) {
    for (let i = 0; i < segs; i++) {
      const a = j * W + i, b = a + W;
      I.push(a, b, a + 1, b, b + 1, a + 1);
    }
  }
  const sideCount = I.length;
  const cap = (y: number, rad: number, up: number) => {
    const base = P.length / 3;
    P.push(0, y, 0); N.push(0, up, 0); U.push(0.5, 0.5);
    for (let i = 0; i <= segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      const s = Math.sin(a), k = Math.cos(a);
      P.push(rad * s, y, rad * k); N.push(0, up, 0); U.push(k * 0.5 + 0.5, s * 0.5 * up + 0.5);
    }
    for (let i = 1; i <= segs; i++) {
      if (up > 0) I.push(base + i, base + i + 1, base);
      else I.push(base + i + 1, base + i, base);
    }
  };
  cap(h / 2, rt - c, 1);
  const topCount = I.length - sideCount;
  cap(-h / 2, rb - c, -1);
  const g = new THREE.BufferGeometry();
  g.setIndex(I);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  g.addGroup(0, sideCount, 0);
  g.addGroup(sideCount, topCount, 1);
  g.addGroup(sideCount + topCount, I.length - sideCount - topCount, 2);
  return tag(g, { kind: 'cyl', r, h });
}

function sphere(r = 1, ws = 32, hs = 16, ...rest: number[]): THREE.BufferGeometry {
  const w = roundSegs(r, ws);
  const h = Math.max(hs, Math.min(32, Math.ceil(8 + r * 14)));
  return tag(new THREE.SphereGeometry(r, w, h, ...rest), { kind: 'sphere', r });
}

function torus(R = 1, r = 0.4, rs = 12, ts = 48, arc = Math.PI * 2): THREE.BufferGeometry {
  const t = Math.max(ts, Math.ceil(roundSegs(R, 24) * (arc / (Math.PI * 2))));
  const n = Math.max(rs, r > 0.03 ? 18 : 8);
  return tag(new THREE.TorusGeometry(R, r, n, t, arc), { kind: 'torus', R, r, arc });
}

type Ctor<F extends (...a: never[]) => THREE.BufferGeometry> = new (...a: Parameters<F>) => THREE.BufferGeometry;
// `new` on a plain function that returns an object yields that object
const ctor = <F extends (...a: never[]) => THREE.BufferGeometry>(f: F) =>
  function forged(...a: Parameters<F>) { return f(...a); } as unknown as Ctor<F>;

export const forge = {
  ...THREE,
  BoxGeometry: ctor(bevelBox),
  CylinderGeometry: ctor(cylinder),
  SphereGeometry: ctor(sphere),
  TorusGeometry: ctor(torus),
};
