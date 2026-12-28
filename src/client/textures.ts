// PBR texture sets: colour, normal (bumps) and roughness (shininess). The big surfaces are photo scans
// (sources in public/assets/CREDITS.md); clay and floor tiles are painted by code.
import * as THREE from "three";
import { seededRandom } from "../shared/layout.ts";
import { again } from "./again.ts";

const SIZE = 512;
type RGB = [number, number, number];

/** Smooth random noise that wraps at the edges, between 0 and 1. */
function noise(cells: number, seed: number, octaves = 1): (u: number, v: number) => number {
  const layers = Array.from({ length: octaves }, (_, o) => {
    const n = cells << o;
    const rnd = seededRandom(seed + o * 101);
    return { n, grid: Float32Array.from({ length: n * n }, rnd) };
  });
  return (u, v) => {
    let sum = 0;
    let weight = 0.5;
    let total = 0;
    for (const { n, grid } of layers) {
      const x = u * n;
      const y = v * n;
      const x0 = Math.floor(x);
      const y0 = Math.floor(y);
      const fx = x - x0;
      const fy = y - y0;
      const sx = fx * fx * (3 - 2 * fx);
      const sy = fy * fy * (3 - 2 * fy);
      const g = (i: number, j: number) => grid[((j % n) * n + (i % n))]!;
      const a = g(x0, y0) + (g(x0 + 1, y0) - g(x0, y0)) * sx;
      const b = g(x0, y0 + 1) + (g(x0 + 1, y0 + 1) - g(x0, y0 + 1)) * sx;
      sum += (a + (b - a) * sy) * weight;
      total += weight;
      weight *= 0.5;
    }
    return sum / total;
  };
}

const mix = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

interface Recipe {
  /** Size of one tile in metres. */
  tile: number;
  bump: number;
  height: (u: number, v: number) => number;
  color: (h: number, u: number, v: number) => RGB;
  rough: (h: number) => number;
}

function paint(r: Recipe): { map: THREE.Texture; normalMap: THREE.Texture; roughnessMap: THREE.Texture } {
  const h = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) h[y * SIZE + x] = r.height(x / SIZE, y / SIZE);
  const color = new Uint8Array(SIZE * SIZE * 4);
  const normal = new Uint8Array(SIZE * SIZE * 4);
  const rough = new Uint8Array(SIZE * SIZE * 4);
  const at = (x: number, y: number) => h[((y + SIZE) % SIZE) * SIZE + ((x + SIZE) % SIZE)]!;
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const i = (y * SIZE + x) * 4;
      const here = at(x, y);
      const c = r.color(here, x / SIZE, y / SIZE);
      const nx = (at(x - 1, y) - at(x + 1, y)) * r.bump;
      const ny = (at(x, y - 1) - at(x, y + 1)) * r.bump;
      const len = Math.hypot(nx, ny, 1);
      color.set([c[0], c[1], c[2], 255], i);
      normal.set([(nx / len) * 127 + 128, (ny / len) * 127 + 128, (1 / len) * 127 + 128, 255], i);
      const g = r.rough(here) * 255;
      rough.set([g, g, g, 255], i);
    }
  }
  const wrap = (data: Uint8Array<ArrayBuffer>, srgb: boolean) => {
    const t = new THREE.DataTexture(data, SIZE, SIZE);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.needsUpdate = true;
    return t;
  };
  return { map: wrap(color, true), normalMap: wrap(normal, false), roughnessMap: wrap(rough, false) };
}

/** Smooth random values between 0 and 1, for shaders. */
export const NOISE = /* glsl */ `
  float hash2(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise2(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash2(i), hash2(i + vec2(1.0, 0.0)), f.x), mix(hash2(i + vec2(0.0, 1.0)), hash2(i + vec2(1.0, 1.0)), f.x), f.y);
  }`;

/** Rain and dust on outside walls: streaks running down from every ledge, and mud splashed up from the ground. */
const WEATHER = /* glsl */ `
  {
    float along = vWorld.x + vWorld.z;
    float streak = noise2(vec2(along * 3.1, vWorld.y * 0.22)) * noise2(vec2(along * 0.6, 7.0));
    float under = fract((vWorld.y - 0.12) * 0.25);
    float dirt = smoothstep(0.12, 0.5, streak) * mix(0.25, 1.0, under * under) * step(0.4, vWorld.y) * vUpright;
    float mud = smoothstep(0.9, 0.0, vWorld.y - 0.35 * noise2(vec2(along * 1.7, 3.0)));
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.52, 0.47, 0.40), dirt * 0.8);
    diffuseColor.rgb *= mix(vec3(1.0), vec3(0.58, 0.48, 0.37), mud * 0.8);
  }`;
/** Lawns are never one green: dry patches and lush ones. */
export const PATCHES = /* glsl */ `
  vec3 patches(vec2 at) {
    float dry = smoothstep(0.42, 0.8, noise2(at * 0.09) * 0.65 + noise2(at * 0.55) * 0.35);
    return mix(vec3(0.86, 1.02, 0.66), vec3(1.20, 1.09, 0.74), dry);
  }`;

/**
 * Planar mapping: the texture is projected straight onto each face from world space, so one tile
 * is the same number of metres on a door frame and on a cricket ground, with no stretching.
 */
function planar(mat: THREE.MeshStandardMaterial, tile: number, variation: number, extra: "" | "weather" | "patches"): void {
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = `varying vec3 vWorld; varying float vUpright;\n${shader.vertexShader}`.replace("#include <uv_vertex>", /* glsl */ `
      #include <uv_vertex>
      {
        vec4 wp = vec4(position, 1.0);
        vec3 wn = normal;
        #ifdef USE_INSTANCING
          wp = instanceMatrix * wp;
          wn = mat3(instanceMatrix) * wn;
        #endif
        wp = modelMatrix * wp;
        vWorld = wp.xyz;
        wn = abs(mat3(modelMatrix) * wn);
        vUpright = wn.y > wn.x && wn.y > wn.z ? 0.0 : 1.0;
        vec2 p = (wn.y > wn.x && wn.y > wn.z) ? wp.xz : (wn.x > wn.z ? wp.zy : wp.xy);
        p /= ${tile.toFixed(2)};
        vMapUv = p;
        vNormalMapUv = p;
        vRoughnessMapUv = p;
      }`);
    // A second, much larger sample of the same texture hides the repeating pattern.
    shader.fragmentShader = `varying vec3 vWorld; varying float vUpright;\n${extra ? NOISE : ""}${extra === "patches" ? PATCHES : ""}\n${shader.fragmentShader}`.replace("#include <map_fragment>", /* glsl */ `
      #include <map_fragment>
      {
        float big = dot(texture2D(map, vMapUv * 0.071).rgb, vec3(0.333));
        float small = dot(textureLod(map, vMapUv, 9.0).rgb, vec3(0.333));
        diffuseColor.rgb *= clamp(1.0 + (big / small - 1.0) * ${variation.toFixed(2)}, 0.6, 1.5);
      }
      ${extra === "weather" ? WEATHER : extra ? "diffuseColor.rgb *= patches(vWorld.xz);" : ""}`);
  };
  mat.customProgramCacheKey = () => `planar${tile}/${variation}/${extra}`;
}

const RECIPES = {
  tiles: (): Recipe => {
    const tone = noise(4, 11);
    const vein = noise(8, 12, 4);
    const joint = (u: number, v: number) => {
      const [a, b] = [(u * 4) % 1, (v * 4) % 1];
      return Math.min(1, Math.min(a, 1 - a, b, 1 - b) * 45);
    };
    return {
      tile: 2.4, bump: 1.2,
      height: (u, v) => joint(u, v),
      color: (h, u, v) => mix([120, 114, 104], mix([196, 188, 172], [222, 215, 200], tone(Math.floor(u * 4) / 4, Math.floor(v * 4) / 4) * 0.5 + vein(u, v) * 0.5), h),
      rough: (h) => 0.75 - h * 0.45,
    };
  },
  blocks: (): Recipe => { // interlocking grey pavers, 20 by 10 cm, every second row shifted by half
    const tone = noise(16, 21);
    const grit = noise(64, 22, 2);
    const at = (u: number, v: number) => {
      const row = Math.floor(v * 16);
      const x = u * 8 + (row % 2) * 0.5;
      return { row, col: Math.floor(x) % 8, a: x % 1, b: (v * 16) % 1 };
    };
    return {
      tile: 1.6, bump: 1.4,
      height: (u, v) => {
        const { a, b } = at(u, v);
        return Math.min(1, Math.min(Math.min(a, 1 - a) * 2, Math.min(b, 1 - b)) * 9) * (0.92 + grit(u, v) * 0.08);
      },
      color: (h, u, v) => {
        const { row, col } = at(u, v);
        const k = 0.88 + tone((col + 0.5) / 8, (row + 0.5) / 16) * 0.2 + grit(u, v) * 0.12;
        return mix([98, 93, 88], [160 * k, 151 * k, 146 * k], h);
      },
      rough: (h) => 0.95 - h * 0.12,
    };
  },
  mosaic: (): Recipe => { // glazed eight-pointed stars, as on the main entrances
    const glaze = noise(8, 31, 2);
    const star = (u: number, v: number) => {
      const [x, y] = [Math.abs(((u * 4) % 1) - 0.5), Math.abs(((v * 4) % 1) - 0.5)];
      return Math.min(Math.max(x, y) - 0.27, (x + y) / Math.SQRT2 - 0.27); // below zero inside the star
    };
    return {
      tile: 1, bump: 0.8,
      height: (u, v) => Math.min(1, Math.abs(star(u, v)) * 45),
      color: (h, u, v) => mix([206, 214, 214], (star(u, v) < 0 ? [26, 58, 150] : [66, 172, 190]).map((c) => c * (0.85 + glaze(u, v) * 0.3)) as RGB, h),
      rough: (h) => 0.7 - h * 0.5,
    };
  },
  panels: (): Recipe => { // square ceiling panels in a metal grid
    const speck = noise(64, 41, 2);
    const edge = (u: number, v: number) => {
      const [a, b] = [(u * 2) % 1, (v * 2) % 1];
      return Math.min(1, Math.min(a, 1 - a, b, 1 - b) * 40);
    };
    return {
      tile: 1.2, bump: 0.8, height: edge,
      color: (h, u, v) => mix([138, 136, 130], [226, 223, 214], h * (0.9 + speck(u, v) * 0.1)),
      rough: () => 0.95,
    };
  },
  clay: (): Recipe => {
    const grain = noise(64, 9, 3);
    return {
      tile: 5, bump: 1.5, height: grain,
      color: (h) => mix([176, 176, 176], [235, 235, 235], h), // greyscale: tinted by material.color
      rough: () => 0.88,
    };
  },
} satisfies Record<string, () => Recipe>;

/** Photo scans in public/assets/textures. tile: metres covered. tone: brightens or tints the photo to suit the campus. */
const PHOTOS = {
  plaster: { tile: 3.5, tone: [1.08, 1.07, 1.05] },
  asphalt: { tile: 4, tone: [1, 1, 1.05] },
  grass: { tile: 3, tone: [0.95, 1, 0.9] },
  paving: { tile: 2, tone: [1.2, 1.28, 1.36] },
} satisfies Record<string, { tile: number; tone: [number, number, number] }>;
const loader = new THREE.ImageLoader();
/** Filled in when the picture arrives. */
function picture(url: string): THREE.Texture {
  const t = new THREE.Texture();
  void again(() => loader.loadAsync(url)).then((image) => {
    t.image = image;
    t.needsUpdate = true;
  });
  return t;
}

function photo(kind: string): ReturnType<typeof paint> {
  const load = (part: string) => {
    const t = picture(`/assets/textures/${kind}-${part}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    return t;
  };
  const map = load("color");
  map.colorSpace = THREE.SRGBColorSpace;
  return { map, normalMap: load("normal"), roughnessMap: load("rough") };
}

export type Surface = keyof typeof RECIPES | keyof typeof PHOTOS;
/** How strongly each surface changes over tens of metres. */
const VARIATION: Record<Surface, number> = { plaster: 0.35, asphalt: 0.5, grass: 0.7, paving: 0.4, clay: 0.6, tiles: 0.1, blocks: 0.2, mosaic: 0, panels: 0 };
const cache = new Map<Surface, { set: ReturnType<typeof paint>; tile: number; tone: [number, number, number] }>();

/** outside: rain and dust have been at it. */
export function surface(kind: Surface, options: THREE.MeshStandardMaterialParameters = {}, outside = false): THREE.MeshStandardMaterial {
  let entry = cache.get(kind);
  if (!entry) {
    if (kind in PHOTOS) entry = { set: photo(kind), ...PHOTOS[kind as keyof typeof PHOTOS] };
    else {
      const recipe = RECIPES[kind as keyof typeof RECIPES]();
      entry = { set: paint(recipe), tile: recipe.tile, tone: [1, 1, 1] };
    }
    cache.set(kind, entry);
  }
  const mat = new THREE.MeshStandardMaterial({ ...entry.set, roughness: 1, ...options });
  mat.color.multiply(new THREE.Color(...entry.tone));
  planar(mat, entry.tile, VARIATION[kind], kind === "grass" ? "patches" : outside ? "weather" : "");
  return mat;
}

/** Text on a transparent background, for signs, name tags and boss names. */
export function textTexture(text: string, color: string, font = "700 88px 'Barlow Condensed', sans-serif"): { map: THREE.CanvasTexture; aspect: number } {
  const canvas = document.createElement("canvas");
  const g = canvas.getContext("2d")!;
  g.font = font;
  canvas.width = Math.ceil(g.measureText(text).width) + 32;
  canvas.height = 120;
  g.font = font; // resizing a canvas resets it
  g.textBaseline = "middle";
  g.textAlign = "center";
  g.lineWidth = 16;
  g.strokeStyle = "rgba(8,12,22,.95)";
  g.lineJoin = "round";
  if (color === "#ffffff") g.strokeText(text, canvas.width / 2, 64);
  g.fillStyle = color;
  g.fillText(text, canvas.width / 2, 64);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, aspect: canvas.width / canvas.height };
}

/** Left half: a cluster of leaves, with an opaque white corner for plain colours. Right half: bark. */
export function treeTexture(): THREE.Texture {
  const map = picture("/assets/textures/tree.webp");
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}
