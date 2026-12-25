import * as THREE from 'three';

/**
 * Surface library. Every PBR map is baked once on the GPU from a height field, so the module
 * ships no image files, needs no asset hosting in the host app, and the bake takes a few
 * milliseconds. All maps tile; `tile` in materials.ts says how many metres one tile covers.
 */

const NOISE = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform float uTexel;
uniform float uStrength;

float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x+q.y)*q.z); }
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx+q.yz)*q.zy); }
// Periodic value noise: per is the lattice period, so uv 0 and 1 match
float vn(vec2 p, vec2 per){
  vec2 i = floor(p), f = fract(p); f = f*f*f*(f*(f*6.-15.)+10.);
  float a = hash(mod(i,per)), b = hash(mod(i+vec2(1,0),per)), c = hash(mod(i+vec2(0,1),per)), d = hash(mod(i+vec2(1,1),per));
  return mix(mix(a,b,f.x), mix(c,d,f.x), f.y);
}
float fbm(vec2 uv, vec2 per, int oct){
  float s = 0., a = .5, n = 0.;
  for (int i = 0; i < oct; i++){ s += a*vn(uv*per, per); n += a; per *= 2.; a *= .5; }
  return s/n;
}
// x: distance to nearest cell point, y: distance to second, z: cell id
vec3 cells(vec2 uv, float per){
  vec2 p = uv*per, i = floor(p), f = fract(p);
  float d1 = 9., d2 = 9., id = 0.;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++){
    vec2 g = vec2(x,y), c = mod(i+g, per), o = hash2(c+7.1);
    float d = length(g+o-f);
    if (d < d1){ d2 = d1; d1 = d; id = hash(c+3.7); } else if (d < d2) d2 = d;
  }
  return vec3(d1,d2,id);
}
float sat(float x){ return clamp(x,0.,1.); }
struct Surf { vec3 albedo; float h; float rough; float ao; };
`;

const MAIN = /* glsl */ `
#ifdef OUT_ALBEDO
void main(){ outColor = vec4(surf(vUv).albedo, 1.); }
#endif
#ifdef OUT_NORMAL
void main(){
  float c = surf(vUv).h, x = surf(fract(vUv+vec2(uTexel,0.))).h, y = surf(fract(vUv+vec2(0.,uTexel))).h;
  vec3 n = normalize(vec3((c-x)*uStrength, (c-y)*uStrength, 1.));
  outColor = vec4(n*.5+.5, 1.);
}
#endif
#ifdef OUT_ORM
void main(){ Surf s = surf(vUv); outColor = vec4(s.ao, s.rough, 1., 1.); }
#endif
`;

/** Each body defines `Surf surf(vec2 uv)`. Albedo is a multiplier on material.color unless noted. */
const BODIES = {
  // Sprayed 2-pack enamel: orange peel, a few nibs, slight gloss variation
  paint: /* glsl */ `Surf surf(vec2 uv){
    float peel = fbm(uv, vec2(48.), 3);
    float broad = fbm(uv, vec2(4.), 3);
    vec3 c = cells(uv, 22.);
    float nib = smoothstep(.09, .0, c.x) * step(.86, c.z);
    float rub = smoothstep(.56,.8, fbm(uv+.37, vec2(3.,9.), 4));
    return Surf(vec3(1.), peel*.5 + nib*.5, sat(.36 + broad*.16 + rub*.2 + peel*.05), 1.);
  }`,
  // Sand-cast iron under epoxy: lumpy skin with small pits
  cast: /* glsl */ `Surf surf(vec2 uv){
    float g = fbm(uv, vec2(30.), 4), l = fbm(uv+.2, vec2(7.), 3);
    vec3 c = cells(uv, 26.);
    float pit = smoothstep(.22,.05,c.x)*step(.72,c.z);
    float h = g*.75 + l*.5 - pit*.5;
    float v = .86 + l*.22 - pit*.18;
    return Surf(vec3(v), h, sat(.52 + g*.2 + pit*.2), 1. - pit*.45);
  }`,
  // Belt-polished stainless: fine lines running around the part (along u)
  brushed: /* glsl */ `Surf surf(vec2 uv){
    float a = vn(uv*vec2(3.,420.), vec2(3.,420.)), b = vn(uv*vec2(6.,190.)+9., vec2(6.,190.)), c = vn(uv*vec2(2.,60.)+4., vec2(2.,60.));
    float m = fbm(uv, vec2(5.), 4);
    float handling = smoothstep(.58,.78, fbm(uv+.6, vec2(4.), 4));
    float line = a*.5 + b*.35 + c*.15;
    return Surf(vec3(.93 + line*.07 - handling*.04), line, sat(.2 + line*.12 + m*.1 + handling*.16), 1.);
  }`,
  // Hot-dip zinc: angular spangle, each crystal with its own tone and sheen
  zinc: /* glsl */ `Surf surf(vec2 uv){
    vec2 w = uv + (vec2(fbm(uv,vec2(9.),2), fbm(uv+.5,vec2(9.),2))-.5)*.05;
    vec3 a = cells(w, 16.), b = cells(w+.31, 37.);
    float id = mix(a.z, b.z, .35), edge = smoothstep(.0,.05,a.y-a.x);
    float m = fbm(uv, vec2(6.), 4);
    return Surf(vec3(.74 + id*.24 - (1.-edge)*.05 + (m-.5)*.12), id*.4 + m*.2 + fbm(uv,vec2(60.),2)*.15, sat(.34 + id*.22 + (m-.5)*.25), 1.);
  }`,
  // Filament-wound glass under gelcoat: crossing helical tows telegraph through the resin
  frp: /* glsl */ `Surf surf(vec2 uv){
    float wob = (fbm(uv, vec2(6.), 3)-.5)*.35;
    float d1 = uv.x*34. + uv.y*24. + wob, d2 = uv.x*34. - uv.y*24. + wob;
    float t1 = abs(fract(d1)-.5)*2., t2 = abs(fract(d2)-.5)*2.;
    // the winding pattern repeats in broad diamonds: which helix lies on top alternates
    float over = smoothstep(.4,.6, abs(fract((d1+d2)*.0588)-.5)*2.);
    float tow = mix(smoothstep(0.,.5,t1), smoothstep(0.,.5,t2), over);
    float m = fbm(uv+.3, vec2(4.), 4), peel = fbm(uv, vec2(26.), 3);
    return Surf(vec3(.945 + tow*.025 + (m-.5)*.06), tow*.22 + peel*.5, sat(.27 + (1.-tow)*.07 + m*.13), 1.);
  }`,
  // Power-floated slab under a clear epoxy coat (absolute colour)
  concrete: /* glsl */ `Surf surf(vec2 uv){
    float big = fbm(uv, vec2(3.), 5), mid = fbm(uv+.4, vec2(11.), 5), fine = fbm(uv, vec2(90.), 3);
    vec3 c = cells(uv, 60.);
    float agg = smoothstep(.25,.08,c.x)*step(.8,c.z);
    float swirl = fbm(uv + vec2(big*.12, mid*.05), vec2(4.,14.), 4);
    vec3 col = mix(vec3(.185,.198,.200), vec3(.315,.328,.326), sat(big*.8 + swirl*.45 - .22));
    col *= .93 + fine*.12; col = mix(col, col*.8, agg*.45);
    float stain = smoothstep(.6,.78, fbm(uv+.71, vec2(5.), 5));
    col *= 1. - stain*.09;
    return Surf(col, mid*.35 + fine*.3 - agg*.12, sat(.3 + swirl*.24 + stain*.18 + fine*.08), 1.);
  }`,
  // Packed granules: sand, garnet, gravel, anthracite and carbon at different tile sizes
  grain: /* glsl */ `Surf surf(vec2 uv){
    vec3 a = cells(uv, 18.), b = cells(uv+.23, 31.);
    float ha = sat(1.-a.x*1.25), hb = sat(.75-b.x*1.1);
    float h = max(ha, hb), id = ha > hb ? a.z : b.z;
    return Surf(vec3(.5 + id*.5) * (.45 + h*.65), h, .78 + id*.16, sat(.35 + h*.85));
  }`,
  // Board-marked wall: soft vertical variation, tie holes left out on purpose
  plaster: /* glsl */ `Surf surf(vec2 uv){
    float b = fbm(uv, vec2(4.,3.), 5), f = fbm(uv, vec2(70.), 3), run = fbm(uv, vec2(26.,2.), 4);
    return Surf(vec3(.86 + b*.14 - smoothstep(.55,.85,run)*.07), f*.4 + b*.3, sat(.72 + f*.14), 1.);
  }`,
};

export type SurfaceName = keyof typeof BODIES;
export interface Surface { map: THREE.Texture | null; normalMap: THREE.Texture; ormMap: THREE.Texture }

const SPEC: Record<SurfaceName, { size: number; strength: number; albedo: boolean }> = {
  paint: { size: 512, strength: 1.1, albedo: false },
  cast: { size: 512, strength: 4.2, albedo: true },
  brushed: { size: 512, strength: 1.0, albedo: true },
  zinc: { size: 512, strength: 1.2, albedo: true },
  frp: { size: 1024, strength: 2.4, albedo: true },
  concrete: { size: 1024, strength: 2.2, albedo: true },
  grain: { size: 512, strength: 7.0, albedo: true },
  plaster: { size: 512, strength: 2.4, albedo: true },
};

export class SurfaceLibrary {
  readonly surfaces = {} as Record<SurfaceName, Surface>;
  /** Soft tiling noise used for world-space dust and wear, breaks up tiling everywhere */
  grime!: THREE.Texture;
  private targets: { rt: THREE.WebGLRenderTarget; mat: THREE.ShaderMaterial }[] = [];
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  constructor(private renderer: THREE.WebGLRenderer, scale = 1) {
    const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    for (const name of Object.keys(BODIES) as SurfaceName[]) {
      const s = SPEC[name];
      const size = Math.max(256, s.size * scale);
      this.surfaces[name] = {
        map: s.albedo ? this.add(BODIES[name], 'OUT_ALBEDO', size, 0, aniso, true) : null,
        normalMap: this.add(BODIES[name], 'OUT_NORMAL', size, s.strength * (size / 512) * 1.6, aniso),
        ormMap: this.add(BODIES[name], 'OUT_ORM', size, 0, aniso),
      };
    }
    this.grime = this.add(
      `Surf surf(vec2 uv){ return Surf(vec3(fbm(uv,vec2(4.),6), smoothstep(.35,.75,fbm(uv+.4,vec2(9.),5)), fbm(uv,vec2(3.,40.),4)), 0., 0., 0.); }`,
      'OUT_ALBEDO', 512, 0, 4,
    );
    this.bake();
  }

  private add(body: string, out: string, size: number, strength: number, aniso: number, srgb = false) {
    const rt = new THREE.WebGLRenderTarget(size, size, {
      depthBuffer: false, generateMipmaps: true, anisotropy: aniso,
      minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
      wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping,
      colorSpace: srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace,
    });
    const mat = new THREE.ShaderMaterial({
      glslVersion: THREE.GLSL3,
      defines: { [out]: 1 },
      uniforms: { uTexel: { value: 1 / size }, uStrength: { value: strength } },
      vertexShader: 'out vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
      fragmentShader: NOISE + body + MAIN,
      depthTest: false, depthWrite: false, toneMapped: false,
    });
    this.targets.push({ rt, mat });
    return rt.texture;
  }

  /** Also called after a lost WebGL context comes back: render targets do not survive one. */
  bake() {
    const prev = this.renderer.getRenderTarget();
    for (const t of this.targets) {
      this.quad.material = t.mat;
      this.renderer.setRenderTarget(t.rt);
      this.renderer.render(this.quad, this.cam);
    }
    this.renderer.setRenderTarget(prev);
  }

  dispose() {
    for (const t of this.targets) { t.rt.dispose(); t.mat.dispose(); }
    this.quad.geometry.dispose();
  }
}
