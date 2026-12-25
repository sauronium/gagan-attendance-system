import * as THREE from 'three';
import { forge } from './forge';
import { MACHINES } from '../data/index';
import type { MaterialLibrary } from './materials';
import type { SurfaceLibrary } from './surfaces';

/** Platform footprint in metres; the P&ID floor plan and the colliders use the same frame. */
export const HALL = { x: 22, z: 14, wall: 7.4 };

interface Collider { box: THREE.Box3; id: string; category: string }

/** Painted lanes, tags and saw-cut joints. Red-green-blue is paint colour, alpha is coverage. */
function markings(px: number) {
  const W = px, H = Math.round((px * 28) / 44), m = W / 44;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  const X = (x: number) => (x + HALL.x) * m, Z = (z: number) => (z + HALL.z) * m;
  const rect = (x1: number, z1: number, x2: number, z2: number, fill: string) => { c.fillStyle = fill; c.fillRect(X(x1), Z(z1), (x2 - x1) * m, (z2 - z1) * m); };
  const line = (x1: number, z1: number, x2: number, z2: number, w: number, col: string) => {
    c.strokeStyle = col; c.lineWidth = w * m; c.beginPath(); c.moveTo(X(x1), Z(z1)); c.lineTo(X(x2), Z(z2)); c.stroke();
  };
  // Saw cuts every 4 m
  for (let x = -20; x <= 20; x += 4) line(x, -14, x, 14, 0.018, 'rgba(34,38,38,.75)');
  for (let z = -12; z <= 12; z += 4) line(-22, z, 22, z, 0.018, 'rgba(34,38,38,.75)');
  // Walkways, then their edge lines
  const green = 'rgba(66,104,86,.82)', yel = 'rgba(222,172,34,.95)';
  rect(-20.2, -1.9, 18.2, 1.9, green);
  rect(-20.2, -11.8, -18.5, -1.9, green); rect(-20.2, 1.9, -18.5, 11, green);
  rect(16.4, -11.8, 18.2, -1.9, green); rect(16.4, 1.9, 18.2, 11, green);
  rect(-18.5, -11.8, 16.4, -10.7, green);
  const edge = (pts: [number, number][], close = true) => {
    c.strokeStyle = yel; c.lineWidth = 0.1 * m; c.beginPath();
    pts.forEach(([x, z], i) => (i ? c.lineTo(X(x), Z(z)) : c.moveTo(X(x), Z(z))));
    if (close) c.closePath(); c.stroke();
  };
  edge([[-20.2, -11.8], [18.2, -11.8], [18.2, 11], [16.4, 11], [16.4, 1.9], [-18.5, 1.9], [-18.5, 11], [-20.2, 11]]);
  edge([[-18.5, -10.7], [16.4, -10.7], [16.4, -1.9], [-18.5, -1.9]]);
  // Unit tags stencilled at the aisle edge
  c.fillStyle = 'rgba(236,236,228,.92)'; c.textAlign = 'center'; c.textBaseline = 'middle';
  for (const mc of MACHINES) {
    const north = mc.pos[2] < 0, east = mc.id === 'hp-pump';
    c.font = `700 ${0.36 * m}px Arial, sans-serif`;
    // Each row reads from the walkway, so the south row is turned round
    c.save();
    c.translate(X(mc.pos[0]), Z(east ? -0.65 : north ? -2.4 : 2.45));
    if (!north && !east) c.rotate(Math.PI);
    c.fillText(mc.tag, 0, 0);
    c.restore();
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Soft darkening where equipment meets the slab, taken from the collider footprints. */
function contactShadow(colliders: Collider[]) {
  const W = 1024, H = 652, m = W / 44;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d')!;
  c.fillStyle = '#fff'; c.fillRect(0, 0, W, H);
  // canvas shadows of off-screen shapes blur everywhere, unlike ctx.filter
  const FAR = 4000;
  for (const [blur, alpha, grow] of [[26, 0.42, 0.1], [9, 0.5, 0]] as const) {
    c.shadowColor = `rgba(18,22,24,${alpha})`; c.shadowBlur = blur; c.shadowOffsetX = FAR; c.fillStyle = '#000';
    for (const k of colliders) {
      if (k.category === 'pipe' || k.box.min.y > 0.35) continue;
      const x = (k.box.min.x + HALL.x - grow) * m, z = (k.box.min.z + HALL.z - grow) * m;
      const w = (k.box.max.x - k.box.min.x + 2 * grow) * m, h = (k.box.max.z - k.box.min.z + 2 * grow) * m;
      c.beginPath();
      if (/tank/.test(k.id)) c.ellipse(x + w / 2 - FAR, z + h / 2, w / 2.1, h / 2.1, 0, 0, 7);
      else c.rect(x - FAR, z, w, h);
      c.fill();
    }
  }
  return new THREE.CanvasTexture(cv);
}

/** Trapezoidal cladding sheet in the XY plane facing +Z. */
function cladding(w: number, h: number) {
  const P: number[] = [], N: number[] = [], U: number[] = [], I: number[] = [];
  const pitch = 0.25, prof = [[0, 0], [0.09, 0], [0.12, 0.035], [0.22, 0.035], [0.25, 0]];
  const n = Math.round(w / pitch);
  for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
    const [a, za] = prof[k], [b, zb] = prof[k + 1];
    const x0 = -w / 2 + i * pitch + a, x1 = -w / 2 + i * pitch + b, L = Math.hypot(b - a, zb - za), v = P.length / 3;
    P.push(x0, 0, za, x1, 0, zb, x1, h, zb, x0, h, za);
    for (let q = 0; q < 4; q++) N.push(-(zb - za) / L, 0, (b - a) / L);
    U.push(x0, 0, x1, 0, x1, h, x0, h);
    I.push(v, v + 1, v + 2, v, v + 2, v + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setIndex(I);
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  return g;
}

/** What the metal reflects: a bright shed with roof lights in rows and a glazed south side. */
export function bakeEnvironment(renderer: THREE.WebGLRenderer) {
  const s = new THREE.Scene();
  const lit = (hex: number, k: number) => new THREE.MeshBasicMaterial({ color: new THREE.Color(hex).multiplyScalar(k), side: THREE.DoubleSide });
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); b.position.set(x, y, z); s.add(b);
  };
  const wall = lit(0xc4ccca, 1.35);
  add(44, 0.1, 30, 0, -1.6, 0, lit(0xb9bcb8, 1.15));
  add(44, 0.1, 30, 0, 12, 0, lit(0x9aa3a1, 0.7));
  add(44, 14, 0.1, 0, 5, -15, wall); add(0.1, 14, 30, -22, 5, 0, wall); add(0.1, 14, 30, 22, 5, 0, wall);
  add(44, 5, 0.1, 0, 1, 15, wall);
  add(40, 5.5, 0.1, 0, 7, 14.9, lit(0xdcebff, 2.6));
  for (let i = 0; i < 9; i++) add(0.14, 5.5, 0.2, -20 + i * 5, 7, 14.7, lit(0x2c3130, 0.5));
  for (const z of [-9, -3, 3, 9]) for (let x = -18; x <= 18; x += 6) add(3.6, 0.1, 0.5, x, 11.6, z, lit(0xfff4e2, 8));
  add(9, 0.1, 5, 9, 11.8, 6, lit(0xfff1dc, 4));
  for (const x of [-14, -4, 7, 15]) add(2.4, 4, 2.4, x, 0.6, -10, lit(0x3c4649, 0.6));
  const p = new THREE.PMREMGenerator(renderer);
  const rt = p.fromScene(s, 0.02, 0.1, 100);
  p.dispose();
  s.traverse((o) => { const m = o as THREE.Mesh; if (m.isMesh) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } });
  return rt;
}

export function buildStage(scene: THREE.Scene, lib: MaterialLibrary, surfaces: SurfaceLibrary, colliders: Collider[], markPx: number) {
  const g = new THREE.Group();
  g.name = 'Hall';
  scene.add(g);
  const { mats } = lib;
  const own: { dispose(): void }[] = [];

  // ---- slab
  const con = surfaces.surfaces.concrete;
  const marks = markings(markPx), contact = contactShadow(colliders);
  const floorMat = new THREE.MeshStandardMaterial({ map: con.map, normalMap: con.normalMap, roughnessMap: con.ormMap, roughness: 1, metalness: 0, normalScale: new THREE.Vector2(0.35, 0.35) });
  floorMat.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uMarks: { value: marks }, uContact: { value: contact }, uGrime: { value: surfaces.grime } });
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vHall;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvec3 hw = (modelMatrix * vec4(position,1.)).xyz; vHall = vec2((hw.x+22.)/44., 1.-(hw.z+14.)/28.);');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vHall; uniform sampler2D uMarks, uContact, uGrime; float fPaint = 0.; float fContact = 1.;')
      .replace('#include <map_fragment>', /* glsl */ `#include <map_fragment>
        {
          vec4 far = texture2D(map, vMapUv * .237 + .31);
          diffuseColor.rgb = mix(diffuseColor.rgb, far.rgb, .42);
          vec4 mk = texture2D(uMarks, vHall);
          vec3 gr = texture2D(uGrime, vHall * vec2(11.,7.)).rgb, gr2 = texture2D(uGrime, vHall * vec2(2.2,1.4)).rgb;
          float wear = smoothstep(.66, .84, gr.r * .7 + gr2.r * .45);
          fPaint = mk.a * (1. - wear * .45);
          vec3 paint = mk.rgb / max(mk.a, .001);
          diffuseColor.rgb = mix(diffuseColor.rgb, mk.rgb * (.86 + gr.r * .2), fPaint);
          diffuseColor.rgb *= 1. - .1 * smoothstep(.4, .9, gr2.g);
          fContact = texture2D(uContact, vHall).r;
          diffuseColor.rgb *= mix(.42, 1., fContact);
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .46, fPaint * .8); roughnessFactor = mix(.95, roughnessFactor, fContact);');
  };
  const floorGeo = new THREE.PlaneGeometry(44, 28);
  const fuv = floorGeo.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * 11, fuv.getY(i) * 7); // 4 m tiles
  const floor = new THREE.Mesh(floorGeo, floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  g.add(floor);
  own.push(marks, contact, floorMat, floorGeo);

  const fixed = new THREE.Group();
  g.add(fixed);
  const slabMat = new THREE.MeshStandardMaterial({ color: 0x8b908e, map: surfaces.surfaces.plaster.map, normalMap: surfaces.surfaces.plaster.normalMap, roughness: 0.9 });
  slabMat.userData.tile = 2;
  const yellow = mats.safetyYellow, zinc = mats.structuralSteel;
  own.push(slabMat);
  const box = (p: THREE.Object3D, w: number, h: number, d: number, x: number, y: number, z: number, m: THREE.Material) => {
    const b = new THREE.Mesh(new forge.BoxGeometry(w, h, d), m); b.position.set(x, y, z); p.add(b); return b;
  };
  box(fixed, 44.6, 0.5, 28.6, 0, -0.252, 0, slabMat);
  // Kerb on the two open sides only; the clad sides have a dado
  box(fixed, 44.5, 0.12, 0.16, 0, 0.06, 14.14, yellow);
  box(fixed, 0.16, 0.12, 28.4, 22.14, 0.06, 0, yellow);

  // ---- yard: fades into the backdrop so there is no horizon line
  const yardMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, toneMapped: true,
    uniforms: { uCol: { value: new THREE.Color(0x8d9492) } },
    vertexShader: 'varying vec2 vP; void main(){ vP = position.xy; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.); }',
    fragmentShader: /* glsl */ `varying vec2 vP; uniform vec3 uCol;
      void main(){
        vec2 q = abs(vP) - vec2(22.3,14.3); float d = length(max(q,0.)) + min(max(q.x,q.y),0.);
        float a = .62*exp(-max(d,0.)*.42) + .3*exp(-max(d,0.)*.09);
        gl_FragColor = vec4(uCol*.62, a);
        #include <colorspace_fragment>
      }`,
  });
  const yard = new THREE.Mesh(new THREE.PlaneGeometry(150, 120), yardMat);
  yard.rotation.x = -Math.PI / 2; yard.position.y = -0.5;
  yard.renderOrder = -1;
  g.add(yard);
  own.push(yardMat, yard.geometry);

  // ---- two clad walls. Sheets are single-sided, and the framing hides when seen from behind.
  const clad = new THREE.MeshStandardMaterial({
    color: 0xc3c9c7, roughness: 0.62, metalness: 0.12,
    normalMap: surfaces.surfaces.paint.normalMap, normalScale: new THREE.Vector2(0.15, 0.15),
  });
  lib.weather(clad, 0.55);
  const pane = new THREE.MeshStandardMaterial({ color: 0x0a0f10, emissive: 0xdcebf5, emissiveIntensity: 0.95, roughness: 0.12 });
  const steelPaint = lib.paint(0x7f8b8a);
  const dadoMat = new THREE.MeshStandardMaterial({ color: 0xa9aeab, map: surfaces.surfaces.plaster.map, normalMap: surfaces.surfaces.plaster.normalMap, roughness: 0.86 });
  dadoMat.userData.tile = 2.4;
  own.push(clad, pane, dadoMat);

  const wall = (len: number) => {
    const w = new THREE.Group();
    const H = HALL.wall, sill = 5.0, head = 6.4;
    const sheet = (h: number, y: number) => { const m = new THREE.Mesh(cladding(len, h), clad); m.position.y = y; m.receiveShadow = true; w.add(m); own.push(m.geometry); };
    sheet(sill - 1.1, 1.1); sheet(H - head, head);
    const glass = new THREE.Mesh(new THREE.PlaneGeometry(len, head - sill), pane);
    glass.position.set(0, (sill + head) / 2, -0.02); w.add(glass); own.push(glass.geometry);
    const frame = new THREE.Group(); w.add(frame);
    box(frame, len, 1.1, 0.2, 0, 0.55, -0.02, dadoMat);
    box(frame, len, 0.06, 0.12, 0, 1.13, 0.06, zinc);
    for (const y of [sill, head]) box(frame, len, 0.1, 0.12, 0, y, 0.02, steelPaint);
    const mull = Math.round(len / 1.375);
    for (let i = 0; i <= mull; i++) box(frame, 0.05, head - sill, 0.08, -len / 2 + (i * len) / mull, (sill + head) / 2, 0.02, steelPaint);
    const bays = Math.round(len / 5.5);
    for (let i = 0; i <= bays; i++) {
      const x = THREE.MathUtils.clamp(-len / 2 + (i * len) / bays, -len / 2 + 0.12, len / 2 - 0.12);
      // I-section column with base plate and haunch
      for (const z of [0.12, 0.38]) box(frame, 0.22, H, 0.018, x, H / 2, z, steelPaint);
      box(frame, 0.014, H, 0.26, x, H / 2, 0.25, steelPaint);
      box(frame, 0.34, 0.03, 0.42, x, 0.016, 0.25, steelPaint);
      box(frame, 0.24, 0.5, 0.05, x, H - 0.25, 0.42, steelPaint);
    }
    box(frame, len, 0.24, 0.1, 0, H - 0.1, 0.2, steelPaint);
    // Cable ladder with conduits
    box(frame, len - 0.6, 0.02, 0.24, 0, 4.42, 0.3, zinc);
    for (const z of [0.19, 0.41]) box(frame, len - 0.6, 0.08, 0.015, 0, 4.45, z, zinc);
    for (const [z, m] of [[0.24, mats.eldmRubber], [0.29, mats.eldmRubber], [0.34, mats.motorBlue]] as const) box(frame, len - 0.7, 0.03, 0.03, 0, 4.45, z, m);
    w.userData.frame = frame;
    return w;
  };
  const north = wall(44); north.position.set(0, 0, -14.1); g.add(north);
  const west = wall(28); west.position.set(-22.1, 0, 0); west.rotation.y = Math.PI / 2; g.add(west);

  // Fittings: door, exit sign, extinguishers, distribution board, title sign
  const nf = north.userData.frame as THREE.Group, wf = west.userData.frame as THREE.Group;
  const sign = (w: number, h: number, draw: (c: CanvasRenderingContext2D, W: number, H: number) => void, emissive = 0) => {
    const cv = document.createElement('canvas'); cv.width = Math.round(w * 256); cv.height = Math.round(h * 256);
    draw(cv.getContext('2d')!, cv.width, cv.height);
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    const m = new THREE.MeshStandardMaterial({ map: t, roughness: 0.5, ...(emissive ? { emissive: 0xffffff, emissiveMap: t, emissiveIntensity: emissive } : {}) });
    m.userData.keepUv = true; own.push(t, m);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
  };
  const text = (bg: string, fg: string, lines: [string, number, number][]) => (c: CanvasRenderingContext2D, W: number, H: number) => {
    c.fillStyle = bg; c.fillRect(0, 0, W, H); c.fillStyle = fg; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const [t, y, s] of lines) { c.font = `700 ${H * s}px Arial, sans-serif`; c.fillText(t, W / 2, H * y, W * 0.92); }
  };
  const title = sign(5.4, 0.9, text('#1d4f86', '#f3f5f3', [['REVERSE OSMOSIS PLANT', 0.38, 0.36], ['50 m\u00b3/h product water', 0.76, 0.2]]));
  title.position.set(0, 3.55, 0.42); nf.add(title);
  box(nf, 5.5, 1.0, 0.03, 0, 3.55, 0.4, steelPaint);
  const doorX = 19.2;
  box(nf, 1.3, 2.25, 0.1, doorX, 1.13, 0.1, steelPaint); box(nf, 1.1, 2.1, 0.06, doorX, 1.06, 0.15, lib.paint(0x3f6f7d));
  box(nf, 0.14, 0.03, 0.05, doorX - 0.42, 1.05, 0.2, mats.ss316Polished);
  const exit = sign(0.7, 0.26, text('#0f7a46', '#ffffff', [['EXIT', 0.54, 0.66]]), 0.8); exit.position.set(doorX, 2.5, 0.2); nf.add(exit);
  for (const [p, x] of [[nf, 17.6], [nf, -13.2], [wf, 6.4]] as const) {
    const body = new THREE.Mesh(new forge.CylinderGeometry(0.085, 0.085, 0.5, 24), mats.valveRed); body.position.set(x, 1.42, 0.24); p.add(body);
    const neck = new THREE.Mesh(new forge.CylinderGeometry(0.03, 0.06, 0.1, 16), mats.eldmRubber); neck.position.set(x, 1.72, 0.24); p.add(neck);
    const s = sign(0.26, 0.26, text('#b3261e', '#ffffff', [['FIRE', 0.5, 0.3]])); s.position.set(x, 2.1, 0.13); p.add(s);
  }
  box(wf, 1.3, 1.7, 0.32, -4.6, 2.1, 0.2, mats.cabinetGrey); box(wf, 0.6, 1.5, 0.03, -4.93, 2.1, 0.37, mats.cabinetGrey); box(wf, 0.6, 1.5, 0.03, -4.27, 2.1, 0.37, mats.cabinetGrey);
  for (const x of [-5.1, -4.8, -4.5]) box(wf, 0.05, 1.45, 0.05, x, 3.68, 0.24, zinc);

  // ---- light: one sun through the roof glazing, soft sky fill, everything else from the environment
  const sun = new THREE.DirectionalLight(0xffedd4, 4.6);
  sun.position.set(15, 25, 17);
  sun.castShadow = true;
  const sc = sun.shadow.camera;
  sc.left = -27; sc.right = 27; sc.top = 19; sc.bottom = -19; sc.near = 4; sc.far = 62;
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.025; sun.shadow.radius = 2.2;
  sun.shadow.autoUpdate = false; sun.shadow.needsUpdate = true;
  scene.add(sun, new THREE.HemisphereLight(0xdfeaf2, 0x77736a, 0.1));

  return {
    group: g, fixed, sun, frames: [nf, wf],
    /** Hide wall framing once the camera is behind it, the way a section cut would. */
    updateVisibility(cam: THREE.Vector3) {
      north.visible = cam.z > -13.9;
      west.visible = cam.x > -21.9;
    },
    dispose() { for (const o of own) o.dispose(); sun.shadow.dispose(); },
  };
}
export type Stage = ReturnType<typeof buildStage>;
