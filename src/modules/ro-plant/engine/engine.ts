import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { DEFAULT_PARAMS, MACHINES, TOUR_STEPS, computeTelemetry, machineById } from '../data/index';
import type { SimParams, Telemetry, UnitId } from '../data/types';
import { CollisionWorld, FirstPersonController, type AnimatedPart, type CollisionWorldApi, type WalkerApi } from './ported';
import { compact } from './compact';
import { forge } from './forge';
import { buildMachines } from './machines';
import { createMaterials } from './materials';
import { buildPiping } from './piping';
import { buildProps } from './props';
import { PostPipeline } from './post';
import { bakeEnvironment, buildStage } from './stage';
import { SurfaceLibrary } from './surfaces';

export type Quality = 'auto' | 'high' | 'medium' | 'low';
export type NavMode = 'orbit' | 'walk';
export type Hover = { kind: 'machine' | 'pipe'; id: string } | null;

export interface EngineEvents {
  params(p: SimParams, t: Telemetry): void;
  hover(h: Hover): void;
  select(s: { kind: 'machine' | 'pipe'; id: string }, reveal: boolean): void;
  nav(m: NavMode): void;
  tour(step: number): void;
  gaze(id: string | null): void;
  lock(locked: boolean): void;
}
type Handlers = { [K in keyof EngineEvents]?: EngineEvents[K] };

export interface EngineStats { calls: number; triangles: number; partsBefore: number; meshes: number; quality: string; frameMs: number; hoverMs: number; buildMs: number }

const TIERS = {
  high: { dpr: 2, samples: 4, ao: true, shadow: 4096, tex: 1, marks: 4096 },
  medium: { dpr: 1.5, samples: 4, ao: true, shadow: 2048, tex: 1, marks: 2560 },
  low: { dpr: 1, samples: 2, ao: false, shadow: 2048, tex: 0.5, marks: 2048 },
} as const;

const ORBIT_FOV = 40;
const WALK_FOV = 62;
/** The unit camera offsets were framed for a 56° lens; pull back to match the longer one. */
const PULL = Math.tan((56 * Math.PI) / 360) / Math.tan((ORBIT_FOV * Math.PI) / 360);

const PAD_FRAG = /* glsl */ `
varying vec2 vP; uniform vec2 uHalf; uniform vec3 uCol; uniform float uK, uFill;
void main(){
  vec2 q = abs(vP) - uHalf + .35; float d = length(max(q,0.)) + min(max(q.x,q.y),0.) - .35;
  float w = fwidth(d);
  float line = 1. - smoothstep(.035, .035 + w * 1.5, abs(d));
  float glow = exp(-abs(d) * 5.) * .3 + (1. - smoothstep(-.5, 0., d)) * 0. + step(d, 0.) * uFill;
  gl_FragColor = vec4(uCol, (line + glow) * uK);
  #include <colorspace_fragment>
}`;

export class PlantEngine {
  readonly params: SimParams;
  telemetry: Telemetry;
  nav: NavMode = 'orbit';
  selected: { kind: 'machine' | 'pipe'; id: string } = { kind: 'machine', id: 'ro-skid' };
  tourStep = -1;
  world!: CollisionWorldApi;
  readonly stats: EngineStats = { calls: 0, triangles: 0, partsBefore: 0, meshes: 0, quality: '', frameMs: 0, hoverMs: 0, buildMs: 0 };
  /** Elements the UI wants pinned to units (opt-in name labels). */
  labels = new Map<string, HTMLElement>();
  private labelW = new WeakMap<HTMLElement, number>();
  /** Runs after each simulated frame, for the P&ID and floor plan. */
  onFrame: ((dt: number) => void) | null = null;

  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(ORBIT_FOV, 1, 0.1, 160);
  controls!: OrbitControls;
  private walker!: WalkerApi;
  private post!: PostPipeline;
  private surfaces!: SurfaceLibrary;
  private lib!: ReturnType<typeof createMaterials>;
  private plant!: ReturnType<typeof buildMachines>;
  private piping!: ReturnType<typeof buildPiping>;
  private stage!: ReturnType<typeof buildStage>;
  private env!: THREE.WebGLRenderTarget;
  private pickables: THREE.Mesh[] = [];
  private interior: THREE.Mesh[] = [];
  private boxes = new Map<string, THREE.Box3>();
  private selPad!: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private hovPad!: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>;
  private handlers: Handlers;
  private abort = new AbortController();
  private ro?: ResizeObserver;
  private io?: IntersectionObserver;
  private visible = true;
  private last = 0;
  private time = 0;
  private explode = 0;
  private hmiClock = 0;
  private tourClock = 0;
  private hovered: Hover = null;
  private gaze: string | null = null;
  private pending: { x: number; y: number } | null = null;
  private tween: { p0: THREE.Vector3; p1: THREE.Vector3; t0: THREE.Vector3; t1: THREE.Vector3; k: number; d: number } | null = null;
  private ray = new THREE.Raycaster();
  private tier: keyof typeof TIERS;
  private auto: boolean;
  private dprScale = 1;
  private slow = { n: 0, sum: 0, settle: 90 };
  private size = { w: 0, h: 0 };
  private reduced = false;
  /** True until the viewer moves the camera, so panel toggles keep the plant framed */
  private framed = false;
  /** Cumulative build times in ms, by step */
  profile?: Record<string, number>;

  constructor(private canvas: HTMLCanvasElement, private host: HTMLElement, private opts: { quality?: Quality; params?: Partial<SimParams>; initialUnit?: UnitId; on?: Handlers }) {
    this.handlers = opts.on ?? {};
    this.params = { ...DEFAULT_PARAMS, ...opts.params };
    this.telemetry = computeTelemetry(this.params);
    this.auto = (opts.quality ?? 'auto') === 'auto';
    const small = Math.min(screen.width, screen.height) < 600;
    this.tier = this.auto ? (small || (navigator.hardwareConcurrency ?? 8) <= 4 ? 'medium' : 'high') : (opts.quality as keyof typeof TIERS);
    const q = TIERS[this.tier];
    this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

    // The scene is multisampled in its own target, so the canvas itself needs no antialiasing
    const r = (this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' }));
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.toneMapping = THREE.ACESFilmicToneMapping;
    r.toneMappingExposure = 0.98;
    r.info.autoReset = false;

  }

  /**
   * Build the plant and show the first frame. Work is cut into steps with a yield between them,
   * so the host page keeps responding; resolves false if the engine was disposed meanwhile.
   */
  async start(onStep?: (done: number) => void): Promise<boolean> {
    const t0 = performance.now(), r = this.renderer, q = TIERS[this.tier], { canvas, host, opts } = this;
    const pause = async (k: number) => {
      onStep?.(k);
      await new Promise((ok) => setTimeout(ok));
      return this.abort.signal.aborted;
    };
    const mark = (n: string) => { (this.profile ??= {})[n] = Math.round(performance.now() - t0); };
    mark('gl');
    this.surfaces = new SurfaceLibrary(r, q.tex);
    mark('surfaces');
    if (await pause(0.25)) return false;
    this.lib = createMaterials(this.surfaces);
    this.env = bakeEnvironment(r);
    mark('env');
    if (await pause(0.35)) return false;
    this.scene.environment = this.env.texture;
    this.scene.environmentIntensity = 0.56;
    // Plain graded backdrop, like a studio cove; the yard fades into its lower half
    const cv = document.createElement('canvas');
    cv.width = 4; cv.height = 256;
    const g2 = cv.getContext('2d')!, grad = g2.createLinearGradient(0, 0, 0, 256);
    grad.addColorStop(0, '#93a3a6'); grad.addColorStop(0.45, '#bcc6c5'); grad.addColorStop(1, '#a9b3b2');
    g2.fillStyle = grad; g2.fillRect(0, 0, 4, 256);
    const bg = new THREE.CanvasTexture(cv);
    bg.colorSpace = THREE.SRGBColorSpace;
    this.scene.background = bg;

    // Build with the reviewed part-by-part geometry, then collapse it to a few hundred meshes
    this.world = new CollisionWorld(THREE);
    const root = new THREE.Group();
    this.scene.add(root);
    this.plant = buildMachines(forge, root, this.lib, this.world);
    this.piping = buildPiping(root, this.lib, this.surfaces, this.world);
    mark('machines');
    if (await pause(0.6)) return false;
    buildProps(root, this.lib, this.world);
    for (const c of this.world.colliders) if (c.category === 'machine') this.boxes.set(c.id, c.box);
    this.stage = buildStage(this.scene, this.lib, this.surfaces, this.world.colliders, q.marks);
    this.stage.sun.shadow.mapSize.set(q.shadow, q.shadow);

    mark('stage');
    if (await pause(0.7)) return false;
    const movers = new Set<THREE.Object3D>();
    for (const e of this.plant.explodables) movers.add(e.obj);
    for (const a of this.plant.animatedParts as AnimatedPart[]) movers.add(a.mesh);
    for (const s of this.plant.mediaStacks) for (const b of s.beds) movers.add(b.mesh);
    for (const g of this.plant.machineGroups.values()) movers.add(g);
    movers.add(this.piping.group);
    movers.add(this.piping.fixed);
    for (const e of this.piping.entries.values()) { movers.add(e.mesh); movers.add(e.core); }
    // Pipes keep their own vertex data (run length drives the flow), so they are lifted out first
    const pipeMeshes = [...this.piping.entries.values()].flatMap((e) => [e.mesh, e.core]);
    for (const m of pipeMeshes) m.removeFromParent();
    const a = compact(root, movers);
    this.piping.group.add(...pipeMeshes);
    const hallMovers = new Set<THREE.Object3D>([this.stage.fixed, ...this.stage.frames]);
    let before = a.before, after = a.after;
    for (const h of hallMovers) { const c = compact(h, new Set()); before += c.before; after += c.after; }

    mark('compact');
    if (await pause(0.85)) return false;
    this.interior = a.interior;
    for (const m of a.meshes) {
      let o: THREE.Object3D | null = m;
      while (o && !o.userData.machineId) o = o.parent;
      const id = o?.userData.machineId as string | undefined;
      if (id) { m.userData.unit = id; if (!m.userData.interior) this.pickables.push(m); }
    }
    this.pickables.push(...this.piping.meshes);

    this.selPad = this.pad(0x0a7f9c, 0.9, 0.05);
    this.hovPad = this.pad(0xffffff, 0.6, 0.03);

    this.controls = new OrbitControls(this.camera, canvas);
    Object.assign(this.controls, { enableDamping: true, dampingFactor: 0.07, zoomSpeed: 0.85, minDistance: 3, maxDistance: 52, minPolarAngle: 0.12, maxPolarAngle: Math.PI * 0.485 });
    this.walker = new FirstPersonController(THREE, this.camera, canvas, this.world);
    this.walker.onLockChange = (l: boolean) => this.handlers.lock?.(l);

    this.post = new PostPipeline(r, q.samples);
    this.post.aoEnabled = q.ao;

    this.lib.updateHMIScreen(this.telemetry, this.params);
    this.plant.updateLiveDisplays(this.telemetry);
    this.plant.setValveStates(this.params.plantMode);
    if (this.params.xrayMode) this.lib.setXRayMode(true);
    this.setInterior();
    if (opts.initialUnit) this.selected = { kind: 'machine', id: opts.initialUnit };
    this.placePad(this.selPad, this.selected.id);
    this.bind();

    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(host);
    this.io = new IntersectionObserver((e) => { this.visible = e[e.length - 1].isIntersecting; });
    this.io.observe(host);
    this.resize();
    const h = this.home();
    this.camera.position.copy(h.pos);
    this.controls.target.copy(h.target);
    this.controls.update();
    this.framed = true;
    // Compile every program before the first frame so the reveal does not stutter
    await r.compileAsync(this.scene, this.camera);
    if (this.abort.signal.aborted) return false;
    mark('compile');
    Object.assign(this.stats, { partsBefore: before, meshes: after, quality: this.tier, buildMs: Math.round(performance.now() - t0) });
    r.setAnimationLoop((t) => this.frame(t));
    onStep?.(1);
    return true;
  }

  // ------------------------------------------------------------------ public controls
  set<K extends keyof SimParams>(key: K, val: SimParams[K]) {
    const p = this.params;
    p[key] = val;
    if (key === 'explode3D' && val && p.explodeAmount < 0.1) p.explodeAmount = 1;
    if (key === 'plantMode') {
      if (val === 'guided') { p.flowProgress = 0.02; p.playing = true; this.setStep(0, false); }
      else { p.flowProgress = 1; this.setStep(-1, false); }
      this.plant.setValveStates(p.plantMode);
    }
    if (key === 'xrayMode') { this.lib.setXRayMode(!!val); this.setInterior(); }
    this.refresh();
  }

  toggle(key: 'xrayMode' | 'explode3D' | 'showLabels' | 'showParticles' | 'playing') { this.set(key, !this.params[key]); }

  select(id: string, o: { focus?: boolean; reveal?: boolean } = {}) {
    if (!machineById(id)) return;
    this.selected = { kind: 'machine', id };
    this.placePad(this.selPad, id);
    this.piping.setHighlighted(this.hovered?.kind === 'pipe' ? this.hovered.id : null);
    this.handlers.select?.(this.selected, o.reveal ?? true);
    if (!o.focus) return;
    if (this.nav === 'orbit') this.focus(id);
    else { const m = machineById(id)!; this.walker.lookAtPoint(...m.fpLookTarget); }
  }

  selectPipe(id: string) {
    this.selected = { kind: 'pipe', id };
    this.selPad.visible = false;
    this.piping.setHighlighted(id);
    this.handlers.select?.(this.selected, true);
  }

  focus(id: string) {
    const m = machineById(id);
    if (!m) return;
    if (this.nav !== 'orbit') this.setNav('orbit');
    const target = new THREE.Vector3(...m.fpLookTarget);
    this.fly(this.clearView(id, target, new THREE.Vector3(...m.pos).add(new THREE.Vector3(...m.orbitOffset).multiplyScalar(PULL * 0.92))), target, 1.1);
  }

  /** Swing (then lift) the camera until no other machine stands between it and the unit. */
  private clearView(id: string, target: THREE.Vector3, want: THREE.Vector3) {
    const off = want.clone().sub(target), hit = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0);
    const others = [...this.boxes].filter(([k]) => k !== id).map(([, b]) => b.clone().expandByScalar(0.25));
    for (const lift of [1, 1.35, 1.8]) for (const deg of [0, 18, -18, 36, -36, 55, -55, 80, -80, 110, -110, 145, -145, 180]) {
      const o = off.clone().applyAxisAngle(up, (deg * Math.PI) / 180);
      o.y *= lift;
      const pos = target.clone().add(o), dist = o.length();
      if (pos.x < -21 || pos.z < -13) continue; // behind the clad walls
      const ray = new THREE.Ray(pos, o.clone().negate().normalize());
      if (others.every((b) => !b.containsPoint(pos) && (!ray.intersectBox(b, hit) || hit.distanceTo(pos) > dist * 0.8))) return pos;
    }
    return want;
  }

  overview() {
    if (this.nav !== 'orbit') this.setNav('orbit');
    const h = this.home();
    this.fly(h.pos, h.target, 1.3);
  }

  /** The closest three-quarter view that still holds all the equipment at this aspect ratio. */
  private home() {
    // Squarer views look down more steeply, which spreads the plant over the height
    const lift = THREE.MathUtils.lerp(0.95, 0.42, THREE.MathUtils.smoothstep(this.camera.aspect, 0.8, 1.7));
    const dir = new THREE.Vector3(0.5, lift, 0.86).normalize(), target = new THREE.Vector3(-0.6, 0.9, 0.9);
    const right = new THREE.Vector3(dir.z, 0, -dir.x).normalize(), up = new THREE.Vector3().crossVectors(dir, right);
    const ty = Math.tan((this.camera.fov * Math.PI) / 360), tx = ty * this.camera.aspect;
    let d = 0;
    for (const b of this.boxes.values()) for (const x of [b.min.x, b.max.x]) for (const y of [0, Math.min(b.max.y, 5.2)]) for (const z of [b.min.z, b.max.z]) {
      const v = new THREE.Vector3(x, y, z).sub(target), depth = v.dot(dir);
      d = Math.max(d, depth + Math.abs(v.dot(right)) / (tx * 0.95), depth + Math.abs(v.dot(up)) / (ty * 0.9));
    }
    return { pos: target.clone().addScaledVector(dir, Math.min(d, 50)), target };
  }

  setNav(mode: NavMode, at?: { x: number; y: number; z: number }, look?: { x: number; y: number; z: number }) {
    if (mode === this.nav && !at) return;
    this.nav = mode;
    this.tween = null;
    this.framed = false;
    if (mode === 'walk') {
      const m = machineById(this.selected.id);
      this.controls.enabled = false;
      this.camera.fov = WALK_FOV;
      this.walker.activate(
        at ?? (m ? { x: m.fpStandPos[0], y: 0, z: m.fpStandPos[1] } : { x: 0, y: 0, z: 0 }),
        look ?? (m ? { x: m.fpLookTarget[0], y: m.fpLookTarget[1], z: m.fpLookTarget[2] } : { x: 6, y: 1.6, z: 5 }),
      );
    } else {
      const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
      this.walker.deactivate();
      this.camera.fov = ORBIT_FOV;
      const target = this.camera.position.clone().addScaledVector(f, 5);
      target.y = THREE.MathUtils.clamp(target.y, 0.8, 4);
      this.camera.position.addScaledVector(f, -6);
      this.camera.position.y = Math.max(3.4, this.camera.position.y + 2.8);
      this.controls.target.copy(target);
      this.controls.enabled = true;
      this.controls.update();
    }
    this.camera.updateProjectionMatrix();
    this.canvas.style.cursor = mode === 'walk' ? 'crosshair' : 'grab';
    this.handlers.nav?.(mode);
  }

  walkTo(id: string) {
    const m = machineById(id);
    if (m) this.setNav('walk', { x: m.fpStandPos[0], y: 0, z: m.fpStandPos[1] }, { x: m.fpLookTarget[0], y: m.fpLookTarget[1], z: m.fpLookTarget[2] });
  }
  walkCatwalk() { this.setNav('walk', { x: 0, y: 2.18, z: -9.6 }, { x: 0, y: 1.8, z: -5.8 }); }
  lookLock() { this.walker.requestPointerLock(); }
  walkPad(x: number, z: number) { this.walker.virtualMove.x = x; this.walker.virtualMove.z = z; }

  /** Floor-plan click: move the walker or glide the camera there. */
  goTo(x: number, z: number) {
    if (this.nav === 'walk') {
      const s = this.world.findSafePosition(x, z, 0, this.walker.radius, this.walker.standHeight);
      this.walker.position.set(s.x, s.y, s.z);
    } else this.fly(new THREE.Vector3(x + 2, 8, z + 11), new THREE.Vector3(x, 1.4, z), 0.9);
  }

  stepTour(delta: number) {
    if (this.params.plantMode !== 'guided') { this.set('plantMode', 'guided'); if (delta > 0) delta = 0; }
    const i = THREE.MathUtils.clamp(this.tourStep + delta, 0, TOUR_STEPS.length - 1);
    this.params.flowProgress = TOUR_STEPS[i].progress;
    this.setStep(i, true);
    this.refresh();
  }

  seek(k: number) {
    if (this.params.plantMode !== 'guided') this.set('plantMode', 'guided');
    this.params.flowProgress = THREE.MathUtils.clamp(k, 0, 1);
    this.followTour();
    this.refresh();
  }

  setHover(h: Hover) {
    if (h?.id === this.hovered?.id) return;
    this.hovered = h;
    if (h?.kind === 'machine') this.placePad(this.hovPad, h.id); else this.hovPad.visible = false;
    this.piping.setHighlighted(h?.kind === 'pipe' ? h.id : this.selected.kind === 'pipe' ? this.selected.id : null);
    this.handlers.hover?.(h);
  }

  viewer() {
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion);
    const w = this.nav === 'walk';
    return { x: w ? this.walker.position.x : this.camera.position.x, z: w ? this.walker.position.z : this.camera.position.z, yaw: w ? this.walker.yaw : Math.atan2(-f.x, -f.z), isFP: w };
  }

  /** PNG data URL of the current view. */
  screenshot(): string {
    this.draw();
    return this.canvas.toDataURL('image/png');
  }

  /** Place the camera directly; used by scripted captures. */
  lookFrom(pos: [number, number, number], target: [number, number, number]) {
    this.tween = null;
    this.framed = false;
    this.camera.position.set(...pos);
    this.controls.target.set(...target);
    this.controls.update();
  }

  dispose() {
    this.abort.abort();
    this.renderer.setAnimationLoop(null);
    this.ro?.disconnect(); this.io?.disconnect();
    this.controls?.dispose(); this.walker?.dispose();
    const gone = new Set<{ dispose(): void }>();
    this.scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.geometry) return;
      gone.add(m.geometry);
      for (const x of [m.material].flat() as THREE.MeshStandardMaterial[]) {
        gone.add(x);
        for (const t of [x.map, x.emissiveMap]) if (t && !t.isRenderTargetTexture) gone.add(t);
      }
    });
    if (this.scene.background instanceof THREE.Texture) gone.add(this.scene.background);
    for (const g of gone) g.dispose();
    for (const o of [this.piping, this.stage, this.lib, this.surfaces, this.post, this.env, this.selPad?.material, this.hovPad?.material]) o?.dispose();
    this.renderer.dispose();
    this.handlers = {};
  }

  // ------------------------------------------------------------------ internals
  private refresh() {
    this.telemetry = computeTelemetry(this.params);
    this.lib.updateHMIScreen(this.telemetry, this.params);
    this.plant.updateLiveDisplays(this.telemetry);
    this.handlers.params?.({ ...this.params }, this.telemetry);
  }

  private setStep(i: number, move: boolean) {
    if (i === this.tourStep && !move) return;
    this.tourStep = i;
    this.handlers.tour?.(i);
    if (i >= 0) this.select(TOUR_STEPS[i].machineId, { focus: this.nav === 'orbit', reveal: false });
  }

  private followTour() {
    let i = 0;
    TOUR_STEPS.forEach((s, k) => { if (this.params.flowProgress >= s.progress - 0.06) i = k; });
    if (i !== this.tourStep) this.setStep(i, false);
  }

  private setInterior() {
    const on = this.params.xrayMode || this.explode > 0.02;
    for (const m of this.interior) m.visible = on;
  }

  private pad(col: number, k: number, fill: number) {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
      uniforms: { uHalf: { value: new THREE.Vector2(1, 1) }, uCol: { value: new THREE.Color(col) }, uK: { value: k }, uFill: { value: fill } },
      vertexShader: 'varying vec2 vP; uniform vec2 uHalf; void main(){ vP = position.xy * (uHalf + 1.) * 2.; gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 0., 1.); }',
      fragmentShader: PAD_FRAG,
    }));
    m.rotation.x = -Math.PI / 2; m.position.y = 0.012; m.frustumCulled = false; m.visible = false; m.renderOrder = 1;
    this.scene.add(m);
    return m;
  }

  private placePad(pad: THREE.Mesh<THREE.PlaneGeometry, THREE.ShaderMaterial>, id: string) {
    const b = this.boxes.get(id);
    pad.visible = !!b;
    if (!b) return;
    pad.position.set((b.min.x + b.max.x) / 2, 0.012, (b.min.z + b.max.z) / 2);
    pad.material.uniforms.uHalf.value.set((b.max.x - b.min.x) / 2 + 0.28, (b.max.z - b.min.z) / 2 + 0.28);
  }

  private fly(p1: THREE.Vector3, t1: THREE.Vector3, d: number) {
    this.framed = false;
    if (this.reduced) d = 0.001;
    this.tween = { p0: this.camera.position.clone(), p1, t0: this.controls.target.clone(), t1, k: 0, d };
  }

  private bind() {
    const { canvas } = this, signal = this.abort.signal;
    const down = { x: 0, y: 0, t: 0, ok: false };
    canvas.style.cursor = 'grab';
    canvas.style.touchAction = 'none';
    this.controls.addEventListener('start', () => { this.tween = null; this.framed = false; });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || e.buttons || this.walker.isPointerLocked) return;
      this.pending = { x: e.clientX, y: e.clientY };
    }, { signal });
    canvas.addEventListener('pointerleave', () => { this.pending = null; this.setHover(null); }, { signal });
    canvas.addEventListener('pointerdown', (e) => { Object.assign(down, { x: e.clientX, y: e.clientY, t: performance.now(), ok: e.isPrimary && (e.pointerType !== 'mouse' || e.button === 0) }); }, { signal });
    canvas.addEventListener('pointerup', (e) => {
      if (!down.ok || performance.now() - down.t > 600 || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 8) return;
      if (this.nav === 'walk' && this.gaze) { this.select(this.gaze); return; }
      const h = this.pick(e.clientX, e.clientY);
      if (h?.kind === 'machine') this.select(h.id); else if (h) this.selectPipe(h.id);
    }, { signal });
    canvas.addEventListener('dblclick', () => {
      if (this.nav === 'walk') this.lookLock();
      else if (this.hovered?.kind === 'machine') this.select(this.hovered.id, { focus: true });
    }, { signal });
    canvas.addEventListener('webglcontextlost', (e) => e.preventDefault(), { signal });
    canvas.addEventListener('webglcontextrestored', () => {
      this.surfaces.bake();
      this.env.dispose();
      this.env = bakeEnvironment(this.renderer);
      this.scene.environment = this.env.texture;
      this.stage.sun.shadow.needsUpdate = true;
    }, { signal });
  }

  pick(cx: number, cy: number): Hover {
    const t = performance.now();
    const r = this.canvas.getBoundingClientRect();
    this.ray.setFromCamera(new THREE.Vector2(((cx - r.left) / r.width) * 2 - 1, -((cy - r.top) / r.height) * 2 + 1), this.camera);
    this.ray.far = Infinity;
    const hit = this.ray.intersectObjects(this.pickables, false)[0]?.object;
    this.stats.hoverMs = performance.now() - t;
    if (!hit) return null;
    return hit.userData.pipeId ? { kind: 'pipe', id: hit.userData.pipeId } : { kind: 'machine', id: hit.userData.unit };
  }

  private resize() {
    const w = Math.max(2, Math.floor(this.host.clientWidth)), h = Math.max(2, Math.floor(this.host.clientHeight));
    const dpr = Math.min(window.devicePixelRatio || 1, TIERS[this.tier].dpr) * this.dprScale;
    this.size = { w, h };
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.post.setSize(Math.round(w * dpr), Math.round(h * dpr));
    this.camera.aspect = w / h;
    // Keep the plant's width in frame on tall screens
    if (this.nav === 'orbit') this.camera.fov = THREE.MathUtils.clamp(ORBIT_FOV * Math.max(1, 1.25 / this.camera.aspect), ORBIT_FOV, 66);
    this.camera.updateProjectionMatrix();
    if (this.framed && this.nav === 'orbit') { const f = this.home(); this.camera.position.copy(f.pos); this.controls.target.copy(f.target); this.controls.update(); }
    // Resizing clears the buffer; draw at once so toggling a panel never flashes blank
    if (this.last) this.draw();
  }

  private draw() {
    this.renderer.info.reset();
    this.post.render(this.scene, this.camera);
    this.stats.calls = this.renderer.info.render.calls;
    this.stats.triangles = this.renderer.info.render.triangles;
  }

  /** Auto quality: when frames run long, lower resolution first, then drop ambient occlusion. */
  private adapt(ms: number) {
    this.stats.frameMs += (ms - this.stats.frameMs) * 0.05;
    if (!this.auto || ms > 250) return;
    const s = this.slow;
    if (s.settle > 0) { s.settle--; return; }
    s.sum += ms; s.n++;
    if (s.n < 75) return;
    const avg = s.sum / s.n;
    s.n = s.sum = 0;
    if (avg < 23) return;
    if (this.dprScale > 0.72) this.dprScale -= 0.14;
    else if (this.post.aoEnabled) { this.post.aoEnabled = false; this.dprScale = 0.86; }
    else return;
    this.stats.quality = `${this.tier} ×${this.dprScale.toFixed(2)}${this.post.aoEnabled ? '' : ' no AO'}`;
    s.settle = 40;
    this.resize();
  }

  private frame(now: number) {
    if (!this.visible || this.size.w < 4) { this.last = now; return; }
    const ms = now - (this.last || now);
    const dt = THREE.MathUtils.clamp(ms / 1000, 0.001, 0.05);
    this.last = now;
    this.time += dt;
    this.adapt(ms);
    const p = this.params, t = this.telemetry;

    if (this.pending) { this.setHover(this.pick(this.pending.x, this.pending.y)); this.canvas.style.cursor = this.hovered ? 'pointer' : this.nav === 'walk' ? 'crosshair' : 'grab'; this.pending = null; }

    const want = p.explode3D ? p.explodeAmount : 0;
    if (want !== this.explode) {
      this.explode = this.reduced || Math.abs(want - this.explode) < 0.0008 ? want : this.explode + (want - this.explode) * Math.min(1, dt * 7);
      this.plant.setExplodeAmount(this.explode, p.xrayMode);
      this.setInterior();
      this.stage.sun.shadow.needsUpdate = true;
    }

    if (p.plantMode === 'guided' && p.playing) {
      p.flowProgress = Math.min(1, p.flowProgress + dt * 0.022 * p.simSpeed);
      if (p.flowProgress >= 1) p.playing = false;
      this.followTour();
      // The interface only needs the scrubber position a few times a second
      this.tourClock += dt;
      if (this.tourClock > 0.12 || !p.playing) { this.tourClock = 0; this.handlers.params?.({ ...p }, t); }
    }

    const rate = p.playing && !this.reduced ? p.simSpeed : 0;
    for (const a of this.plant.animatedParts as AnimatedPart[]) {
      if (a.type === 'spinX') a.mesh.rotation.x += dt * a.speed * rate;
      else if (a.type === 'spinY') a.mesh.rotation.y += dt * a.speed * rate;
      else if (a.type === 'pulseZ') a.mesh.position.z = a.baseZ + Math.sin(this.time * a.speed) * a.amp * Math.min(1, rate);
      else if (a.type === 'liquid') a.mesh.position.y = a.baseY + Math.sin(this.time * a.speed) * a.amp;
      else if (a.type === 'uvGlow') a.mesh.material.emissiveIntensity = t.permeateFlow > 0 ? 2.2 : 0.1;
      else if (a.type === 'beacon') {
        const c = t.warnings.length ? 0xe08a00 : 0x1fae6a;
        a.mesh.material.color.setHex(c); a.mesh.material.emissive.setHex(c);
        a.mesh.material.emissiveIntensity = 1.1 + Math.sin(this.time * 5) * 0.5;
      }
    }
    this.selPad.material.uniforms.uK.value = 0.82 + Math.sin(this.time * 2.6) * 0.12;
    this.piping.update(dt, p);
    this.plant.updateInternals(dt);

    this.hmiClock += dt;
    if (this.hmiClock > 1) { this.hmiClock = 0; this.lib.updateHMIScreen(t, p); }

    if (this.nav === 'walk') {
      this.walker.update(dt);
      this.ray.setFromCamera(new THREE.Vector2(0, 0), this.camera);
      this.ray.far = 9;
      const g = (this.ray.intersectObjects(this.pickables, false)[0]?.object.userData.unit as string) ?? null;
      if (g !== this.gaze) { this.gaze = g; this.handlers.gaze?.(g); }
    } else {
      if (this.gaze) { this.gaze = null; this.handlers.gaze?.(null); }
      const w = this.tween;
      if (w) {
        w.k = Math.min(1, w.k + dt / w.d);
        const e = w.k < 0.5 ? 4 * w.k ** 3 : 1 - (-2 * w.k + 2) ** 3 / 2;
        this.camera.position.lerpVectors(w.p0, w.p1, e);
        this.controls.target.lerpVectors(w.t0, w.t1, e);
        if (w.k >= 1) this.tween = null;
      }
      const g = this.controls.target;
      g.set(THREE.MathUtils.clamp(g.x, -19, 19), THREE.MathUtils.clamp(g.y, 0.4, 5), THREE.MathUtils.clamp(g.z, -11, 11));
      this.controls.update();
      if (this.camera.position.y < 0.45) this.camera.position.y = 0.45;
    }
    this.stage.updateVisibility(this.camera.position);
    this.placeLabels();
    this.onFrame?.(dt);
    this.draw();
  }

  private placeLabels() {
    if (!this.params.showLabels || !this.labels.size) return;
    const v = new THREE.Vector3();
    const list: { el: HTMLElement; x: number; y: number; z: number; w: number }[] = [];
    for (const m of MACHINES) {
      const el = this.labels.get(m.id), b = this.boxes.get(m.id);
      if (!el || !b) continue;
      v.set((b.min.x + b.max.x) / 2, Math.min(b.max.y, 5.6) + 0.35 + this.explode * 1.2, (b.min.z + b.max.z) / 2).project(this.camera);
      if (v.z > 1 || Math.abs(v.x) > 1.05 || Math.abs(v.y) > 1.05) { el.style.visibility = 'hidden'; continue; }
      let w = this.labelW.get(el);
      if (!w) this.labelW.set(el, (w = el.offsetWidth));
      list.push({ el, x: ((v.x + 1) / 2) * this.size.w, y: ((1 - v.y) / 2) * this.size.h, z: v.z, w });
    }
    // Nearest units keep their spot; anything that would cover them stacks upward
    for (const l of list) l.x = THREE.MathUtils.clamp(l.x, l.w / 2 + 4, Math.max(l.w / 2 + 4, this.size.w - l.w / 2 - 4));
    list.sort((a, b) => a.z - b.z);
    const set: typeof list = [];
    for (const l of list) {
      for (let i = 0; i < 8; i++) {
        const hit = set.find((o) => Math.abs(o.x - l.x) < (o.w + l.w) / 2 + 3 && Math.abs(o.y - l.y) < 25);
        if (!hit) break;
        l.y = hit.y - 25.5;
      }
      set.push(l);
      l.el.style.visibility = 'visible';
      l.el.style.transform = `translate(-50%,-100%) translate(${l.x.toFixed(1)}px,${l.y.toFixed(1)}px)`;
    }
  }
}
