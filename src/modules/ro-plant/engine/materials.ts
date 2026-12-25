import * as THREE from 'three';
import type { Surface, SurfaceLibrary, SurfaceName } from './surfaces';
import type { SimParams, Telemetry } from '../data/types';

type Std = THREE.MeshStandardMaterial;
type Extra = THREE.MeshPhysicalMaterialParameters & { tile?: number; dust?: number; bump?: number };

export interface MaterialLibrary {
  mats: Record<string, THREE.Material>;
  paint(hex: number, extra?: Extra): Std;
  liquid(hex: number, opacity?: number): Std;
  shell<T extends THREE.Material>(m: T): T;
  weather(m: Std, dust: number): Std;
  setXRayMode(on: boolean): void;
  updateHMIScreen(t: Telemetry, p: SimParams): void;
  dispose(): void;
}

/**
 * Dust on upward faces, splash marks near the floor and broad tone drift, in world space.
 * Two extra texture reads per pixel; they are what stops identical parts looking stamped.
 */
const WEATHER_VERT = 'vWPos = (modelMatrix * vec4(transformed, 1.)).xyz; vWNrm = normalize(mat3(modelMatrix) * objectNormal);';
const WEATHER_FRAG = /* glsl */ `
{
  vec3 gA = texture2D(uGrime, vWPos.xz * .19).rgb;
  vec3 gB = texture2D(uGrime, vec2(vWPos.x + vWPos.z, vWPos.y) * vec2(.31,.16)).rgb;
  float up = smoothstep(.35, .95, vWNrm.y);
  float low = exp(-max(vWPos.y, 0.) * 3.2);
  float drift = mix(gB.r, gA.r, up) - .5;
  diffuseColor.rgb *= 1. + drift * .22 * uDust;
  float dust = (up * (.16 + gA.r * .3) + low * (.16 + gB.r * .5)) * uDust;
  diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.40,.395,.38), clamp(dust * .55, 0., .6));
  float streak = smoothstep(.55,.9,gB.b) * (1.-up) * .14 * uDust;
  diffuseColor.rgb *= 1. - streak;
  wDust = clamp(dust + streak, 0., 1.);
}`;

export function createMaterials(lib: SurfaceLibrary): MaterialLibrary {
  const shells: THREE.Material[] = [];
  const owned: { dispose(): void }[] = [];

  const weather = (m: Std, dust: number) => {
    m.onBeforeCompile = (s) => {
      s.uniforms.uGrime = { value: lib.grime };
      s.uniforms.uDust = { value: dust };
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm;')
        .replace('#include <begin_vertex>', `#include <begin_vertex>\n${WEATHER_VERT}`);
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vWPos; varying vec3 vWNrm; uniform sampler2D uGrime; uniform float uDust; float wDust = 0.;')
        .replace('#include <color_fragment>', `#include <color_fragment>\n${WEATHER_FRAG}`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, .92, wDust * .75);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - wDust * .55;');
    };
    m.customProgramCacheKey = () => 'rop-weather';
    return m;
  };

  /** Standard material on a baked surface. `roughness` scales the baked roughness map. */
  const surf = (name: SurfaceName, params: Extra): Std => {
    const { tile = 1, dust = 0.6, bump = 1, ...rest } = params;
    const s: Surface = lib.surfaces[name];
    const Cls = rest.clearcoat !== undefined ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const m = new Cls({
      map: s.map, normalMap: s.normalMap, roughnessMap: s.ormMap, aoMap: s.ormMap,
      normalScale: new THREE.Vector2(bump, bump), roughness: 1, metalness: 0, ...rest,
    }) as Std;
    m.userData.tile = tile;
    owned.push(m);
    return dust > 0 ? weather(m, dust) : m;
  };

  const shell = <T extends THREE.Material>(m: T): T => {
    m.userData.baseOpacity = m.opacity;
    m.userData.wasTransparent = m.transparent;
    m.userData.baseDepthWrite = m.depthWrite;
    shells.push(m);
    return m;
  };

  const paint = (hex: number, extra: Extra = {}) => surf('paint', { color: hex, tile: 0.5, bump: 0.35, ...extra });
  const steel = (extra: Extra = {}) =>
    surf('brushed', { color: 0xc9ccce, metalness: 1, tile: 0.8, bump: 0.22, dust: 0.12, ...extra });
  const frp = (hex: number, extra: Extra = {}) =>
    surf('frp', { color: hex, tile: 1.15, bump: 0.6, dust: 0.55, ...extra });
  const media = (hex: number, tile: number) => surf('grain', { color: hex, tile, dust: 0 });
  const plain = (p: THREE.MeshPhysicalMaterialParameters, keepUv = false) => {
    const Cls = p.clearcoat !== undefined || p.sheen !== undefined ? THREE.MeshPhysicalMaterial : THREE.MeshStandardMaterial;
    const m = new Cls(p) as Std;
    m.userData.keepUv = keepUv;
    owned.push(m);
    return m;
  };
  const liquid = (hex: number, opacity = 0.72) =>
    plain({ color: hex, roughness: 0.06, metalness: 0, transparent: true, opacity, depthWrite: false });

  const canvasTex = (w: number, h: number, draw: (c: CanvasRenderingContext2D) => void, srgb = true) => {
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    draw(cv.getContext('2d')!);
    const t = new THREE.CanvasTexture(cv);
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    owned.push(t);
    return t;
  };

  // Bar grating: real openings, so the floor and legs show through the catwalk deck
  const gratingTex = canvasTex(256, 256, (c) => {
    c.clearRect(0, 0, 256, 256);
    c.fillStyle = '#b9bdbf';
    for (let x = 0; x < 256; x += 32) c.fillRect(x, 0, 9, 256);
    c.fillStyle = '#9da2a5';
    for (let y = 0; y < 256; y += 128) c.fillRect(0, y, 256, 10);
    c.fillStyle = 'rgba(255,255,255,.5)';
    for (let x = 0; x < 256; x += 32) c.fillRect(x + 1, 0, 2, 256);
  });
  gratingTex.wrapS = gratingTex.wrapT = THREE.RepeatWrapping;
  const grating = plain({ map: gratingTex, alphaTest: 0.5, alphaToCoverage: true, metalness: 0.75, roughness: 0.5, side: THREE.DoubleSide });
  grating.userData.tile = 0.26;
  // Far away the bars fall below a pixel: fade to a flat half-dark tone instead of dropping out
  grating.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float gLod = log2(max(length(dFdx(vMapUv)), length(dFdy(vMapUv))) * 256.);
      float gFar = smoothstep(1., 3., gLod);
      diffuseColor.a = mix(diffuseColor.a, 1., gFar); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.17,.18,.185), gFar);`);
  };

  const gaugeFace = canvasTex(256, 256, (c) => {
    c.fillStyle = '#f7f7f2'; c.fillRect(0, 0, 256, 256);
    c.translate(128, 128);
    c.strokeStyle = '#1b1f22';
    for (let i = 0; i <= 50; i++) {
      const a = -2.35 + (i / 50) * 4.7, major = i % 10 === 0;
      c.lineWidth = major ? 4 : 1.6;
      c.beginPath(); c.moveTo(Math.sin(a) * (major ? 84 : 94), -Math.cos(a) * (major ? 84 : 94));
      c.lineTo(Math.sin(a) * 106, -Math.cos(a) * 106); c.stroke();
    }
    c.strokeStyle = '#b3261e'; c.lineWidth = 7; c.beginPath(); c.arc(0, 0, 111, 1.55 - Math.PI / 2, 2.35 - Math.PI / 2); c.stroke();
    c.fillStyle = '#1b1f22'; c.font = '600 21px Arial, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i <= 5; i++) { const a = -2.35 + (i / 5) * 4.7; c.fillText(String(i * 5), Math.sin(a) * 64, -Math.cos(a) * 64); }
    c.font = '600 17px Arial, sans-serif'; c.fillText('bar', 0, 56);
    c.rotate(0.45); c.fillStyle = '#111'; c.beginPath(); c.moveTo(-5, 26); c.lineTo(5, 26); c.lineTo(1.5, -90); c.lineTo(-1.5, -90); c.fill();
    c.beginPath(); c.arc(0, 0, 10, 0, 7); c.fill();
  });

  const bands = canvasTex(32, 256, (c) => {
    c.fillStyle = '#f3f1ea'; c.fillRect(0, 0, 32, 256);
    for (let y = 0; y < 256; y += 6) { c.fillStyle = y % 12 ? '#e6e2d6' : '#fbfaf5'; c.fillRect(0, y, 32, 3); }
  });
  const duct = canvasTex(128, 32, (c) => {
    c.fillStyle = '#a9afb2'; c.fillRect(0, 0, 128, 32);
    c.fillStyle = '#5d6467'; for (let x = 4; x < 128; x += 10) c.fillRect(x, 0, 4, 22);
  });
  duct.wrapS = THREE.RepeatWrapping; duct.repeat.set(4, 1);
  const wrap = canvasTex(512, 256, (c) => {
    c.fillStyle = '#dfe0d6'; c.fillRect(0, 0, 512, 256);
    for (let x = -256; x < 512; x += 9) {
      c.strokeStyle = x % 18 ? 'rgba(150,140,100,.20)' : 'rgba(255,255,255,.35)'; c.lineWidth = 3;
      c.beginPath(); c.moveTo(x, 256); c.lineTo(x + 256, 0); c.stroke();
    }
    c.fillStyle = 'rgba(20,84,120,.9)'; c.fillRect(0, 108, 512, 34);
    c.fillStyle = '#fff'; c.font = '700 22px Arial, sans-serif'; c.textBaseline = 'middle';
    for (let i = 0; i < 2; i++) c.fillText('8040  FLOW \u2192', 40 + i * 256, 126);
  });
  const spiral = canvasTex(512, 512, (c) => {
    c.fillStyle = '#cfd6d8'; c.fillRect(0, 0, 512, 512);
    c.translate(256, 256);
    for (const [col, off, w] of [['#4d6673', 0, 3], ['#eef1ee', 0.5, 3.4], ['#8fa7ae', 0.25, 1.6]] as const) {
      c.strokeStyle = col; c.lineWidth = w; c.beginPath();
      for (let i = 0; i <= 3000; i++) {
        const t = i / 3000, a = t * 19 * Math.PI * 2 + off * Math.PI * 2, r = 36 + t * 212;
        if (i) c.lineTo(r * Math.cos(a), r * Math.sin(a)); else c.moveTo(r * Math.cos(a), r * Math.sin(a));
      }
      c.stroke();
    }
    c.fillStyle = '#f1f1ec'; c.beginPath(); c.arc(0, 0, 36, 0, 7); c.fill();
    c.fillStyle = '#17303c'; c.beginPath(); c.arc(0, 0, 21, 0, 7); c.fill();
  });

  const hmi = document.createElement('canvas');
  hmi.width = 768; hmi.height = 480;
  const hmiCtx = hmi.getContext('2d')!;
  const hmiTex = new THREE.CanvasTexture(hmi);
  hmiTex.colorSpace = THREE.SRGBColorSpace;
  owned.push(hmiTex);

  const BLUE = 0x1d4f86, GRAPHITE = 0x3b4145;
  const glass = (hex: number, opacity: number) =>
    plain({ color: hex, roughness: 0.12, metalness: 0, transparent: true, opacity, depthWrite: false });

  const mats: Record<string, THREE.Material> = {
    structuralSteel: surf('zinc', { color: 0xaeb4b7, metalness: 0.7, tile: 0.6, bump: 0.4, dust: 0.3 }),
    skidBlue: paint(BLUE),
    skidDark: paint(0x565e63, { bump: 0.45 }),
    safetyYellow: paint(0xe0a90c),
    catwalkGrating: grating,
    ss316Polished: steel(),
    ss316Shell: shell(steel({ tile: 1.1 })),
    sleeveShell: shell(steel()),
    rawTankShell: shell(frp(0x5fa3ad)),
    mmfShell: shell(paint(0x20609c, { tile: 0.9, bump: 0.3, roughness: 0.8 })),
    acfShell: shell(paint(0x1f7f70, { tile: 0.9, bump: 0.3, roughness: 0.8 })),
    roVesselFRP: shell(frp(0xdad8ce, { bump: 0.4, tile: 0.7, dust: 0.4 })),
    permeateTankShell: shell(steel({ tile: 1.6, bump: 0.22, color: 0xd2d6d8 })),
    brineTankShell: shell(frp(0xb9795a)),
    cipTankShell: shell(plain({ color: 0xdfe9e2, roughness: 0.42, transparent: true, opacity: 0.72, depthWrite: false })),
    chemTankTranslucent: glass(0xf2f4ee, 0.38),
    motorBlue: paint(0x1f5fa8),
    motorShell: shell(paint(0x1f5fa8)),
    castIronDark: surf('cast', { color: GRAPHITE, tile: 0.4, bump: 0.5, metalness: 0.15 }),
    castIronShell: shell(surf('cast', { color: 0x27547f, tile: 0.4, bump: 0.5 })),
    valveRed: paint(0xb3261e),
    valveCyan: paint(0x1c8fa6),
    cabinetGrey: paint(0xc9cdcb),
    cabinetShell: shell(paint(0xc9cdcb, { tile: 0.7 })),
    ozonatorShell: shell(paint(0xd9dde2)),
    o2Shell: shell(paint(0xdcd8cc)),
    hmiScreen: plain({ color: 0x000000, emissive: 0xffffff, emissiveMap: hmiTex, emissiveIntensity: 0.95, roughness: 0.15 }, true),
    gaugeFace: plain({ map: gaugeFace, roughness: 0.18, metalness: 0 }, true),
    uvGlow: plain({ color: 0x9ff3ff, emissive: 0x36cbe8, emissiveIntensity: 0.8, roughness: 0.3, transparent: true, opacity: 0.92 }),
    waterRaw: liquid(0x5b9aa0, 0.66),
    waterPure: liquid(0x74cfe4, 0.6),
    waterBrine: liquid(0xc98a55, 0.66),
    mediaAnthracite: media(0x2c3034, 0.5),
    mediaSand: media(0xe3c48a, 0.32),
    mediaGarnet: media(0x9c3f35, 0.28),
    mediaGravel: media(0xa9a79f, 1.1),
    mediaCarbon: media(0x1c1e20, 0.4),
    ppCartridge: plain({ map: bands, roughness: 0.95 }, true),
    roMembraneSpiral: plain({ color: 0x7cc7ee, roughness: 0.6 }),
    lamination: surf('brushed', { color: 0x8a8f93, metalness: 0.8, tile: 0.3, dust: 0 }),
    copperWinding: plain({ color: 0xb8672f, metalness: 0.9, roughness: 0.38 }),
    quartz: glass(0xe9fbff, 0.28),
    uvLamp: plain({ color: 0xffffff, emissive: 0x8f7bff, emissiveIntensity: 2.2, roughness: 0.3 }),
    pcbGreen: plain({ color: 0x1f6b43, roughness: 0.45 }),
    ductGrey: plain({ map: duct, roughness: 0.7 }, true),
    plcModule: plain({ color: 0x3d474f, roughness: 0.6 }),
    terminalBlock: plain({ color: 0xa3a9a6, roughness: 0.6 }),
    elementWrap: plain({ map: wrap, roughness: 0.55 }, true),
    elementFace: plain({ map: spiral, roughness: 0.7 }, true),
    eldmRubber: plain({ color: 0x17191b, roughness: 0.8 }),
    sieveBed: media(0xd8cba6, 0.2),
    strainerPP: plain({ color: 0xe9e8e0, roughness: 0.5 }),
  };
  (mats.uvLamp as Std).toneMapped = true;

  return {
    mats, paint, liquid, shell, weather,
    setXRayMode(on) {
      for (const m of shells) {
        m.transparent = on || m.userData.wasTransparent;
        m.opacity = on ? 0.16 : m.userData.baseOpacity;
        m.depthWrite = on ? false : m.userData.baseDepthWrite;
        m.needsUpdate = true;
      }
    },
    updateHMIScreen(t, p) {
      const c = hmiCtx;
      c.fillStyle = '#d7dbd9'; c.fillRect(0, 0, 768, 480);
      c.fillStyle = '#22302f'; c.fillRect(0, 0, 768, 58);
      c.fillStyle = '#fff'; c.textAlign = 'left'; c.font = '600 26px Arial, sans-serif'; c.fillText('PLC-101  RO overview', 22, 38);
      c.textAlign = 'right'; c.fillStyle = t.warnings.length ? '#ffb547' : '#9fe3c4';
      c.fillText(t.warnings.length ? 'CHECK' : p.plantMode.toUpperCase(), 746, 38);
      const cards: [string, string][] = [
        ['Feed flow', `${t.feedFlow} m³/h`], ['HP pressure', `${t.hpBar} bar`], ['Permeate', `${t.permeateFlow} m³/h`],
        ['Permeate TDS', `${t.permeateTDS} ppm`], ['Recovery', `${t.recoveryPct} %`], ['Reject TDS', `${t.brineTDS} ppm`],
      ];
      c.textAlign = 'left';
      cards.forEach(([k, v], i) => {
        const x = 22 + (i % 3) * 244, y = 80 + Math.floor(i / 3) * 150;
        c.fillStyle = '#eef0ef'; c.fillRect(x, y, 230, 134);
        c.fillStyle = '#56625f'; c.font = '20px Arial, sans-serif'; c.fillText(k, x + 16, y + 36);
        c.fillStyle = '#12201e'; c.font = '600 33px Arial, sans-serif'; c.fillText(v, x + 16, y + 86);
      });
      c.fillStyle = '#eef0ef'; c.fillRect(22, 384, 718, 74);
      c.fillStyle = '#12201e'; c.font = '24px Arial, sans-serif';
      c.fillText(`Rejection ${t.saltRejectionPct} %     Power ${t.totalKW} kW     ${t.specificEnergy} kWh/m³`, 40, 430);
      hmiTex.needsUpdate = true;
    },
    dispose() { for (const o of owned) o.dispose(); },
  };
}
