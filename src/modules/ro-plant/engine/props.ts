import * as THREE from 'three';
import { forge } from './forge';
import type { MaterialLibrary } from './materials';
import type { CollisionWorldApi } from './ported';

/** Things a working plant room has lying about: chemical drums on a bund, spare membranes, a step stool. */
export function buildProps(root: THREE.Object3D, lib: MaterialLibrary, world: CollisionWorldApi) {
  const g = new THREE.Group();
  g.name = 'Props';
  root.add(g);
  const { mats } = lib;
  const wood = lib.paint(0x9c7a4e, { roughness: 1.6, dust: 0.8, bump: 0.8, tile: 0.7 });
  const card = lib.paint(0xa98558, { roughness: 1.7, dust: 0.4, bump: 0.2 });
  const tape = lib.paint(0xd8d3c4, { dust: 0.2 });
  const hdpe = lib.paint(0x1c5aa0, { bump: 0.12, roughness: 0.9 });
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, ry = 0) => {
    const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.y = ry; g.add(o); return o;
  };
  const box = (w: number, h: number, d: number) => new forge.BoxGeometry(w, h, d);
  const block = (x: number, z: number, w: number, d: number, h: number, label: string) =>
    world.addBox([x - w / 2, 0, z - d / 2], [x + w / 2, h, z + d / 2], { label, category: 'structure' });

  const pallet = (x: number, z: number) => {
    for (const dz of [-0.36, 0, 0.36]) add(box(1.2, 0.09, 0.1), wood, x, 0.055, z + dz);
    for (let i = 0; i < 7; i++) add(box(0.11, 0.022, 0.84), wood, x - 0.54 + i * 0.18, 0.112, z);
  };

  // Spare 8040 elements: long cartons, three wide and two high
  const mx = 4.6, mz = 11.2;
  pallet(mx, mz);
  for (let r = 0; r < 2; r++) for (let c = 0; c < 3; c++) {
    const y = 0.245 + r * 0.24, z = mz - 0.27 + c * 0.27;
    add(box(1.12, 0.232, 0.255), card, mx + (r ? 0.03 : 0), y, z);
    add(box(1.125, 0.236, 0.04), tape, mx + (r ? 0.03 : 0), y, z);
  }
  block(mx, mz, 1.3, 0.95, 0.65, 'Spare membranes');

  // Four closed-head drums on a spill pallet
  const dx = 7.6, dz = 11.25;
  add(box(1.34, 0.17, 1.34), mats.safetyYellow, dx, 0.085, dz);
  add(box(1.24, 0.02, 1.24), mats.skidDark, dx, 0.176, dz);
  for (const [ox, oz] of [[-0.31, -0.31], [0.31, -0.31], [-0.31, 0.31], [0.31, 0.31]]) {
    const x = dx + ox, z = dz + oz;
    add(new forge.CylinderGeometry(0.285, 0.285, 0.88, 40), hdpe, x, 0.63, z);
    for (const y of [0.42, 0.84]) { const t = add(new forge.TorusGeometry(0.286, 0.012, 8, 40), hdpe, x, y, z); t.rotation.x = Math.PI / 2; }
    const rim = add(new forge.TorusGeometry(0.272, 0.014, 8, 40), hdpe, x, 1.075, z); rim.rotation.x = Math.PI / 2;
    add(new forge.CylinderGeometry(0.035, 0.035, 0.03, 16), mats.eldmRubber, x + 0.15, 1.085, z);
    add(new forge.CylinderGeometry(0.02, 0.02, 0.03, 16), mats.eldmRubber, x - 0.16, 1.085, z);
  }
  block(dx, dz, 1.36, 1.36, 1.12, 'Chemical drums');

  // Two-step stool beside the filters
  const sx = 4.75, sz = -4.35;
  for (const [y, z] of [[0.24, 0.16], [0.46, -0.1]]) add(box(0.46, 0.035, 0.22), mats.structuralSteel, sx, y, sz + z);
  for (const x of [-0.22, 0.22]) { add(box(0.03, 0.46, 0.03), mats.safetyYellow, sx + x, 0.23, sz - 0.19); add(box(0.03, 0.24, 0.03), mats.safetyYellow, sx + x, 0.12, sz + 0.25); }
  block(sx, sz, 0.5, 0.56, 0.48, 'Step stool');
}
