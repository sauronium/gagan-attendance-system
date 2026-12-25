import * as THREE from 'three';
import { forge } from './forge';
import { PIPES } from '../data/index';
import type { Pipe, SimParams } from '../data/types';
import type { MaterialLibrary } from './materials';
import type { SurfaceLibrary } from './surfaces';
import type { CollisionWorldApi } from './ported';

const V = THREE.Vector3;
const UP = new V(0, 1, 0);

/**
 * Pipe supports, placed under the real runs (spans <= 4 m for DN80-DN150 on elevated runs).
 * The saddle top sits exactly on the pipe's underside; a U-bolt strap wraps the pipe.
 */
const SUPPORTS = [
  { pipe: 'pipe-02', x: -7.60, z: -4.35, along: 'x' },
  { pipe: 'pipe-02', x: -5.20, z: -4.35, along: 'x' },
  { pipe: 'pipe-05', x: 6.10, z: -3.95, along: 'x' },
  { pipe: 'pipe-07', x: 12.45, z: -3.60, along: 'z' },
  { pipe: 'pipe-07', x: 12.45, z: -2.30, along: 'z' },
  { pipe: 'pipe-08', x: 13.82, z: 3.35, along: 'z' },
  { pipe: 'pipe-09', x: 0.10, z: 5.50, along: 'x' },
  { pipe: 'pipe-10', x: -7.70, z: 5.80, along: 'x' },
  { pipe: 'pipe-11', x: -0.80, z: 8.55, along: 'x' },
  { pipe: 'pipe-11', x: -4.70, z: 8.55, along: 'x' },
  { pipe: 'pipe-11', x: -8.50, z: 8.55, along: 'x' },
  { pipe: 'pipe-11', x: -12.40, z: 8.55, along: 'x' },
  { pipe: 'pipe-01', x: -10.40, z: -7.05, along: 'x' },
  { pipe: 'pipe-12', x: 5.00, z: 6.95, along: 'x' },
  { pipe: 'pipe-12', x: 7.60, z: 6.95, along: 'x' }
];

const FLOW_FRAG = /* glsl */ `
float fR = uSize.x, fL = uSize.y;
float ring = 0.;
if (fR > .04 && fL > 1.1) {
  float d = mod(vRun - .55, 2.2);
  float px = fwidth(vRun) + 1e-5;
  ring = smoothstep(0., px, d) * (1. - smoothstep(.40, .40 + px, d)) * step(vRun, fL - .2) * step(.5, vRun);
  float s = clamp(fR / .08, .6, 1.1), a = abs(fract(vAng * 2.) - .5) * 3.14159 * fR, l = (d - .20) / s;
  a /= s;
  float shaft = step(a, .011) * step(-.13, l) * step(l, .05), head = step(.03, l) * step(l, .13) * step(a, (.13 - l) * .55);
  diffuseColor.rgb = mix(diffuseColor.rgb, mix(uTint, vec3(.93), max(shaft, head)), ring);
} else if (fR <= .04) { diffuseColor.rgb = mix(diffuseColor.rgb, uTint, .55); ring = 1.; }
`;
const FLOW_EMIT = /* glsl */ `
{
  float wet = 1. - smoothstep(uFront - .25, uFront, vRun);
  float p = fract((vRun - uPhase) / 1.15);
  float pulse = smoothstep(.0, .55, p) * (1. - smoothstep(.55, .72, p));
  float lead = exp(-pow((vRun - uFront) * 3.2, 2.)) * step(uFront, uSize.y);
  totalEmissiveRadiance += uTint * (pulse * .62 * wet + .035 * wet + lead * 1.6) * uFlow;
  totalEmissiveRadiance += mix(uTint, vec3(1.), .25) * uHot * .42;
}
`;

interface Entry {
  def: Pipe;
  mesh: THREE.Mesh;
  core: THREE.Mesh;
  length: number;
  u: { uPhase: { value: number }; uFlow: { value: number }; uFront: { value: number }; uHot: { value: number }; uTint: { value: THREE.Color }; uSize: { value: THREE.Vector2 } };
}

/** One continuous tube along the run: straights and long-radius elbows share the same vertices. */
function sweep(path: THREE.Vector3[], r: number, segs: number) {
  const P: number[] = [], N: number[] = [], T: number[] = [], A: number[] = [], L: number[] = [], I: number[] = [];
  let run = 0;
  const tan = (i: number) => {
    const a = path[Math.max(0, i - 1)], b = path[Math.min(path.length - 1, i + 1)];
    return new V().subVectors(b, a).normalize();
  };
  let t0 = tan(0);
  const nrm = Math.abs(t0.y) > 0.9 ? new V(1, 0, 0) : new V(0, 1, 0);
  nrm.addScaledVector(t0, -nrm.dot(t0)).normalize();
  for (let i = 0; i < path.length; i++) {
    const t = tan(i);
    if (i) run += path[i].distanceTo(path[i - 1]);
    nrm.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(t0, t));
    nrm.addScaledVector(t, -nrm.dot(t)).normalize();
    const bin = new V().crossVectors(t, nrm);
    for (let k = 0; k <= segs; k++) {
      const a = (k / segs) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      const n = new V().addScaledVector(nrm, c).addScaledVector(bin, s);
      P.push(path[i].x + n.x * r, path[i].y + n.y * r, path[i].z + n.z * r);
      N.push(n.x, n.y, n.z);
      T.push((k / segs) * Math.max(0.3, (2 * Math.PI * r) / 0.8), run / 0.8);
      A.push(k / segs); L.push(run);
    }
    if (i) {
      const w = segs + 1, b = i * w, p = b - w;
      for (let k = 0; k < segs; k++) I.push(p + k, p + k + 1, b + k, b + k, p + k + 1, b + k + 1);
    }
    t0 = t;
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(I);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2));
  g.setAttribute('aAng', new THREE.Float32BufferAttribute(A, 1));
  g.setAttribute('aRun', new THREE.Float32BufferAttribute(L, 1));
  g.computeBoundingSphere();
  return { geometry: g, length: run };
}

export function buildPiping(scene: THREE.Object3D, lib: MaterialLibrary, surfaces: SurfaceLibrary, world: CollisionWorldApi) {
  const { mats } = lib;
  const group = new THREE.Group();
  group.name = 'Piping';
  const fixed = new THREE.Group();
  group.add(fixed);
  scene.add(group);
  const entries = new Map<string, Entry>();
  const disposables: { dispose(): void }[] = [];

  const solid = (geo: THREE.BufferGeometry, mat: THREE.Material, pos: THREE.Vector3, q?: THREE.Quaternion) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.copy(pos);
    if (q) m.quaternion.copy(q);
    fixed.add(m);
    return m;
  };
  const cyl = (rt: number, rb: number, h: number, n: number) => new forge.CylinderGeometry(rt, rb, h, n);
  const box = (w: number, h: number, d: number) => new forge.BoxGeometry(w, h, d);
  const along = (dir: THREE.Vector3) => new THREE.Quaternion().setFromUnitVectors(UP, dir);

  const upvc = lib.paint(0x6d777b, { bump: 0.12, roughness: 0.9, tile: 0.8 });
  const pvdf = lib.paint(0xe8e6dc, { bump: 0.1, tile: 0.5 });

  const isSteel = (d: Pipe) => /SS|duplex|316/i.test(d.material);
  const bodyOf = (d: Pipe) => (isSteel(d) ? mats.ss316Polished : d.radius < 0.04 ? pvdf : upvc) as THREE.MeshStandardMaterial;

  function flowMaterial(def: Pipe, u: Entry['u']) {
    const base = bodyOf(def).clone();
    base.map = bodyOf(def).map;
    lib.weather(base, 0.45);
    const weather = base.onBeforeCompile;
    base.onBeforeCompile = (s, r) => {
      weather.call(base, s, r);
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float aAng; attribute float aRun; varying float vAng; varying float vRun;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvAng = aAng; vRun = aRun;');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vAng; varying float vRun; uniform float uPhase, uFlow, uFront, uHot; uniform vec3 uTint; uniform vec2 uSize;')
        .replace('#include <roughnessmap_fragment>', `${FLOW_FRAG}\n#include <roughnessmap_fragment>`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - ring; roughnessFactor = mix(roughnessFactor, .42, ring);')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FLOW_EMIT}`);
    };
    base.customProgramCacheKey = () => 'rop-flow';
    lib.shell(base);
    disposables.push(base);
    return base;
  }

  for (const s of SUPPORTS) {
    const def = PIPES.find((p) => p.id === s.pipe);
    if (!def) continue;
    let y: number | null = null;
    for (let i = 0; i < def.points.length - 1; i++) {
      const a = def.points[i], b = def.points[i + 1];
      if (Math.abs(a[1] - b[1]) > 0.001) continue;
      const on = (k: 0 | 2, o: 0 | 2, sk: number, so: number) =>
        Math.abs(a[o] - so) < 0.01 && Math.abs(b[o] - so) < 0.01 && sk >= Math.min(a[k], b[k]) && sk <= Math.max(a[k], b[k]);
      if (on(0, 2, s.x, s.z) || on(2, 0, s.z, s.x)) { y = a[1]; break; }
    }
    if (y === null) continue;
    const r = def.radius, top = y - r, high = y > 1, w = high ? 0.12 : 0.08, h = top - 0.06;
    const at = (px: number, py: number, pz: number) => new V(s.x + px, py, s.z + pz);
    solid(box(w + 0.18, 0.02, w + 0.18), mats.structuralSteel, at(0, 0.01, 0));
    for (const [bx, bz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]])
      solid(cyl(0.011, 0.011, 0.05, 6), mats.ss316Polished, at(bx * (w / 2 + 0.055), 0.03, bz * (w / 2 + 0.055)));
    // H-section post: two flanges and a web
    solid(box(w, h, 0.012), mats.structuralSteel, at(0, h / 2, -w / 2));
    solid(box(w, h, 0.012), mats.structuralSteel, at(0, h / 2, w / 2));
    solid(box(0.01, h, w), mats.structuralSteel, at(0, h / 2, 0));
    const arm = high ? 0.5 : 0.3;
    solid(box(s.along === 'x' ? 0.1 : arm, 0.06, s.along === 'x' ? arm : 0.1), mats.structuralSteel, at(0, top - 0.03, 0));
    const strap = solid(new forge.TorusGeometry(r + 0.01, 0.007, 6, 18, Math.PI), mats.ss316Polished, at(0, y, 0));
    strap.rotation.y = s.along === 'x' ? Math.PI / 2 : 0;
    world.addBox([s.x - w / 2 - 0.02, 0, s.z - w / 2 - 0.02], [s.x + w / 2 + 0.02, top, s.z + w / 2 + 0.02], { label: 'Pipe support', category: 'structure' });
  }

  /** Two bolted flanges with a gasket line between them. */
  const flangePair = (c: THREE.Vector3, dir: THREE.Vector3, r: number, mat: THREE.Material) => {
    const q = along(dir), R = r * 1.75;
    for (const o of [-0.017, 0.017]) solid(cyl(R, R, 0.028, 24), mat, c.clone().addScaledVector(dir, o), q);
    solid(cyl(R * 0.86, R * 0.86, 0.008, 24), mats.eldmRubber, c, q);
    for (let b = 0; b < 8; b++) {
      const a = ((b + 0.5) / 8) * Math.PI * 2;
      solid(cyl(0.0085, 0.0085, 0.088, 6), mats.ss316Polished, new V(Math.cos(a) * R * 0.83, 0, Math.sin(a) * R * 0.83).applyQuaternion(q).add(c), q);
    }
  };

  /** Gate valve: flanged cast body, bonnet, rising stem and spoked handwheel. */
  const gateValve = (def: Pipe, a: THREE.Vector3, b: THREE.Vector3) => {
    const R = def.radius, dir = new V().subVectors(b, a).normalize(), c = a.clone().lerp(b, 0.5), q = along(dir);
    solid(cyl(R * 1.3, R * 1.3, 0.16, 20), mats.castIronDark, c, q);
    solid(new forge.SphereGeometry(R * 1.42, 20, 14), mats.castIronDark, c);
    for (const s of [-1, 1]) flangePair(c.clone().addScaledVector(dir, 0.115 * s), dir, R, mats.castIronDark);
    const up = Math.abs(dir.y) < 0.5 ? new V(0, 1, 0) : new V(0, 0, c.z > 0 ? -1 : 1), uq = along(up);
    const on = (d: number) => c.clone().addScaledVector(up, d);
    solid(cyl(R * 0.8, R * 1.1, 0.1, 18), mats.castIronDark, on(R * 1.45 + 0.03), uq);
    solid(cyl(R * 1.05, R * 1.05, 0.018, 18), mats.castIronDark, on(R * 1.45 + 0.085), uq);
    solid(cyl(0.011, 0.011, 0.2, 12), mats.ss316Polished, on(R * 1.45 + 0.17), uq);
    const wr = Math.max(0.09, R * 1.7), wq = new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), up), wc = on(R * 1.45 + 0.23);
    solid(new forge.TorusGeometry(wr, 0.011, 10, 32), mats.valveRed, wc, wq);
    solid(cyl(0.024, 0.024, 0.03, 14), mats.valveRed, wc, uq);
    for (const rot of [0, Math.PI / 3, (Math.PI * 2) / 3])
      solid(box(wr * 2, 0.014, 0.01), mats.valveRed, wc, wq.clone().multiply(new THREE.Quaternion().setFromAxisAngle(new V(0, 0, 1), rot)));
  };

  for (const def of PIPES) {
    const pts = def.points.map((p) => new V(...p));
    const dirs: THREE.Vector3[] = [], lens: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) { dirs.push(new V().subVectors(pts[i + 1], pts[i]).normalize()); lens.push(pts[i].distanceTo(pts[i + 1])); }
    const bend = pts.map((_, i) =>
      i === 0 || i === pts.length - 1 || Math.abs(dirs[i - 1].dot(dirs[i])) > 0.999 ? 0 : Math.min(3 * def.radius, 0.45 * lens[i - 1], 0.45 * lens[i]));

    const path = [pts[0].clone()];
    const joints: [THREE.Vector3, THREE.Vector3][] = [];
    for (let i = 1; i < pts.length - 1; i++) {
      const R = bend[i];
      if (!R) { path.push(pts[i].clone()); continue; }
      const a = dirs[i - 1], b = dirs[i], C = pts[i].clone().addScaledVector(a, -R).addScaledVector(b, R);
      for (let k = 0; k <= 12; k++) {
        const t = (k / 12) * (Math.PI / 2);
        path.push(C.clone().addScaledVector(b, -R * Math.cos(t)).addScaledVector(a, R * Math.sin(t)));
      }
      joints.push([pts[i].clone().addScaledVector(a, -R), a], [pts[i].clone().addScaledVector(b, R), b]);
    }
    path.push(pts[pts.length - 1].clone());

    const { geometry, length } = sweep(path, def.radius, def.radius < 0.04 ? 12 : 28);
    const u: Entry['u'] = {
      uPhase: { value: Math.random() }, uFlow: { value: 0 }, uFront: { value: 1e3 }, uHot: { value: 0 },
      uTint: { value: new THREE.Color(def.color) }, uSize: { value: new THREE.Vector2(def.radius, length) },
    };
    const mesh = new THREE.Mesh(geometry, flowMaterial(def, u));
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.userData.pipeId = def.id;
    group.add(mesh);

    // Water inside, shown when X-ray makes the wall translucent
    const coreMat = new THREE.MeshStandardMaterial({ color: def.color, roughness: 0.15, transparent: true, opacity: 0.8 });
    coreMat.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, u);
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute float aRun; varying float vRun;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRun = aRun;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vRun; uniform float uPhase, uFlow, uFront, uHot; uniform vec3 uTint; uniform vec2 uSize;')
        .replace('#include <color_fragment>', '#include <color_fragment>\nif (vRun > uFront) discard;')
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>\n${FLOW_EMIT}`);
    };
    coreMat.customProgramCacheKey = () => 'rop-core';
    const core = new THREE.Mesh(sweep(path, def.radius * 0.72, 14).geometry, coreMat);
    core.visible = false;
    group.add(core);
    disposables.push(coreMat, core.geometry, geometry);

    // Weld beads on steel, solvent sockets on uPVC
    if (def.radius >= 0.04) for (const [p, d] of joints) {
      if (isSteel(def)) solid(new forge.TorusGeometry(def.radius + 0.0005, 0.0035, 6, 28), mats.ss316Polished, p, new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), d));
      else solid(cyl(def.radius * 1.14, def.radius * 1.14, def.radius * 1.1, 28), upvc, p, along(d));
    }
    const flangeMat = isSteel(def) ? mats.ss316Polished : upvc;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i].clone().addScaledVector(dirs[i], bend[i]), b = pts[i + 1].clone().addScaledVector(dirs[i], -bend[i + 1]);
      const valveHere = i === 0 && def.radius >= 0.05 && def.valve !== false;
      if (a.distanceTo(b) > 1.2 && def.radius >= 0.04 && !valveHere) flangePair(a.clone().lerp(b, 0.5), dirs[i], def.radius, flangeMat);
      const bb = new THREE.Box3().setFromPoints([a, b]).expandByScalar(def.radius);
      world.colliders.push({ box: bb, id: `${def.id}-${i}`, label: `${def.tag} (${def.name})`, category: 'pipe', walkableTop: false });
    }
    if (def.radius >= 0.05 && def.valve !== false) gateValve(def, pts[0], pts[1]);
    if (def.flangeStart) flangePair(pts[0].clone().addScaledVector(dirs[0], 0.036), dirs[0], def.radius, flangeMat);
    if (def.flangeEnd) { const d = dirs[dirs.length - 1]; flangePair(pts[pts.length - 1].clone().addScaledVector(d, -0.036), d, def.radius, flangeMat); }
    if (def.endFitting) solid(new forge.SphereGeometry(def.radius * 1.7, 16, 12), mats.ss316Polished, pts[pts.length - 1]);

    entries.set(def.id, { def, mesh, core, length, u });
  }

  let hot: string | null = null;
  return {
    group, fixed, entries,
    meshes: [...entries.values()].map((e) => e.mesh),
    setHighlighted(id: string | null) { hot = id; },
    update(dt: number, p: SimParams) {
      const rate = p.playing ? p.simSpeed : 0;
      for (const e of entries.values()) {
        const [w0, w1] = e.def.stageWindow;
        const reach = p.plantMode !== 'guided' ? 2 : p.flowProgress < w0 ? 0 : (p.flowProgress - w0) / Math.max(0.01, w1 - w0);
        const flowing = e.def.modes.includes(p.plantMode) && reach > 0.01;
        const k = Math.min(1, dt * 6);
        e.u.uFlow.value += ((flowing && p.showParticles ? 1 : 0) - e.u.uFlow.value) * k;
        e.u.uHot.value += ((e.def.id === hot ? 1 : 0) - e.u.uHot.value) * Math.min(1, dt * 12);
        e.u.uFront.value = reach >= 1 ? 1e3 : reach * e.length;
        // 1.15 m is the pulse spacing, so wrapping there never shows a jump
        e.u.uPhase.value = (e.u.uPhase.value + dt * rate * (e.def.id === 'pipe-08' ? 1.7 : e.def.radius < 0.05 ? 0.8 : 1.25)) % 1.15;
        e.core.visible = p.xrayMode && flowing;
      }
    },
    dispose() { for (const d of disposables) d.dispose(); },
  };
}

export type Piping = ReturnType<typeof buildPiping>;
