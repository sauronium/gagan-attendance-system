import * as THREE from 'three';
import type { UvInfo } from './forge';

/**
 * Collapses the thousands of small parts the builders create into one mesh per
 * (moving group × material). Everything that moves on its own (exploded assemblies, impellers,
 * media beds, liquid columns) stays a separate node, so animation code is unaffected.
 */

interface Bucket {
  material: THREE.Material;
  interior: boolean;
  cast: boolean;
  parts: THREE.BufferGeometry[];
}

export interface CompactResult {
  meshes: THREE.Mesh[];
  interior: THREE.Mesh[];
  before: number;
  after: number;
}

/** Texture coordinates in tiles, so grain and brushing keep one real-world size on every part. */
function writeMetricUv(g: THREE.BufferGeometry, tile: number, keep: boolean, scale: number) {
  if (keep && g.attributes.uv) return;
  const pos = g.attributes.position, nor = g.attributes.normal;
  const info = g.userData.uvInfo as UvInfo | undefined;
  const old = g.attributes.uv as THREE.BufferAttribute | undefined;
  const uv = new Float32Array(pos.count * 2);
  const pa = pos.array, na = nor.array, oa = old?.array;
  const wraps = (len: number) => (len / tile < 0.75 ? len / tile : Math.max(1, Math.round(len / tile)));
  for (let i = 0; i < pos.count; i++) {
    const j = i * 3, x = pa[j] * scale, y = pa[j + 1] * scale, z = pa[j + 2] * scale;
    const nx = Math.abs(na[j]), ny = Math.abs(na[j + 1]), nz = Math.abs(na[j + 2]);
    let u = 0, v = 0;
    if (info?.kind === 'cyl' && oa && ny < 0.95) {
      u = oa![i * 2] * wraps(2 * Math.PI * info.r * scale);
      v = y / tile;
    } else if (info?.kind === 'sphere' && oa) {
      u = oa![i * 2] * wraps(2 * Math.PI * info.r * scale);
      v = oa![i * 2 + 1] * ((Math.PI * info.r * scale) / tile);
    } else if (info?.kind === 'torus' && oa) {
      u = oa![i * 2 + 1] * wraps(2 * Math.PI * info.r * scale);
      v = oa![i * 2] * wraps(info.arc * info.R * scale);
    } else if (ny >= nx && ny >= nz) { u = x / tile; v = z / tile; }
    else if (nx >= nz) { u = z / tile; v = y / tile; }
    else { u = x / tile; v = y / tile; }
    uv[i * 2] = u; uv[i * 2 + 1] = v;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** One material's triangles of a mesh, with only the attributes the shaders use. */
function extract(geo: THREE.BufferGeometry, group: { start: number; count: number } | null): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.userData.uvInfo = geo.userData.uvInfo;
  const src = geo.index;
  if (!group) {
    // whole mesh: copy the arrays (geometries can be shared between parts)
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
      const a = geo.attributes[name] as THREE.BufferAttribute | undefined;
      const n = geo.attributes.position.count * size;
      g.setAttribute(name, new THREE.BufferAttribute(a ? new Float32Array(a.array as Float32Array) : new Float32Array(n), size));
    }
    if (src) g.setIndex(new THREE.BufferAttribute(src.array.slice() as Uint16Array, 1));
    else { const ix = new Uint32Array(geo.attributes.position.count); for (let i = 0; i < ix.length; i++) ix[i] = i; g.setIndex(new THREE.BufferAttribute(ix, 1)); }
    return g;
  }
  const start = group ? group.start : 0;
  const count = Math.min(group ? group.count : Infinity, (src ? src.count : geo.attributes.position.count) - start);
  const remap = new Map<number, number>();
  const index: number[] = [];
  const order: number[] = [];
  for (let i = start; i < start + count; i++) {
    const v = src ? src.getX(i) : i;
    let n = remap.get(v);
    if (n === undefined) { n = order.length; remap.set(v, n); order.push(v); }
    index.push(n);
  }
  for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) {
    const a = geo.attributes[name] as THREE.BufferAttribute | undefined;
    const out = new Float32Array(order.length * size);
    if (a) order.forEach((v, i) => { for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(v, k); });
    g.setAttribute(name, new THREE.BufferAttribute(out, size));
  }
  g.setIndex(index);
  return g;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let nv = 0, ni = 0;
  for (const p of parts) { nv += p.attributes.position.count; ni += p.index!.count; }
  const P = new Float32Array(nv * 3), N = new Float32Array(nv * 3), U = new Float32Array(nv * 2);
  const I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni);
  let v = 0, k = 0;
  for (const p of parts) {
    P.set(p.attributes.position.array as Float32Array, v * 3);
    N.set(p.attributes.normal.array as Float32Array, v * 3);
    U.set(p.attributes.uv.array as Float32Array, v * 2);
    const idx = p.index!.array;
    for (let i = 0; i < idx.length; i++) I[k++] = idx[i] + v;
    v += p.attributes.position.count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(U, 2));
  g.setIndex(new THREE.BufferAttribute(I, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** @param movers objects whose own transform changes at runtime */
export function compact(root: THREE.Object3D, movers: Set<THREE.Object3D>): CompactResult {
  root.updateMatrixWorld(true);
  const res: CompactResult = { meshes: [], interior: [], before: 0, after: 0 };

  const roots: THREE.Object3D[] = [root];
  root.traverse((o) => { if (o !== root && movers.has(o)) roots.push(o); });

  for (const r of roots) {
    const inv = r.matrixWorld.clone().invert();
    const buckets = new Map<string, Bucket>();
    const spent: THREE.Mesh[] = [];

    const visit = (o: THREE.Object3D) => {
      if (o !== r && movers.has(o)) return;
      const m = o as THREE.Mesh;
      if (m.isMesh && !(m as unknown as THREE.InstancedMesh).isInstancedMesh) {
        res.before++;
        const mats = Array.isArray(m.material) ? m.material : [m.material];
        const interior = !!m.userData.interior || (!!m.userData.noCollide && !m.userData.shown);
        const local = new THREE.Matrix4().multiplyMatrices(inv, m.matrixWorld);
        const scale = new THREE.Vector3().setFromMatrixScale(local).x;
        const groups = mats.length > 1 && m.geometry.groups.length ? m.geometry.groups : [null];
        for (const gr of groups) {
          const mat = mats[gr ? gr.materialIndex ?? 0 : 0];
          const part = extract(m.geometry, gr);
          writeMetricUv(part, (mat.userData.tile as number) || 1, !!mat.userData.keepUv, scale);
          part.applyMatrix4(local);
          const cast = !interior && !mat.transparent;
          const key = `${mat.uuid}|${interior ? 1 : 0}`;
          let b = buckets.get(key);
          if (!b) buckets.set(key, (b = { material: mat, interior, cast, parts: [] }));
          b.parts.push(part);
        }
        spent.push(m);
      }
      for (const c of [...o.children]) visit(c);
    };
    visit(r);

    // Drop the source meshes, keeping any that are movers or that still carry one
    for (const m of spent) {
      if (m === r) {
        m.geometry.dispose();
        m.geometry = new THREE.BufferGeometry();
        m.geometry.boundingSphere = new THREE.Sphere();
        m.layers.disableAll();
        continue;
      }
      let carries = false;
      m.traverse((c) => { if (c !== m && (movers.has(c) || (c as THREE.Line).isLine)) carries = true; });
      m.geometry.dispose();
      if (carries) {
        const stand = new THREE.Group();
        stand.position.copy(m.position); stand.quaternion.copy(m.quaternion); stand.scale.copy(m.scale);
        m.parent!.add(stand);
        for (const c of [...m.children]) stand.add(c);
      }
      m.removeFromParent();
    }

    for (const b of buckets.values()) {
      const mesh = new THREE.Mesh(merge(b.parts), b.material);
      b.parts.length = 0;
      mesh.castShadow = b.cast;
      mesh.receiveShadow = true;
      mesh.matrixAutoUpdate = false;
      mesh.userData.interior = b.interior;
      r.add(mesh);
      res.meshes.push(mesh);
      if (b.interior) res.interior.push(mesh);
      res.after++;
    }
  }
  return res;
}
