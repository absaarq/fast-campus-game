// Everything that happens to the picture after the 3D scene is drawn:
//   scene -> half-size: sun shafts + soft contact shadows -> small sizes: bloom -> one final pass -> edge smoothing
// Only three steps run at full size. That is what keeps it fast on a laptop.
import * as THREE from "three";
import { FullScreenQuad } from "three/addons/postprocessing/Pass.js";
import { FXAAShader } from "three/addons/shaders/FXAAShader.js";
import { SUN_COLOR, SUN_DIR } from "./campus.ts";
import type { Quality } from "./quality.ts";

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;
const BLOOM_SIZES = 5;

const material = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines: Record<string, number> = {}) =>
  new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });

/**
 * Volumetric light: walk from the camera towards each pixel and ask the sun's shadow map at every
 * step "is this bit of air in sunlight?". Lit air glows, shaded air does not, and shafts appear.
 * The alpha channel holds ambient occlusion: how boxed-in each surface is, so corners get darker.
 */
const AIR = /* glsl */ `
  uniform sampler2D tDepth;
  uniform highp sampler2DShadow tShadow;
  uniform mat4 shadowMatrix, unproject, view, proj;
  uniform vec3 eye, sunDir, sunColor;
  uniform vec2 texel;
  varying vec2 vUv;
  vec3 worldAt(vec2 uv) {
    // This pass is half size, so its pixel centres fall between depth pixels: snap to one, or flat walls get stripes.
    ivec2 size = textureSize(tDepth, 0);
    ivec2 at = clamp(ivec2(uv * vec2(size) + 0.01), ivec2(0), size - 1);
    vec4 p = unproject * vec4(vec3((vec2(at) + 0.5) / vec2(size), texelFetch(tDepth, at, 0).r) * 2.0 - 1.0, 1.0);
    return p.xyz / p.w;
  }
  void main() {
    vec3 here = worldAt(vUv);
    vec3 ray = here - eye;
    float far = length(ray);
    ray /= far;
    float jitter = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));

    float dist = min(far, 110.0);
    float stride = dist / float(STEPS);
    float lit = 0.0;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = eye + ray * (float(i) + jitter) * stride;
      vec3 s = (shadowMatrix * vec4(p, 1.0)).xyz;
      bool covered = all(greaterThan(s, vec3(0.0))) && all(lessThan(s, vec3(1.0)));
      lit += (covered ? texture(tShadow, vec3(s.xy, s.z - 0.001)) : 1.0) * exp(-max(p.y, 0.0) / 14.0) * stride;
    }
    float g = 0.72;
    float phase = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * dot(ray, sunDir), 1.5) * 0.08;
    vec3 glow = sunColor * lit * (min(phase, 0.32) + 0.025) * 0.0036;

    float ao = 1.0;
    if (far < 90.0) {
      vec3 dx = worldAt(vUv + vec2(texel.x, 0.0)) - here, dx2 = here - worldAt(vUv - vec2(texel.x, 0.0));
      vec3 dy = worldAt(vUv + vec2(0.0, texel.y)) - here, dy2 = here - worldAt(vUv - vec2(0.0, texel.y));
      vec3 n = normalize(cross(dot(dx, dx) < dot(dx2, dx2) ? dx : dx2, dot(dy, dy) < dot(dy2, dy2) ? dy : dy2));
      float radius = 0.9;
      vec2 size = radius * vec2(proj[0][0], proj[1][1]) * 0.5 / max(0.5, -(view * vec4(here, 1.0)).z);
      size = min(size, vec2(0.12));
      float shut = 0.0;
      for (int i = 0; i < 9; i++) {
        float a = (float(i) + jitter) * 2.399963;
        float r = sqrt((float(i) + 0.5) / 9.0);
        vec3 v = worldAt(vUv + vec2(cos(a), sin(a)) * r * size) - here;
        float d = length(v);
        shut += max(0.0, dot(v, n) / (d + 0.01) - 0.1) * smoothstep(radius * 2.0, radius * 0.5, d);
      }
      ao = mix(clamp(1.0 - shut * 0.22, 0.25, 1.0), 1.0, smoothstep(50.0, 90.0, far));
    }
    gl_FragColor = vec4(glow, ao);
  }`;

/** Bloom keeps only what is much brighter than white, then blurs it by shrinking and growing the picture. */
const DOWN = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 texel;
  uniform float threshold;
  varying vec2 vUv;
  vec3 at(float x, float y) {
    vec3 c = texture2D(tSrc, vUv + vec2(x, y) * texel).rgb;
    // One broken pixel would spread into a black patch here.
    if (!(c.r + c.g + c.b < 1e6)) return vec3(0.0);
    c = min(c, vec3(6.0)); // or the sky around the sun washes out everything near it
    float peak = max(c.r, max(c.g, c.b));
    return c * max(0.0, peak - threshold) / max(peak, 0.0001);
  }
  void main() {
    gl_FragColor = vec4(at(0.0, 0.0) * 0.5 + (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0)) * 0.125, 1.0);
  }`;
const UP = /* glsl */ `
  uniform sampler2D tSrc;
  uniform vec2 texel;
  varying vec2 vUv;
  vec3 at(float x, float y) { return texture2D(tSrc, vUv + vec2(x, y) * texel).rgb; }
  void main() {
    gl_FragColor = vec4((at(-2.0, 0.0) + at(2.0, 0.0) + at(0.0, -2.0) + at(0.0, 2.0)
      + 2.0 * (at(-1.0, -1.0) + at(1.0, -1.0) + at(-1.0, 1.0) + at(1.0, 1.0))) / 12.0, 1.0);
  }`;

/** Puts it all together, tone maps, then grades: cool shadows, warm highlights, more contrast, darker corners. */
const FINAL = /* glsl */ `
  uniform sampler2D tScene, tDepth, tAir, tBloom;
  uniform vec2 airTexel;
  uniform float hurt, exposure, night;
  varying vec2 vUv;
  vec3 aces(vec3 c) { return clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0.0, 1.0); }
  void main() {
    vec3 c = texture2D(tScene, vUv).rgb;
    float depth = texture2D(tDepth, vUv).r;
    #if AIR_ON
      // The sky around the sun is so bright that its bloom would white out the screen, so squeeze it.
      if (depth == 1.0) {
        float m = max(c.r, max(c.g, c.b));
        c *= m > 1.0 ? 0.62 * pow(m, -0.74) : 1.0 / (1.0 + 0.62 * m);
      }
      vec4 air = vec4(0.0);
      for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++) air += texture2D(tAir, vUv + vec2(x, y) * 2.6 * airTexel);
      air /= 9.0;
      c = c * (depth == 1.0 ? 1.0 : air.a) + air.rgb;
    #endif
    #if BLOOM_ON
      c += texture2D(tBloom, vUv).rgb * 0.16;
    #endif
    c = pow(aces(c * exposure), vec3(1.0 / 2.2));
    float luma = dot(c, vec3(0.2126, 0.7152, 0.0722));
    // Night eyes: colours fade and turn blue in the dark, but not where a torch shines.
    c = mix(c, vec3(luma) * vec3(0.72, 0.86, 1.25), night * 0.55 * (1.0 - smoothstep(0.05, 0.35, luma)));
    c += mix(vec3(-0.012, 0.004, 0.022), vec3(0.022, 0.007, -0.020), smoothstep(0.1, 0.8, luma));
    c = mix(vec3(luma), c, 1.06);
    float edge = dot(vUv - 0.5, vUv - 0.5);
    c *= 1.0 - edge * 0.5;
    c = mix(c, vec3(0.75, 0.06, 0.05), hurt * smoothstep(0.1, 0.5, edge));
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Effects {
  camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private sun: THREE.DirectionalLight;
  private quad = new FullScreenQuad();
  private main = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType });
  private flat = new THREE.WebGLRenderTarget(1, 1, { depthBuffer: false });
  private air = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  private down = Array.from({ length: BLOOM_SIZES }, () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false }));
  private airMat = material(AIR, {
    tDepth: { value: null }, tShadow: { value: null }, shadowMatrix: { value: null }, unproject: { value: new THREE.Matrix4() },
    view: { value: null }, proj: { value: null }, eye: { value: null }, sunDir: { value: SUN_DIR }, sunColor: { value: SUN_COLOR },
    texel: { value: new THREE.Vector2() },
  });
  private downMat = material(DOWN, { tSrc: { value: null }, texel: { value: new THREE.Vector2() }, threshold: { value: 0 } });
  private upMat = material(UP, { tSrc: { value: null }, texel: { value: new THREE.Vector2() } });
  private finalMat = material(FINAL, {
    tScene: { value: null }, tDepth: { value: null }, tAir: { value: null }, tBloom: { value: null },
    airTexel: { value: new THREE.Vector2() }, hurt: { value: 0 }, exposure: { value: 0.72 }, night: { value: 0 },
  });
  private smoothMat = material(FXAAShader.fragmentShader, { tDiffuse: { value: null }, resolution: { value: new THREE.Vector2() } });
  private frame = false;
  private quality: Quality;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.PerspectiveCamera, sun: THREE.DirectionalLight, q: Quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.sun = sun;
    this.quality = q;
    this.main.depthTexture = new THREE.DepthTexture(1, 1, THREE.UnsignedIntType);
    this.upMat.blending = THREE.AdditiveBlending;
    this.smoothMat.vertexShader = FXAAShader.vertexShader;
  }

  /** scale below 1 draws fewer pixels: the automatic answer to a slow frame rate. */
  apply(q: Quality, scale = 1): void {
    this.quality = q;
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, q.pixelRatio) * scale);
    this.renderer.setSize(innerWidth, innerHeight, false);
    const { x: w, y: h } = this.renderer.getDrawingBufferSize(new THREE.Vector2());
    this.main.setSize(w, h);
    this.flat.setSize(w, h);
    this.air.setSize(Math.ceil(w / 2), Math.ceil(h / 2));
    this.down.forEach((t, i) => t.setSize(Math.max(1, w >> (i + 1)), Math.max(1, h >> (i + 1))));
    this.airMat.uniforms.texel!.value.set(1 / w, 1 / h);
    this.finalMat.uniforms.airTexel!.value.set(1 / w, 1 / h);
    this.smoothMat.uniforms.resolution!.value.set(1 / w, 1 / h);
    // Building the shaders again takes a moment, so only when something in them changes.
    const define = (m: THREE.ShaderMaterial, name: string, value: number) => {
      if (m.defines[name] === value) return;
      m.defines[name] = value;
      m.needsUpdate = true;
    };
    define(this.airMat, "STEPS", Math.max(1, q.lightSteps));
    define(this.finalMat, "AIR_ON", q.lightSteps ? 1 : 0);
    define(this.finalMat, "BLOOM_ON", q.bloom ? 1 : 0);
    const shadow = this.sun.shadow;
    if (shadow.mapSize.x !== q.shadowSize) {
      shadow.mapSize.setScalar(q.shadowSize);
      shadow.map?.dispose();
      shadow.map = null;
      shadow.needsUpdate = true;
    }
  }

  setNight(on: boolean): void {
    this.finalMat.uniforms.night!.value = on ? 1 : 0;
    this.finalMat.uniforms.exposure!.value = on ? 1.5 : 0.72;
    this.airMat.uniforms.sunColor!.value = on ? new THREE.Color("#1a2a4a") : SUN_COLOR;
  }

  private pass(mat: THREE.ShaderMaterial, target: THREE.WebGLRenderTarget | null): void {
    this.quad.material = mat;
    this.renderer.setRenderTarget(target);
    this.quad.render(this.renderer);
  }

  render(hurt: number): void {
    const r = this.renderer;
    const auto = r.autoClear;
    // The sun does not move, so redrawing its shadows every second frame is enough.
    this.sun.shadow.autoUpdate = false;
    if ((this.frame = !this.frame)) this.sun.shadow.needsUpdate = true;
    this.scene.userData.shadowTurn = this.frame;
    r.setRenderTarget(this.main);
    r.render(this.scene, this.camera);
    r.autoClear = false;

    if (this.quality.lightSteps) {
      const u = this.airMat.uniforms;
      u.tDepth!.value = this.main.depthTexture;
      u.tShadow!.value = this.sun.shadow.map?.depthTexture ?? null;
      u.shadowMatrix!.value = this.sun.shadow.matrix;
      u.unproject!.value.multiplyMatrices(this.camera.matrixWorld, this.camera.projectionMatrixInverse);
      u.view!.value = this.camera.matrixWorldInverse;
      u.proj!.value = this.camera.projectionMatrix;
      u.eye!.value = this.camera.position;
      this.pass(this.airMat, this.air);
    }
    if (this.quality.bloom) {
      const d = this.downMat.uniforms;
      this.down.forEach((target, i) => {
        const src = i ? this.down[i - 1]! : this.main;
        d.tSrc!.value = src.texture;
        d.texel!.value.set(1 / src.width, 1 / src.height);
        d.threshold!.value = i ? 0 : 2.6;
        this.pass(this.downMat, target);
      });
      // Growing back: each size is added on top of the next larger one.
      for (let i = BLOOM_SIZES - 1; i > 0; i--) {
        const src = this.down[i]!;
        this.upMat.uniforms.tSrc!.value = src.texture;
        this.upMat.uniforms.texel!.value.set(1 / src.width, 1 / src.height);
        this.pass(this.upMat, this.down[i - 1]!);
      }
    }
    const f = this.finalMat.uniforms;
    f.tScene!.value = this.main.texture;
    f.tDepth!.value = this.main.depthTexture;
    f.tAir!.value = this.air.texture;
    f.tBloom!.value = this.down[0]!.texture;
    f.hurt!.value = hurt;
    this.pass(this.finalMat, this.flat);
    this.smoothMat.uniforms.tDiffuse!.value = this.flat.texture;
    this.pass(this.smoothMat, null);
    r.autoClear = auto;
  }
}
