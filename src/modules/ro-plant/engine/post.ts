import * as THREE from 'three';

/**
 * Small HDR pipeline: MSAA scene render, half-resolution ambient occlusion rebuilt from depth,
 * then one composite that tone-maps. Written here because three r188 dropped its AO pass for
 * WebGLRenderer and the packaged alternative caps the three version a host app may use.
 */

const VERT = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';

const COMMON = /* glsl */ `
varying vec2 vUv;
uniform sampler2D tDepth; uniform mat4 uInvProj; uniform vec2 uRes;
vec3 viewAt(vec2 uv){ float d = texture2D(tDepth, uv).x; vec4 p = uInvProj * vec4(vec3(uv, d) * 2. - 1., 1.); return p.xyz / p.w; }
`;

const AO = /* glsl */ `
${COMMON}
uniform float uFocal, uRadius;
void main(){
  float d0 = texture2D(tDepth, vUv).x;
  if (d0 > .99999) { gl_FragColor = vec4(1., 1., 0., 1.); return; }
  vec3 P = viewAt(vUv);
  vec2 e = 1. / uRes;
  vec3 r = viewAt(vUv + vec2(e.x,0.)) - P, l = P - viewAt(vUv - vec2(e.x,0.));
  vec3 t = viewAt(vUv + vec2(0.,e.y)) - P, b = P - viewAt(vUv - vec2(0.,e.y));
  vec3 N = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
  float z = -P.z, rad = min(uRadius * uFocal / z, .12);
  float a0 = 6.2831853 * fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))));
  float s = 0.;
  const int NS = 16;
  for (int i = 0; i < NS; i++){
    float k = (float(i) + .5) / float(NS), a = a0 + k * 6.2831853 * 5.;
    vec2 o = vec2(cos(a), sin(a) * uRes.x / uRes.y) * rad * k;
    vec3 v = viewAt(vUv + o) - P;
    float vv = dot(v, v), vn = dot(v, N) - .004 - z * .0009;
    float f = max(uRadius * uRadius - vv, 0.) / (uRadius * uRadius);
    s += f * f * max(vn, 0.) / (sqrt(vv) + .02);
  }
  gl_FragColor = vec4(clamp(1. - s * 2.6 / float(NS), 0., 1.), z / 256., 0., 1.);
}`;

const BLUR = /* glsl */ `
varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uDir;
void main(){
  vec2 c = texture2D(tAO, vUv).xy; float s = c.x, w = 1.;
  for (int i = -4; i <= 4; i++){ if (i == 0) continue;
    vec2 q = texture2D(tAO, vUv + uDir * float(i)).xy;
    float k = exp(-float(i*i) * .09) * exp(-abs(q.y - c.y) * 256. * 5. / (1. + c.y * 40.));
    s += q.x * k; w += k; }
  gl_FragColor = vec4(s / w, c.y, 0., 1.);
}`;

const COMPOSITE = /* glsl */ `
varying vec2 vUv; uniform sampler2D tColor, tAO; uniform float uAO, uVignette;
float h(vec2 p){ return fract(52.9829189 * fract(dot(p, vec2(.06711056, .00583715)))); }
void main(){
  vec3 c = texture2D(tColor, vUv).rgb;
  float ao = mix(1., texture2D(tAO, vUv).x, uAO);
  c *= mix(vec3(ao), pow(vec3(ao), vec3(.92, .97, 1.02)), .6);
  vec2 q = vUv - .5; c *= 1. - uVignette * smoothstep(.25, .85, dot(q,q) * 2.);
  gl_FragColor = vec4(c, 1.);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  gl_FragColor.rgb += (h(gl_FragCoord.xy) - .5) / 255.;
}`;

export class PostPipeline {
  aoEnabled = true;
  private scenePass: THREE.WebGLRenderTarget;
  private a: THREE.WebGLRenderTarget;
  private b: THREE.WebGLRenderTarget;
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private aoMat: THREE.ShaderMaterial;
  private blurMat: THREE.ShaderMaterial;
  private outMat: THREE.ShaderMaterial;

  constructor(private renderer: THREE.WebGLRenderer, samples: number) {
    this.scenePass = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    this.scenePass.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    const small = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter };
    this.a = new THREE.WebGLRenderTarget(4, 4, small);
    this.b = new THREE.WebGLRenderTarget(4, 4, small);
    const base = { vertexShader: VERT, depthTest: false, depthWrite: false };
    this.aoMat = new THREE.ShaderMaterial({ ...base, fragmentShader: AO, toneMapped: false, uniforms: { tDepth: { value: this.scenePass.depthTexture }, uInvProj: { value: new THREE.Matrix4() }, uRes: { value: new THREE.Vector2() }, uFocal: { value: 1 }, uRadius: { value: 0.55 } } });
    this.blurMat = new THREE.ShaderMaterial({ ...base, fragmentShader: BLUR, toneMapped: false, uniforms: { tAO: { value: null }, uDir: { value: new THREE.Vector2() } } });
    this.outMat = new THREE.ShaderMaterial({ ...base, fragmentShader: COMPOSITE, uniforms: { tColor: { value: this.scenePass.texture }, tAO: { value: this.a.texture }, uAO: { value: 1 }, uVignette: { value: 0.16 } } });
    this.quad.frustumCulled = false;
  }

  setSize(w: number, h: number) {
    this.scenePass.setSize(w, h);
    const hw = Math.max(1, w >> 1), hh = Math.max(1, h >> 1);
    this.a.setSize(hw, hh); this.b.setSize(hw, hh);
    this.aoMat.uniforms.uRes.value.set(hw, hh);
  }

  private draw(mat: THREE.Material, target: THREE.WebGLRenderTarget | null) {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.renderer.render(this.quad, this.cam);
  }

  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera) {
    const r = this.renderer;
    r.setRenderTarget(this.scenePass);
    r.render(scene, camera);
    if (this.aoEnabled) {
      const u = this.aoMat.uniforms;
      u.uInvProj.value.copy(camera.projectionMatrixInverse);
      u.uFocal.value = camera.projectionMatrix.elements[0] / 2;
      this.draw(this.aoMat, this.a);
      this.blurMat.uniforms.tAO.value = this.a.texture;
      this.blurMat.uniforms.uDir.value.set(1 / this.a.width, 0);
      this.draw(this.blurMat, this.b);
      this.blurMat.uniforms.tAO.value = this.b.texture;
      this.blurMat.uniforms.uDir.value.set(0, 1 / this.a.height);
      this.draw(this.blurMat, this.a);
    }
    this.outMat.uniforms.uAO.value = this.aoEnabled ? 1 : 0;
    this.draw(this.outMat, null);
  }

  dispose() {
    this.scenePass.depthTexture?.dispose();
    for (const t of [this.scenePass, this.a, this.b]) t.dispose();
    for (const m of [this.aoMat, this.blurMat, this.outMat]) m.dispose();
    this.quad.geometry.dispose();
  }
}
