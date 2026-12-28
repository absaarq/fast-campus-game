// Planar reflections: the scene is drawn a second time, upside down, into a small picture that lies on the surface.
// That is a real mirror, but it costs a second drawing, so only one surface at a time gets it, and only up close.
import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

const VERT = /* glsl */ `
  uniform mat4 textureMatrix;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    vUv = textureMatrix * vec4(position, 1.0);
    vWorld = (modelMatrix * vec4(position, 1.0)).xyz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }`;
const WATER = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec3 color, sunDir;
  uniform float time, light;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    // Three sets of little waves, added up, give the slope of the surface.
    vec2 p = vWorld.xz;
    vec2 slope = vec2(cos(p.x * 5.1 + time * 1.9) + cos((p.x + p.y) * 8.3 - time * 2.7) * 0.6, cos(p.y * 5.7 - time * 1.6) + cos((p.y - p.x) * 9.1 + time * 2.3) * 0.6) * 0.035;
    vec3 n = normalize(vec3(-slope.x, 1.0, -slope.y));
    vec3 toEye = normalize(cameraPosition - vWorld);
    vec3 seen = texture2D(tDiffuse, vUv.xy / vUv.w + slope * 0.35).rgb;
    seen /= 1.0 + 0.55 * max(seen.r, max(seen.g, seen.b)); // the bright sky would turn the whole pool white
    float shine = 0.1 + 0.9 * pow(1.0 - max(0.0, dot(n, toEye)), 3.0);
    float glint = pow(max(0.0, dot(reflect(-toEye, n), sunDir)), 700.0);
    gl_FragColor = vec4(mix(color * light, seen, shine) + glint * 5.0 * light, 1.0);
  }`;
const TILES = /* glsl */ `
  uniform sampler2D tDiffuse;
  uniform vec3 color;
  varying vec4 vUv;
  varying vec3 vWorld;
  void main() {
    vec2 uv = vUv.xy / vUv.w;
    vec3 toEye = normalize(cameraPosition - vWorld);
    // Polished, not perfect: blur it a little, more up and down than sideways.
    vec3 seen = vec3(0.0);
    for (int i = -2; i <= 2; i++) seen += texture2D(tDiffuse, uv + vec2(0.0012, 0.006) * float(i)).rgb * 0.2;
    gl_FragColor = vec4(seen, 0.1 + 0.5 * pow(1.0 - max(0.0, toEye.y), 4.0));
  }`;

type Area = { x: number; y: number; z: number; w: number; d: number };

export class Mirrors {
  /** Set by the graphics level. */
  on = true;
  private water: Reflector;
  private floor: Reflector;
  private pools: Area[];
  private floors: Area[];
  private plain: THREE.Mesh[];

  /** plain: the simple water that is shown from far away. hide: what the mirror leaves out, to save time. */
  constructor(scene: THREE.Scene, pools: Area[], shape: THREE.BufferGeometry, plain: THREE.Mesh[], floors: Area[], sunDir: THREE.Vector3, hide: THREE.Object3D[]) {
    this.pools = pools;
    this.floors = floors;
    this.plain = plain;
    let drawn: Reflector | null = null;
    const make = (g: THREE.BufferGeometry, fragmentShader: string, color: string, extra: Record<string, THREE.IUniform>): Reflector => {
      const r = new Reflector(g, {
        textureWidth: 512, textureHeight: 512, multisample: 0, clipBias: 0.003, color,
        shader: { name: "Mirror", uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, ...extra }, vertexShader: VERT, fragmentShader },
      });
      r.rotation.x = -Math.PI / 2;
      r.visible = false;
      const draw = r.onBeforeRender;
      r.onBeforeRender = (...args) => {
        // Shadows and mirrors take turns. The skipped frame reuses the last picture, which nobody can see.
        if (scene.userData.shadowTurn && drawn === r) return;
        drawn = r;
        const shown = hide.map((o) => o.visible);
        for (const o of hide) o.visible = false;
        draw.apply(r, args);
        hide.forEach((o, i) => { o.visible = shown[i]!; });
      };
      scene.add(r);
      return r;
    };
    this.water = make(shape, WATER, "#1c6f8c", { time: { value: 0 }, light: { value: 1 }, sunDir: { value: sunDir } });
    this.floor = make(new THREE.PlaneGeometry(1, 1), TILES, "#ffffff", {});
    const m = this.floor.material as THREE.ShaderMaterial;
    m.transparent = true;
    m.depthWrite = false;
  }

  setNight(on: boolean): void {
    (this.water.material as THREE.ShaderMaterial).uniforms.light!.value = on ? 0.03 : 1;
  }

  update(time: number, focus: THREE.Vector3): void {
    const lie = (r: Reflector, a: Area | undefined) => {
      r.visible = !!a;
      if (a) r.position.set(a.x, a.y, a.z);
    };
    const inside = this.on ? this.floors.find((f) => Math.abs(focus.x - f.x) < f.w / 2 && Math.abs(focus.z - f.z) < f.d / 2 && focus.y > f.y - 0.5 && focus.y < f.y + 3.5) : undefined;
    lie(this.floor, inside);
    if (inside) this.floor.scale.set(inside.w, inside.d, 1);
    const pool = this.on && !inside ? this.pools.findIndex((p) => Math.hypot(focus.x - p.x, focus.z - p.z) < 32) : -1;
    lie(this.water, this.pools[pool]);
    if (pool >= 0) this.water.scale.set(this.pools[pool]!.w, this.pools[pool]!.d, 1);
    this.plain.forEach((p, i) => { p.visible = i !== pool; });
    (this.water.material as THREE.ShaderMaterial).uniforms.time!.value = time;
  }
}

/** Water falling from one bowl to the next: see-through sheets with streaks running down. */
export function fallingWater(rings: Array<{ x: number; z: number; from: number; to: number; r0: number; r1: number }>): { mesh: THREE.Mesh[]; time: THREE.IUniform; light: THREE.IUniform } {
  const time = { value: 0 };
  const light = { value: 1 };
  const mat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { time, light },
    vertexShader: "varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: /* glsl */ `
      uniform float time, light;
      varying vec2 vUv;
      float hash(float n) { return fract(sin(n * 91.7) * 4375.5); }
      void main() {
        float lane = floor(vUv.x * 70.0);
        float run = fract(vUv.y * (0.8 + hash(lane) * 0.5) + time * (1.4 + hash(lane + 7.0)) + hash(lane + 3.0));
        float streak = smoothstep(0.0, 0.35, run) * smoothstep(1.0, 0.5, run) * step(0.25, hash(lane + 11.0));
        gl_FragColor = vec4(vec3(0.75, 0.93, 1.0) * light, 0.06 + streak * 0.4);
      }`,
  });
  const mesh = rings.map(({ x, z, from, to, r0, r1 }) => {
    const curve = Array.from({ length: 7 }, (_, i) => new THREE.Vector2(r0 + (r1 - r0) * Math.sqrt(i / 6), from + (to - from) * (i / 6)));
    const m = new THREE.Mesh(new THREE.LatheGeometry(curve, 28), mat);
    m.position.set(x, 0, z);
    return m;
  });
  return { mesh, time, light };
}
