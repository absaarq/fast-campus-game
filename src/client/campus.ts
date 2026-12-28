// Builds the visible campus from the same layout the collisions use.
import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { insidePoly } from "../shared/collision.ts";
import { campus, circle, DOOR_HEIGHT, WINDOW, seededRandom, stretches, type Block, type Building, type Layout, type Pt } from "../shared/layout.ts";
import { Boxes } from "./boxes.ts";
import { drawFurniture, furnishFloor, newKit, openWall, type Kit, type Opening } from "./interiors.ts";
import { fallingWater, Mirrors } from "./mirrors.ts";
import { NOISE, PATCHES, treeTexture, surface, textTexture } from "./textures.ts";
import { windowGlass } from "./glass.ts";

/** Late afternoon, sun in the west-southwest (the map is rotated 31 degrees). */
export const SUN_DIR = new THREE.Vector3(-0.9, 0.44, -0.34).normalize();
export const SUN_COLOR = new THREE.Color("#ffc88f");
const NORTH = Math.atan2(-0.857, 0.515);

export interface CampusView {
  sun: THREE.DirectionalLight;
  setGrass(count: number): void;
  setMirrors(on: boolean): void;
  setNight(on: boolean): void;
  /** focus is where the player is: only the floors near it are drawn inside. */
  update(time: number, focus: THREE.Vector3): void;
}

const isClockwise = (poly: Pt[]) =>
  poly.reduce((sum, [x, z], i) => { const [nx, nz] = poly[(i + 1) % poly.length]!; return sum + x * nz - nx * z; }, 0) > 0;

function flat(poly: Pt[], y: number): THREE.BufferGeometry {
  const pos = poly.flatMap(([x, z]) => [x, y, z]);
  const index = THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), []).flatMap((t) => {
    const [a, b, c] = t.map((i) => poly[i]!) as [Pt, Pt, Pt];
    const facesUp = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) > 0;
    return facesUp ? t : [t[0]!, t[2]!, t[1]!];
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(poly.length * 2), 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g.toNonIndexed();
}

function walls(poly: Pt[], y0: number, y1: number): THREE.BufferGeometry {
  const pos: number[] = [];
  const ring = isClockwise(poly) ? poly : [...poly].reverse();
  ring.forEach(([ax, az], i) => {
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    pos.push(ax, y0, az, ax, y1, az, bx, y1, bz, ax, y0, az, bx, y1, bz, bx, y0, bz);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/** A road or path: one quad per stretch, with a disc-like patch at each bend. */
function ribbon(points: Pt[], width: number, y: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const w = width / 2;
  points.forEach(([ax, az], i) => {
    if (i > 0 && i < points.length - 1) {
      parts.push(flat(Array.from({ length: 12 }, (_, k) => [ax + Math.cos((k * Math.PI) / 6) * w, az + Math.sin((k * Math.PI) / 6) * w] as Pt), y));
    }
    const next = points[i + 1];
    if (!next) return;
    const [bx, bz] = next;
    const len = Math.hypot(bx - ax, bz - az);
    const nx = (-(bz - az) / len) * w;
    const nz = ((bx - ax) / len) * w;
    parts.push(flat([[ax + nx, az + nz], [bx + nx, bz + nz], [bx - nx, bz - nz], [ax - nx, az - nz]], y));
  });
  return mergeGeometries(parts);
}

const CREAM = "#f6efe0";
const TRIM = "#d9cdb6";

const TEAL = "#2f9aa3";
const PEACH = "#e0b48f";
const STEEL = "#c9ced2";

/** One outside wall on every floor: real window openings, one-way glass, ledges and columns, after the tour videos. */
function facade(kit: Kit, inside: (floor: number) => Kit, b: Building, a: Pt, c: Pt, edge: number): void {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const ux = (c[0] - a[0]) / len;
  const uz = (c[1] - a[1]) / len;
  const turn = Math.atan2(-uz, ux);
  /** s metres along the wall, y up, out metres in front of it. */
  const put = (set: Boxes, s: number, y: number, out: number, w: number, h: number, d: number, color?: THREE.ColorRepresentation) =>
    set.add(a[0] + ux * s + uz * out, y, a[1] + uz * s - ux * out, w, h, d, turn, color);
  let base = 0;
  let openings: Opening[] = [];
  /** y is measured from this floor. */
  const pane = (s: number, y: number, w: number, h: number, litChance = 0.12): boolean => {
    if (openings.some((o) => Math.abs(o.at - s) < (o.width + w) / 2 + 0.05)) return false;
    if (b.open) openings.push({ at: s, width: w, y0: y - h / 2, y1: y + h / 2 });
    put(kit.rnd() < litChance ? kit.lit : kit.glass, s, base + y, b.open ? -0.06 : 0.04, w, h, 1);
    if (w > 1) put(kit.metal, s, base + y, 0.01, 0.06, h, 0.06, "#3f464c");
    if (h > 1.5) put(kit.metal, s, base + y + h * 0.18, 0.01, w, 0.05, 0.06, "#3f464c");
    return true;
  };

  if (b.style === "mosque") {
    for (let s = 2.2; s < len - 1; s += 3.2) {
      pane(s, 3, 1.2, 3.2, 0.6);
      put(kit.trim, s, 5, 0.1, 1.8, 0.4, 0.4, CREAM);
      for (const side of [-0.85, 0.85]) put(kit.trim, s + side, 2.6, 0.1, 0.25, 4.6, 0.4, CREAM);
    }
    put(kit.trim, len / 2, b.height + 0.3, 0, len + 0.5, 0.9, 0.5, CREAM);
    return;
  }

  const tower = b.style === "tower";
  const cap = tower && len > 40 ? 8.6 : 1.2; // plain corners of the computing blocks
  const bays = Math.max(1, Math.round((len - cap * 2) / 3.1));
  const step = (len - cap * 2) / bays;
  for (let f = 0; f < b.floors; f++) {
    base = f * b.storey;
    openings = b.doors.filter((d) => d.edge === edge && d.floors.includes(f)).map((d) => ({ at: d.at, width: d.width, y0: 0, y1: DOOR_HEIGHT }));
    const doors = openings.slice();
    for (const w of b.windows) {
      if (w.edge !== edge || !w.floors.includes(f)) continue;
      openings.push({ at: w.at, width: w.width, y0: WINDOW.y0, y1: WINDOW.y1 });
      const [mid, tall] = [base + (WINDOW.y0 + WINDOW.y1) / 2, WINDOW.y1 - WINDOW.y0];
      put(kit.trim, w.at, base + WINDOW.y0 - 0.05, 0.05, w.width + 0.3, 0.1, 0.5, CREAM);
      put(kit.paint, w.at, base + WINDOW.y1 + 0.04, 0, w.width + 0.2, 0.1, 0.36, TEAL);
      for (const side of [-1, 1]) { // the frame, and a shutter standing open
        put(kit.paint, w.at + side * (w.width / 2 + 0.05), mid, 0, 0.1, tall, 0.36, TEAL);
        for (const y of [-0.45, -0.15, 0.15, 0.45]) put(kit.paint, w.at + side * (w.width / 2 + 0.02), mid + y * tall, 0.42, 0.05, 0.08, 0.6, TEAL);
        for (const out of [0.14, 0.7]) put(kit.paint, w.at + side * (w.width / 2 + 0.02), mid, out, 0.06, tall, 0.06, TEAL);
      }
    }
    for (const d of doors) {
      if (f === 0) put(kit.trim, d.at, DOOR_HEIGHT + 0.25, 0.5, d.width + 1, 0.2, 1, CREAM);
      put(kit.metal, d.at, base + DOOR_HEIGHT + 0.05, -0.1, d.width, 0.12, 0.3, "#2f3a44");
    }
    for (let i = 0; i < bays; i++) {
      const s = cap + (i + 0.5) * step;
      const t = (i + 0.5) / bays;
      const curtain = tower && len > 40 && f >= b.floors - 3 && (Math.abs(t - 0.36) < 0.09 || Math.abs(t - 0.64) < 0.09);
      if (curtain) pane(s, 1.95, step - 0.02, 3.5, 0);
      else if (tower && f < 2 && len > 40) pane(s, 1.95, step * 0.62, 3.3, 0.05);
      else if (tower && f === 2) pane(s, 1.7, step * 0.86, 2.6, 0.2);
      else {
        if (pane(s, 1.95, step * 0.5, 1.8)) put(kit.trim, s, base + 0.98, 0.1, step * 0.6, 0.12, 0.3, TRIM);
      }
    }
    if (cap > 2) for (const s of [cap * 0.32, cap * 0.75, len - cap * 0.32, len - cap * 0.75]) pane(s, 1.95, 1.1, 1.8);
    openWall(kit, inside(f), a, c, base, b.storey, openings, tower ? "#f1e9d8" : "#f3ecdf");
    if (f > 0) put(kit.trim, len / 2, base, 0.08, len + 0.3, 0.22, 0.3, tower ? "#eee9dc" : TRIM);
    // The thin turquoise bands of the A and B blocks.
    if (!tower) for (const [s, e] of stretches(len, openings)) if (e - s > 0.8) put(kit.paint, (s + e) / 2, base + 1.35, 0.02, e - s - 0.1, 0.09, 0.05, TEAL);
  }
  for (const [s, e] of stretches(len, b.doors.filter((d) => d.edge === edge && d.floors.includes(0)))) put(kit.trim, (s + e) / 2, 0.3, 0.1, e - s, 0.6, 0.2, "#a79c88");
  if (tower) {
    for (let i = 0; i <= bays; i++) {
      const s = cap + i * step;
      if (openings.length && b.doors.some((d) => d.edge === edge && Math.abs(d.at - s) < d.width / 2 + 0.4)) continue;
      put(kit.trim, s, b.storey, 0.14, 0.5, b.storey * 2, 0.28, "#f3ecdc");
      if (len > 40) put(kit.trim, s, (b.storey * 3 + b.height) / 2, 0.1, 0.24, b.height - b.storey * 3, 0.2, "#f3ecdc");
    }
    return;
  }
  // Slim round-topped columns with turquoise collars.
  for (let i = 0; i <= bays; i += 2) {
    const s = cap + i * step;
    if (b.doors.some((d) => d.edge === edge && Math.abs(d.at - s) < d.width / 2 + 0.5)) continue;
    put(kit.trim, s, b.height / 2, 0.16, 0.42, b.height, 0.32, CREAM);
    for (const y of [0.9, 4.2, 8.2, b.height - 0.6]) put(kit.paint, s, y, 0.17, 0.48, 0.14, 0.38, TEAL);
  }
  put(kit.trim, len / 2, b.height - 0.25, 0.35, len + 0.9, 0.5, 0.9, "#cfc6b4");
}

/** Draws the boxes that the collisions use: stairs, floors, bridges, rails, parapets and parking roofs. */
function drawBlock(kit: Kit, inside: (key: string) => Kit, m: Block, topRow: number): void {
  const { x, z, w, d, y0, y1, key, kind } = m;
  const at = key ? inside(key) : kit;
  const full = (set: Boxes, color: THREE.ColorRepresentation, dw = 0) => set.add(x, (y0 + y1) / 2, z, w + dw, y1 - y0, d + dw, 0, color);
  /** A handrail on posts along the long side of the box. */
  const rail = (y: number, height: number, solid: boolean) => {
    const long = Math.max(w, d);
    const turn = w >= d ? 0 : Math.PI / 2;
    const set = solid ? at.trim : at.metal;
    const tone = solid ? CREAM : STEEL;
    set.add(x, y + height - 0.04, z, long, solid ? 0.12 : 0.07, solid ? 0.2 : 0.07, turn, tone);
    if (solid) set.add(x, y + 0.08, z, long, 0.16, 0.16, turn, tone);
    else for (const h of [0.35, 0.65]) set.add(x, y + height * h, z, long, 0.035, 0.035, turn, tone);
    const gap = solid ? 0.45 : 1.5;
    const n = Math.max(1, Math.round(long / gap));
    for (let i = 0; i <= n; i++) {
      const t = (i / n - 0.5) * (long - 0.1);
      const big = solid && i % 8 === 0;
      set.add(x + (w >= d ? t : 0), y + height / 2, z + (w >= d ? 0 : t), big ? 0.3 : solid ? 0.13 : 0.05, height - 0.1, big ? 0.24 : solid ? 0.13 : 0.05, turn, tone);
    }
  };
  if (kind === "step") {
    full(at.trim, "#e6dcc8");
    // Handrail pieces that climb with the steps, on both sides.
    const alongX = d > w;
    for (const s of [-1, 1]) {
      const [px, pz] = alongX ? [x, z + s * (d / 2 - 0.05)] : [x + s * (w / 2 - 0.05), z];
      at.metal.add(px, y1 + 0.95, pz, alongX ? w + 0.06 : 0.07, 0.1, alongX ? 0.07 : d + 0.06, 0, key.startsWith("management") ? "#5a3a26" : STEEL);
      at.metal.add(px, y1 + 0.45, pz, 0.04, 0.95, 0.04, 0, key.startsWith("management") ? "#5a3a26" : STEEL);
    }
  } else if (kind === "slab" && key) {
    at.floor.add(x, y1 - 0.05, z, w, 0.1, d);
    const [id, f] = key.split("/") as [string, string];
    const below = y0 % 4 > 3 && Number(f) > 0 ? inside(`${id}/${Number(f) - 1}`) : at;
    below.ceiling.add(x, y0 + 0.1, z, w, 0.2, d, 0, "#f3f1ea");
  } else if (kind === "deck") {
    at.floor.add(x, y1 - 0.04, z, w, 0.08, d);
    at.trim.add(x, (y0 + y1) / 2 - 0.05, z, w + 0.1, y1 - y0 - 0.1, d + 0.1, 0, CREAM);
  } else if (kind === "rail") {
    if (y1 - y0 < 2) rail(y0, y1 - y0, !key && x < -72.5); // taller ones only separate two flights; the handrails show there
  } else if (kind === "post") {
    full(at.trim, "#f4efe2");
    if (x < -72.5) for (const y of [1, 4.4, 8.4]) if (y < y1) at.paint.add(x, y, z, w + 0.06, 0.14, d + 0.06, 0, TEAL);
  } else if (kind === "cover") {
    full(at.trim, "#efeade");
    const long = w >= d;
    for (let t = -Math.max(w, d) / 2 + 0.4; t < Math.max(w, d) / 2; t += 1.25) at.metal.add(x + (long ? t : 0), y0 - 0.1, z + (long ? 0 : t), long ? 0.1 : w, 0.2, long ? d : 0.1, 0, "#f7f4ea");
  } else if (kind === "carport") {
    at.metal.add(x, y0 + 0.08, z, w, 0.1, d, 0, x < -90 ? "#3f8fb0" : z < -80 ? "#2f55a8" : "#2f8fae");
    for (let t = -w / 2 + 0.3; t < w / 2; t += 1.6) at.metal.add(x + t, y0 - 0.02, z, 0.07, 0.12, d, 0, "#e8ebec");
  } else if (kind === "wall") full(at.trim, "#efe6d4");
  else if (kind === "parapet") {
    full(at.trim, y0 >= topRow ? "#f3eee2" : CREAM);
    if (y1 - y0 < 1.5) at.trim.add(x, y1 + 0.04, z, w + 0.2, 0.1, d + 0.2, 0, "#d9d2c2");
  }
}

/** A rough ball of leaves about one metre across. */
function clump(detail: number, radius: number, rough: number): THREE.BufferGeometry {
  const g = new THREE.IcosahedronGeometry(radius, detail);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    // Towards a box, then bumpy. The same point always moves the same way, so there are no gaps.
    const k = (1 + rough * (Math.sin(x * 31 + y * 17) * Math.cos(z * 29 - y * 23))) * (1 + 0.25 * (radius - Math.max(Math.abs(x), Math.abs(y), Math.abs(z))) / radius);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  g.computeVertexNormals();
  return g;
}

/** A pillar with any outline: spiral steps, door panels, pools. */
function prism(poly: Pt[], y0: number, y1: number): THREE.BufferGeometry {
  return mergeGeometries([walls(poly, y0, y1), flat(poly, y1), flat(poly, y0)]);
}

function sign(scene: THREE.Scene, text: string, x: number, y: number, z: number, turn: number, height: number, color: string, max: number): void {
  const { map, aspect } = textTexture(text, color);
  const h = Math.min(height, max / aspect);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(h * aspect, h), new THREE.MeshStandardMaterial({ map, transparent: true, roughness: 0.5, polygonOffset: true, polygonOffsetFactor: -2 }));
  mesh.position.set(x, y, z);
  mesh.rotation.y = turn;
  scene.add(mesh);
}

function tint(g: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const c = new THREE.Color(color);
  const out = g.index ? g.toNonIndexed() : g;
  const n = out.getAttribute("position").count;
  out.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat(), 3));
  return out;
}

/** The Wisdom Tree: a dome of old golden-brown leaves, 18 m across, whose edges hang low. */
const WISDOM: Blob[] = [
  [0, 7.6, 0, 2.6, "#7d6a35"],
  ...Array.from({ length: 6 }, (_, i): Blob => [Math.cos(i * 1.05) * 3.6, 6.3 + (i % 2) * 0.5, Math.sin(i * 1.05) * 3.6, 2.3, i % 2 ? "#8a7038" : "#74642f"]),
  ...Array.from({ length: 11 }, (_, i): Blob => [Math.cos(i * 0.571 + 0.3) * 6.7, 4.5 + Math.sin(i * 2.3) * 0.4, Math.sin(i * 0.571 + 0.3) * 6.7, 1.9, i % 3 ? "#80682f" : "#937440"]),
  ...Array.from({ length: 9 }, (_, i): Blob => [Math.cos(i * 0.698) * 8, 3.4, Math.sin(i * 0.698) * 8, 1.1, "#8d7038"]),
];
type Blob = [number, number, number, number, string];
/** Two crowns, so that rows of trees are not copies of each other: one round and full, one tall and open. */
const CROWNS: Blob[][] = [
  [[0, 4.1, 0, 1.55, "#4c6b2a"], [1.35, 3.5, 0.5, 1.1, "#5d7d30"], [-1.2, 3.6, -0.6, 1.15, "#42602a"], [0.3, 5.3, -0.2, 1.05, "#6b8a36"], [-0.7, 4.7, 0.9, 0.95, "#577730"], [0.7, 3.2, -1.2, 0.95, "#486628"], [-0.6, 3, 1.1, 0.8, "#4c6b2a"]],
  [[0.1, 4, 0.1, 1.2, "#4a6a2c"], [0.95, 3.2, -0.3, 0.85, "#5a7a30"], [-0.85, 3.5, 0.4, 0.95, "#456229"], [-0.2, 5.2, -0.35, 1.05, "#63832f"], [0.35, 6.2, 0.1, 0.75, "#708f3a"], [0.6, 4.7, 0.8, 0.75, "#587830"]],
];

/** A coat of leaf clusters over a small dark core. */
/** far: a third of the leaves, each larger, for trees nobody gets near. */
function treeGeometry(blobs: Blob[], old = false, far = false): THREE.BufferGeometry {
  const rnd = seededRandom(5);
  const plain = (g: THREE.BufferGeometry, color: string) => {
    const out = tint(g, color);
    const uv = out.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setXY(i, 0.01, 0.02); // the picture's white corner
    return out;
  };
  const bark = (g: THREE.BufferGeometry) => {
    const uv = g.getAttribute("uv");
    for (let i = 0; i < uv.count; i++) uv.setX(i, 0.505 + uv.getX(i) * 0.49);
    return tint(g, "#e8e0d8");
  };
  const parts = old ? [
    bark(new THREE.CylinderGeometry(0.7, 1.15, 4, 14).translate(0, 2.5, 0)),
    plain(new THREE.CylinderGeometry(1.08, 1.2, 0.9, 14).translate(0, 0.95, 0), "#f2efe8"),
    ...Array.from({ length: 7 }, (_, i) => bark(new THREE.CylinderGeometry(0.12, 0.34, 5.6, 7).translate(0, 2.8, 0).rotateZ(-0.95).rotateY(i * 0.9).translate(0, 3.2, 0))),
  ] : [
    bark(new THREE.CylinderGeometry(0.12, 0.24, 2.8, 10).translate(0, 1.4, 0)),
    // Campus trees are painted: white to knee height, then a red band.
    plain(new THREE.CylinderGeometry(0.225, 0.255, 0.95, 10).translate(0, 0.475, 0), "#f2efe8"),
    plain(new THREE.CylinderGeometry(0.212, 0.228, 0.22, 10).translate(0, 1.06, 0), "#a8352c"),
    ...([[0.35, 0.03, -0.5], [-0.35, -0.03, 0.5]] as const).map(([x, z, lean]) => bark(new THREE.CylinderGeometry(0.05, 0.1, 1.5, 6).rotateZ(lean).translate(x, 3, z))),
  ];
  for (const [x, y, z, r, color] of blobs) {
    const g = new THREE.IcosahedronGeometry(r * 0.55, 1);
    const p = g.getAttribute("position");
    const bump = new Map<string, number>();
    for (let i = 0; i < p.count; i++) {
      const key = [p.getX(i), p.getY(i), p.getZ(i)].map((v) => v.toFixed(2)).join();
      if (!bump.has(key)) bump.set(key, 0.82 + rnd() * 0.36);
      const k = bump.get(key)!;
      p.setXYZ(i, p.getX(i) * k, p.getY(i) * k * 0.85, p.getZ(i) * k);
    }
    g.computeVertexNormals();
    const core = new THREE.Color(color).multiplyScalar(0.4);
    if (old) core.multiply(new THREE.Color(0.42, 0.65, 0.8)); // the gold tint would turn it red
    parts.push(plain(g.translate(x, y, z), `#${core.getHexString()}`));
    const cards = Math.round((r * r * 21 + 9) * (far ? 0.33 : 1));
    const leaf = far ? 1.6 : 1;
    for (let i = 0; i < cards; i++) {
      const up = 1 - (2 * (i + 0.5)) / cards;
      const a = i * 2.4 + rnd() * 0.6;
      const flatR = Math.sqrt(1 - up * up);
      const n = new THREE.Vector3(Math.cos(a) * flatR, up, Math.sin(a) * flatR);
      const card = new THREE.PlaneGeometry((0.72 + rnd() * 0.3) * leaf, (0.72 + rnd() * 0.3) * leaf);
      const uv = card.getAttribute("uv");
      for (let v = 0; v < uv.count; v++) uv.setXY(v, 0.03 + uv.getX(v) * 0.465, 0.05 + uv.getY(v) * 0.95); // leaves only, clear of the white corner
      const facing = n.clone().add(new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).multiplyScalar(1.3)).normalize();
      card.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), facing));
      const out = 0.62 + rnd() * 0.36; // some further out than others, for a ragged edge
      card.translate(x + n.x * r * out, y + n.y * r * out * 0.88, z + n.z * r * out);
      // Light the leaves as one round crown instead of as separate flat cards.
      const nor = card.getAttribute("normal");
      for (let v = 0; v < nor.count; v++) nor.setXYZ(v, n.x, n.y * 0.8 + 0.25, n.z);
      const shade = 0.5 + up * 0.22 + rnd() * 0.22 + (out - 0.62) * 0.9; // deep in the crown is darker
      parts.push(tint(card, `#${new THREE.Color(color).lerp(new THREE.Color(1, 1, 1), 0.55).multiplyScalar(shade).getHexString()}`));
    }
  }
  return mergeGeometries(parts);
}

function carGeometry(): THREE.BufferGeometry {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, c: string) => tint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), c);
  /** A side view (length, height) pulled out to a width, leaning inwards above the doors like a real body. */
  const hull = (side: Pt[], width: number, c: string) => {
    const g = new THREE.ExtrudeGeometry(new THREE.Shape(side.map(([z, y]) => new THREE.Vector2(z, y))), { depth: width - 0.12, bevelSize: 0.06, bevelThickness: 0.06, bevelSegments: 2 });
    g.translate(0, 0, -(width - 0.12) / 2).rotateY(-Math.PI / 2);
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) p.setX(i, p.getX(i) * (1 - Math.max(0, p.getY(i) - 0.85) * 0.38));
    g.computeVertexNormals();
    return tint(g, c);
  };
  const wheel = (x: number, z: number) => [
    tint(new THREE.CylinderGeometry(0.33, 0.33, 0.22, 18).rotateZ(Math.PI / 2).translate(x, 0.33, z), "#131316"),
    tint(new THREE.CylinderGeometry(0.21, 0.21, 0.24, 10).rotateZ(Math.PI / 2).translate(x, 0.33, z), "#9da2a8"),
  ];
  return mergeGeometries([
    hull([[-2.05, 0.35], [2.05, 0.35], [2.12, 0.62], [2.08, 0.92], [1.35, 0.98], [-0.85, 0.95], [-1.75, 0.84], [-2.1, 0.66]], 1.74, "#ffffff"),
    hull([[-0.95, 0.92], [1.6, 0.94], [1.05, 1.4], [-0.15, 1.42]], 1.62, "#10151b"),
    hull([[-0.2, 1.4], [1.05, 1.4], [0.9, 1.47], [-0.05, 1.47]], 1.66, "#ffffff"),
    ...[-0.72, 0.72].map((x) => box(0.06, 0.52, 0.09, x, 1.16, 0.45, "#ffffff")),
    ...[-0.62, 0.62].flatMap((x) => [box(0.38, 0.14, 0.08, x, 0.74, -2.13, "#fff6da"), box(0.36, 0.15, 0.08, x, 0.8, 2.15, "#a3121a"), box(0.18, 0.12, 0.1, x * 1.5, 1, -0.62, "#ffffff")]),
    box(0.7, 0.16, 0.06, 0, 0.56, -2.15, "#1a1c20"), box(0.5, 0.13, 0.04, 0, 0.6, 2.19, "#e9e4c8"),
    ...[-0.78, 0.78].flatMap((x) => [...wheel(x, -1.3), ...wheel(x, 1.3)]),
  ].map((g) => { g.deleteAttribute("uv"); return g; }));
}

function place(mesh: THREE.InstancedMesh, i: number, x: number, y: number, z: number, turn: number, sx: number, sy = sx): void {
  mesh.setMatrixAt(i, new THREE.Matrix4().compose(
    new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn), new THREE.Vector3(sx, sy, sx)));
}

/** The Margalla Hills, in their true direction. */
function hills(scene: THREE.Scene): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  for (const [radius, height, color, seed] of [[1900, 300, "#8b93a8", 3], [1500, 170, "#767f8c", 9]] as const) {
    const rnd = seededRandom(seed);
    const waves = Array.from({ length: 7 }, (_, i) => ({ f: 3 * 1.8 ** i, a: 0.62 ** i, p: rnd() * 7 }));
    const pos: number[] = [];
    const n = 220;
    const top = (t: number) => {
      const ridge = waves.reduce((s, w) => s + (1 - Math.abs(Math.sin(t * w.f + w.p))) * w.a, 0) / 2.4;
      return height * (0.35 + ridge * 0.65) * Math.sin(t * Math.PI) ** 0.6;
    };
    for (let i = 0; i < n; i++) {
      const [t0, t1] = [i / n, (i + 1) / n];
      const at = (t: number, y: number) => {
        const a = NORTH + (t - 0.5) * 3.2;
        return [Math.cos(a) * radius, y, Math.sin(a) * radius];
      };
      pos.push(...at(t0, -5), ...at(t1, -5), ...at(t1, top(t1)), ...at(t0, -5), ...at(t1, top(t1)), ...at(t0, top(t0)));
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    const mesh = new THREE.Mesh(g, new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, fog: false }));
    scene.add(mesh);
    out.push(mesh);
  }
  return out;
}

function grassField(scene: THREE.Scene, lawns: Pt[][], max: number): { mesh: THREE.InstancedMesh; time: { value: number } } {
  const blade = (x: number, lean: number, turn: number) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-0.03 + x, 0, 0, 0.03 + x, 0, 0, x + lean, 0.24, 0], 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    return g.rotateY(turn);
  };
  const mat = new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.9, side: THREE.DoubleSide });
  const time = { value: 0 };
  mat.onBeforeCompile = (s) => {
    s.uniforms.uTime = time;
    s.vertexShader = `uniform float uTime;\n${NOISE}${PATCHES}\n${s.vertexShader}`.replace("#include <begin_vertex>", /* glsl */ `
      #include <begin_vertex>
      vec2 root = instanceMatrix[3].xz;
      vColor.rgb *= patches(root);
      transformed.xz += (sin(uTime * 1.6 + root.x * 0.35 + root.y * 0.2) + sin(uTime * 3.1 + root.y)) * 0.05 * position.y / 0.24;`);
  };
  const mesh = new THREE.InstancedMesh(mergeGeometries([0, 1, 2, 3, 4].map((i) => blade(0.05 + i * 0.03, i % 2 ? 0.07 : -0.08, i * 2.4))), mat, max);
  const rnd = seededRandom(77);
  const sizes = lawns.map((p) => Math.abs(THREE.ShapeUtils.area(p.map(([x, z]) => new THREE.Vector2(x, z)))));
  const total = sizes.reduce((a, b) => a + b, 0);
  const tall = new THREE.Color("#7f9440");
  const dark = new THREE.Color("#4a6424");
  for (let i = 0; i < max; ) {
    let pick = rnd() * total;
    const lawn = lawns[sizes.findIndex((s) => (pick -= s) < 0)] ?? lawns[0]!;
    const xs = lawn.map((p) => p[0]);
    const zs = lawn.map((p) => p[1]);
    const x = Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs));
    const z = Math.min(...zs) + rnd() * (Math.max(...zs) - Math.min(...zs));
    if (!insidePoly(x, z, lawn)) continue;
    place(mesh, i, x, 0.02, z, rnd() * 6.3, 0.8 + rnd() * 0.5, 0.45 + rnd() * 0.75);
    mesh.setColorAt(i++, dark.clone().lerp(tall, rnd()));
  }
  mesh.receiveShadow = true;
  scene.add(mesh);
  return { mesh, time };
}

export function buildCampus(scene: THREE.Scene, renderer: THREE.WebGLRenderer, map: Layout, maxGrass: number): CampusView {
  const rnd = seededRandom(campus.seed + 1);

  // Sky, and the reflections and soft fill light that come from it.
  const sky = new Sky();
  sky.scale.setScalar(4500);
  const u = sky.material.uniforms;
  u.rayleigh!.value = 1.6;
  u.mieCoefficient!.value = 0.01;
  u.mieDirectionalG!.value = 0.8;
  u.sunPosition!.value.copy(SUN_DIR);
  const skyScene = new THREE.Scene();
  skyScene.add(sky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  u.showSunDisc!.value = 0; // the sun light already does that job
  scene.environment = pmrem.fromScene(skyScene, 0.02, 1, 10000).texture;
  scene.environmentIntensity = 0.55;
  pmrem.dispose();
  u.showSunDisc!.value = 1;
  u.mieCoefficient!.value = 0.0035; // less haze in the sky you see; the light it gives stays the same
  sky.renderOrder = 10; // last, so it only fills the pixels nothing else covered
  scene.add(sky);
  scene.fog = new THREE.FogExp2("#d9b999", 0.0016);

  const sun = new THREE.DirectionalLight(SUN_COLOR, 4.2);
  sun.castShadow = true;
  sun.shadow.camera = new THREE.OrthographicCamera(-95, 95, 95, -95, 10, 420);
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.06;
  sun.shadow.radius = 2;
  scene.add(sun, sun.target);

  const ridge = hills(scene);

  // Ground, in thin layers.
  const add = (g: THREE.BufferGeometry, m: THREE.Material, cast = false, order = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.receiveShadow = true;
    mesh.castShadow = cast;
    mesh.renderOrder = order;
    scene.add(mesh);
  };
  const ground = { lawn: surface("grass"), field: surface("grass", { color: new THREE.Color(1.55, 1.05, 1.15) }), asphalt: surface("asphalt"), paving: surface("blocks"), clay: surface("clay", { color: "#2f8a5c" }) };
  const mosaic = surface("mosaic");
  const mosaics = new Boxes();
  add(flat([[-1400, -1400], [1400, -1400], [1400, 1400], [-1400, 1400]], -0.06), surface("grass", { color: "#cfc090" }), false, 9);
  add(flat(map.boundary, 0), surface("blocks", { color: "#e6ddd4" }), false, 8);
  add(ribbon([[-1000, 98], [171, 92], [1000, 98]], 11, 0), ground.asphalt);

  const kit2white = new THREE.MeshStandardMaterial({ color: "#d9f0ee", roughness: 0.4 });
  const bark = new THREE.MeshStandardMaterial({ color: "#5a4634", roughness: 0.95 });
  const lines = new Boxes();
  const lawns: Pt[][] = [];
  for (const area of campus.areas) {
    const poly = area.poly as Pt[];
    if (area.type === "court") {
      add(flat(poly, 0.05), surface("clay", { color: area.color! }), false, 7);
      if (area.name === "Basketball court") for (const s of [0, 1]) {
        const z = s ? poly[2]![1] - 1 : poly[0]![1] + 1;
        const x = (poly[0]![0] + poly[1]![0]) / 2;
        const half = (q: number): Pt[] => Array.from({ length: 17 }, (_, i) => [x + Math.cos((i * Math.PI) / 16) * q, z + (s ? -1 : 1) * Math.sin((i * Math.PI) / 16) * q] as Pt);
        add(flat(half(6.6), 0.065), surface("clay", { color: "#2f7fc4" }), false, 6);
        add(flat([[x - 1.9, z], [x + 1.9, z], [x + 1.9, z + (s ? -5.8 : 5.8)], [x - 1.9, z + (s ? -5.8 : 5.8)]], 0.075), surface("clay", { color: "#d98aa6" }), false, 5);
      }
      const [x0, z0] = poly[0]!;
      const [x1, z1] = poly[2]!;
      const [cx, cz, w, d] = [(x0 + x1) / 2, (z0 + z1) / 2, x1 - x0 - 1.6, z1 - z0 - 1.6];
      for (const s of [-1, 1]) {
        lines.add(cx, 0.06, cz + (s * d) / 2, w, 0.02, 0.1);
        lines.add(cx + (s * w) / 2, 0.06, cz, 0.1, 0.02, d);
      }
      if (w > d) lines.add(cx, 0.06, cz, 0.1, 0.02, d);
      else lines.add(cx, 0.06, cz, w, 0.02, 0.1);
    } else add(flat(poly, area.type === "clay" ? 0.05 : 0.03), ground[area.type as keyof typeof ground], false, 7);
    if (area.type === "lawn") lawns.push(poly);
  }
  for (const r of campus.roads) {
    add(ribbon(r.points as Pt[], r.width, r.type === "asphalt" ? 0.09 : 0.07), ground[r.type as "asphalt" | "paving"], false, 6);
    if (r.type !== "asphalt") continue;
    const pts = r.points as Pt[];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ax, az] = pts[i]!;
      const [bx, bz] = pts[i + 1]!;
      const len = Math.hypot(bx - ax, bz - az);
      for (let s = 4; s < len - 3; s += 6) {
        lines.add(ax + ((bx - ax) * s) / len, 0.1, az + ((bz - az) * s) / len, 2.4, 0.01, 0.14, Math.atan2(-(bz - az), bx - ax));
      }
    }
  }
  // Red kerbs along the paved walks.
  const kerbs = new Boxes();
  for (const k of campus.kerbs) {
    const [[ax, az], [bx, bz]] = [k.from as Pt, k.to as Pt];
    const len = Math.hypot(bx - ax, bz - az);
    kerbs.add((ax + bx) / 2, 0.1, (az + bz) / 2, len, 0.2, 0.22, Math.atan2(-(bz - az), bx - ax), "#b0483c");
  }
  kerbs.build(scene, new THREE.MeshStandardMaterial({ roughness: 0.8 }), false);
  for (const row of campus.carRows) {
    const [x0, z] = row.from as Pt;
    for (let x = x0 - row.spacing / 2; x < row.to[0]!; x += row.spacing) lines.add(x, 0.05, z, 0.1, 0.02, 4.8);
  }
  lines.build(scene, new THREE.MeshStandardMaterial({ color: "#e9e6dc", roughness: 0.8 }), false);

  // Buildings.
  const kit = newKit(rnd);
  /** The inside of every floor is its own group, so far-away rooms cost nothing. */
  const floors = new Map<string, Kit>();
  const inside = (key: string): Kit => {
    if (!key) return kit;
    let k = floors.get(key);
    if (!k) floors.set(key, (k = newKit(rnd)));
    return k;
  };
  const daylight = { value: 1 };
  /** Rooms get a third of the sky's light, plus soft light from the ceiling lamps: tops bright, undersides dark. */
  const indoors = (mat: THREE.MeshStandardMaterial): THREE.MeshStandardMaterial => {
    mat.envMap = scene.environment;
    mat.envMapIntensity = 0.2;
    indoor.push(mat);
    const before = mat.onBeforeCompile;
    const key = mat.customProgramCacheKey();
    mat.onBeforeCompile = (shader, r) => {
      before.call(mat, shader, r);
      shader.uniforms.uDaylight = daylight;
      shader.fragmentShader = `uniform float uDaylight;\n${shader.fragmentShader}`.replace("#include <emissivemap_fragment>", /* glsl */ `
        #include <emissivemap_fragment>
        totalEmissiveRadiance += diffuseColor.rgb * vec3(0.66, 0.60, 0.52) * uDaylight * (0.62 + 0.38 * inverseTransformDirection(normal, viewMatrix).y);`);
    };
    mat.customProgramCacheKey = () => `${key}/indoors`;
    return mat;
  };
  const indoor: THREE.MeshStandardMaterial[] = [];
  const plaster = surface("plaster", {}, true);
  const roof = surface("clay", { color: "#a59d8f" });
  const tiles = indoors(surface("tiles"));
  const highest = Math.max(...map.buildings.map((b) => b.height));
  for (const b of map.buildings) {
    if (b.open) {
      add(flat(b.poly, 0.11), tiles);
      b.plans.forEach((p, f) => furnishFloor(inside(`${b.id}/${f}`), b, p, f * b.storey));
    } else {
      add(walls(b.poly, 0, b.height), plaster, true);
      add(flat(b.poly, b.height), roof, true);
    }
    const ring = isClockwise(b.poly) ? b.poly : [...b.poly].reverse();
    ring.forEach((p, i) => facade(kit, (f) => inside(`${b.id}/${f}`), b, p, ring[(i + 1) % ring.length]!, i));
    const [ax, az] = b.poly[b.signEdge]!;
    const [bx, bz] = b.poly[(b.signEdge + 1) % b.poly.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    const [nx, nz] = [(bz - az) / len, -(bx - ax) / len];
    const turn = Math.atan2(nx, nz);
    const big = b.style === "tower";
    if (big) {
      kit.trim.add((ax + bx) / 2, b.height + 1.1, az + 0.3, len * 0.5, 2.2, 0.5, turn, CREAM);
      sign(scene, `${b.letter} BLOCK   ${b.name}`, (ax + bx) / 2 + nx * 0.1, b.height + 1.2, (az + bz) / 2 + nz * 0.1, turn, 1.7, "#1b3f78", len * 0.46);
      sign(scene, b.letter, (ax + bx) / 2 + nx * 0.5 + 4.6, 5.4, (az + bz) / 2 + nz * 0.5, turn, 1.6, "#22252b", 3);
    }
    if (b.style === "mosque") {
      const [cx, cz] = [(ax + bx) / 2, (b.poly[1]![1] + b.poly[2]![1]) / 2];
      const white = new THREE.MeshStandardMaterial({ color: "#f3efe4", roughness: 0.55 });
      const gold = new THREE.MeshStandardMaterial({ color: "#d8a640", roughness: 0.3, metalness: 1 });
      add(new THREE.CylinderGeometry(3.6, 3.6, 1.2, 24).translate(cx, b.height + 0.6, cz), white, true);
      add(new THREE.SphereGeometry(3.5, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2).translate(cx, b.height + 1.2, cz), white, true);
      add(new THREE.ConeGeometry(0.18, 1.8, 8).translate(cx, b.height + 5.5, cz), gold);
      add(new THREE.CylinderGeometry(0.7, 0.9, 15, 12).translate(bx - 1.2, 7.5, bz + 1.2), white, true);
      add(new THREE.ConeGeometry(0.85, 2.2, 12).translate(bx - 1.2, 16, bz + 1.2), gold, true);
      sign(scene, b.name, cx, b.height - 0.9, az - 0.25, turn, 0.9, "#1f6b4a", 9);
    }
  }
  const roofs = new Boxes();
  for (const m of map.blocks) {
    if (m.kind === "roof") {
      roofs.add(m.x, m.y1 - 0.05, m.z, m.w, 0.1, m.d);
      kit.trim.add(m.x, (m.y0 + m.y1) / 2 - 0.05, m.z, m.w, m.y1 - m.y0 - 0.1, m.d, 0, "#efeade");
    } else drawBlock(kit, inside, m, highest);
  }
  drawFurniture(inside, map.furniture);

  // Spiral stairs and the big door panels.
  const shapes: Record<string, THREE.BufferGeometry[]> = { cream: [], peach: [] };
  for (const p of map.prisms) {
    if (p.kind === "spiralRail") {
      const y = p.y0;
      shapes.cream!.push(prism(p.poly, y + 0.95, p.y1), prism(p.poly, y + 0.1, y + 0.17));
      const [[ax, az], , [bx, bz]] = p.poly as [Pt, Pt, Pt];
      for (const t of [0.17, 0.5, 0.83]) kit.metal.add(ax + (bx - ax) * t, y + 0.5, az + (bz - az) * t, 0.04, 1, 0.04, 0, "#ece6d8");
    } else shapes[p.kind === "portal" ? "peach" : "cream"]!.push(prism(p.poly, p.y0, p.y1));
  }
  add(mergeGeometries(shapes.cream!), surface("plaster", { color: "#efe8d8" }, true), true);
  add(mergeGeometries(shapes.peach!), surface("plaster", { color: PEACH }, true), true);
  for (const p of campus.portals) {
    const [[ax, az], [bx, bz]] = [p.from as Pt, p.to as Pt];
    const len = Math.hypot(bx - ax, bz - az);
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    const turn = Math.atan2(-uz, ux);
    // The outside is the side away from the building, which "back" points to.
    const [hx, hz] = p.back[0] as Pt;
    const out = Math.sign((hx - ax) * uz - (hz - az) * ux) * -1;
    const put = (set: Boxes, s: number, y: number, o: number, w: number, h: number, d: number, tone?: THREE.ColorRepresentation) =>
      set.add(ax + ux * s + uz * o * out, y, az + uz * s - ux * o * out, w, h, d, turn, tone);
    const mid = len / 2;
    const top = p.height - 2;
    for (const side of [-1, 1]) {
      put(mosaics, mid + side * (p.door / 2 + 0.05), top / 2, 0.1, 0.8, top, 0.5); // tiled frame
      put(kit.paint, mid + side * (len / 2 - 0.7), 2.4, 0.17, 1.2, 0.14, 0.1, TEAL);
      put(kit.paint, mid + side * (len / 2 - 0.7), 5.6, 0.17, 1.2, 0.14, 0.1, TEAL);
      for (let y = 1.2; y < top; y += 1.7) put(kit.glass, mid + side * (p.door / 2 + 0.75), y, 0.18, 0.8, 1.3, 1);
    }
    put(mosaics, mid, top - 0.25, 0.1, p.door, 0.8, 0.5);
    put(kit.metal, mid, 3.1, 0, p.door, 0.16, 0.2, "#2b3036");
    put(kit.metal, mid, (3.1 + top) / 2, 0, p.door, top - 3.2, 0.06, "#26343f");
    for (const k of [-0.25, 0, 0.25]) put(kit.metal, mid + k * p.door, (3.1 + top) / 2, 0.06, 0.07, top - 3.2, 0.06, "#8fa3ad");
    for (let y = 4.4; y < top; y += 1.3) put(kit.metal, mid, y, 0.06, p.door, 0.07, 0.06, "#8fa3ad");
    const nx = uz * out;
    const nz = -ux * out;
    sign(scene, p.letter, ax + ux * (mid + 3.6) + nx * 0.2, 3, az + uz * (mid + 3.6) + nz * 0.2, Math.atan2(nx, nz), 1.5, "#22252b", 2);
    // Wide steps in front are only drawn: they are low enough to walk over.
    for (let i = 0; i < 2; i++) put(kit.trim, mid, 0.06 - i * 0.03, 1 + i, len * 0.7, 0.12, 2 + i, "#d8cfbd");
  }

  mosaics.build(scene, mosaic, true);

  // Turquoise domes.
  const teal = new THREE.MeshStandardMaterial({ color: "#58b9bd", roughness: 0.35 });
  const deep = new THREE.MeshStandardMaterial({ color: "#1f4f9c", roughness: 0.2, metalness: 0.4 });
  for (const { at: [x, z], radius: q, y } of campus.domes as Array<{ at: Pt; radius: number; y: number }>) {
    add(new THREE.CylinderGeometry(q * 0.86, q * 0.86, 3.2, 24).translate(x, y + 1.6, z), deep, true);
    add(new THREE.CylinderGeometry(q * 1.06, q * 1.06, 0.4, 32).translate(x, y + 3.3, z), teal, true);
    add(new THREE.CylinderGeometry(q, q, 0.4, 32).translate(x, y + 0.2, z), teal, true);
    add(new THREE.SphereGeometry(q, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, y + 3.4, z), teal, true);
    for (let i = 0; i < 12; i++) {
      const a = (i * Math.PI) / 6;
      kit.trim.add(x + Math.cos(a) * q * 0.93, y + 1.7, z + Math.sin(a) * q * 0.93, 0.3, 3, 0.4, -a, "#7fd0cf");
      add(new THREE.TorusGeometry(q + 0.02, 0.05, 6, 20, Math.PI / 2).rotateY(-a).translate(x, y + 3.4, z), kit2white);
    }
  }

  // Gardens: fountains, round beds, hedges, the big tree's seat and FAST NU written in plants.
  const water = new THREE.MeshStandardMaterial({ color: "#2f7f9c", roughness: 0.04, metalness: 0.35, envMapIntensity: 1.8 });
  const tile = new THREE.MeshStandardMaterial({ color: "#1d4f86", roughness: 0.25 });
  const poolSide = surface("mosaic", { side: THREE.BackSide });
  const red = new THREE.MeshStandardMaterial({ color: "#a8453a", roughness: 0.8 });
  const white = new THREE.MeshStandardMaterial({ color: "#e9e4d8", roughness: 0.6 });
  const pools: THREE.Mesh[] = [];
  const falls: Parameters<typeof fallingWater>[0] = [];
  const hedge = new Boxes();
  const flowers = new Boxes();
  for (const { at: [x, z], radius: q } of campus.fountains as Array<{ at: Pt; radius: number }>) {
    const ring = new THREE.Shape(circle(0, 0, q, 8).map(([a, b]) => new THREE.Vector2(a, b)));
    ring.holes.push(new THREE.Path(circle(0, 0, q - 0.5, 8).reverse().map(([a, b]) => new THREE.Vector2(a, b))));
    add(new THREE.ExtrudeGeometry(ring, { depth: 0.45, bevelEnabled: false }).rotateX(-Math.PI / 2).translate(x, 0, z), red, true);
    add(flat(circle(x, z, q - 0.45, 8), 0.12), tile);
    add(walls([...circle(x, z, q - 0.44, 8)], 0.1, 0.44), poolSide);
    const pool = new THREE.Mesh(flat(circle(x, z, q - 0.45, 8), 0.36), water);
    pools.push(pool);
    scene.add(pool);
    for (const [y, w] of [[0.9, 0.9], [1.6, 0.6], [2.2, 0.35]] as const) {
      add(new THREE.CylinderGeometry(w, w * 0.35, 0.22, 20).translate(x, y, z), white, true);
    }
    falls.push({ x, z, from: 2.3, to: 1.7, r0: 0.34, r1: 0.5 }, { x, z, from: 1.7, to: 1, r0: 0.6, r1: 0.8 }, { x, z, from: 1, to: 0.36, r0: 0.9, r1: 1.25 });
    add(new THREE.CylinderGeometry(0.12, 0.2, 2.5, 12).translate(x, 1.25, z), white, true);
    for (let i = 0; i < 10; i++) { // red flower pots around the rim
      const a = ((i + 0.5) * Math.PI) / 5;
      const [px, pz] = [x + Math.cos(a) * (q + 1), z + Math.sin(a) * (q + 1)];
      kit.paint.add(px, 0.2, pz, 0.4, 0.4, 0.4, a, "#b5402f");
      flowers.add(px, 0.55, pz, 0.6, 0.5, 0.6, a, "#47692f");
      flowers.add(px, 0.8, pz, 0.25, 0.2, 0.25, a, "#d8b23a");
    }
  }
  const bush = (x: number, z: number, w: number, h: number, d: number, turn = 0) => {
    hedge.add(x, h / 2, z, w * 1.35, h * 1.05, d * 1.15, turn, new THREE.Color().setHSL(0.27 + rnd() * 0.05, 0.4, 0.4 + rnd() * 0.12));
  };
  for (const { at: [x, z], radius: q } of campus.roundBeds as Array<{ at: Pt; radius: number }>) {
    for (const [a, tone] of [[q, red], [q - 1.6, red]] as const) add(new THREE.TorusGeometry(a, 0.16, 6, 48).rotateX(Math.PI / 2).translate(x, 0.12, z), tone);
    for (let i = 0; i < 150; i++) {
      const a = (i * Math.PI) / 75;
      const out = q - 0.8 + (rnd() - 0.5) * 0.9;
      const bloom = i % 2 === 0;
      flowers.add(x + Math.cos(a) * out, bloom ? 0.3 : 0.14, z + Math.sin(a) * out, bloom ? 0.17 : 0.36, bloom ? 0.14 : 0.3, bloom ? 0.17 : 0.36, a, bloom ? ["#f3f1ea", "#d8b23a", "#c4483c"][(i / 2) % 3]! : "#47692f");
    }
    for (let i = 0; i < 150; i++) { // a conifer, as drooping tufts in rings that get smaller
      const up = i / 150;
      const a = i * 2.4;
      const out = (1 - up) * 1.75 + 0.05;
      hedge.add(x + Math.cos(a) * out * 0.72, 0.9 + up * 5.6, z + Math.sin(a) * out * 0.72, 0.62 - up * 0.3, 0.42, out * 1.1 + 0.2, Math.PI / 2 - a, new THREE.Color().setHSL(0.31, 0.35, 0.2 + rnd() * 0.1), 0.45);
    }
    add(new THREE.CylinderGeometry(0.16, 0.2, 1, 8).translate(x, 0.5, z), bark, true);
  }
  for (const { from: [ax, az], to: [bx, bz] } of campus.hedges as Array<{ from: Pt; to: Pt }>) {
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.round(len / 0.9);
    for (let i = 0; i < n; i++) bush(ax + ((bx - ax) * (i + 0.5)) / n, az + ((bz - az) * (i + 0.5)) / n, len / n + 0.05, 0.5 + rnd() * 0.08, 0.6, Math.atan2(-(bz - az), bx - ax));
  }
  const FONT: Record<string, string> = { // 5 across, 6 down
    F: "111111000011110100001000010000", A: "011101000110001111111000110001", S: "011111000001110000010000111110", T: "111110010000100001000010000100", N: "100011100110101100111000110001", U: "100011000110001100011000101110",
  };
  const { text, at: [tx, tz], cell } = campus.hedgeText as { text: string; at: Pt; cell: number };
  [...text].forEach((ch, k) => [...(FONT[ch] ?? "")].forEach((on, i) => {
    if (on === "1") bush(tx + (k * 6 + (i % 5) - text.length * 3) * cell, tz + (Math.floor(i / 5) - 3) * cell, cell * 0.98, 0.42, cell * 0.98);
  }));
  hedge.build(scene, surface("grass", { roughness: 1 }), true, clump(2, 0.62, 0.16));
  flowers.build(scene, new THREE.MeshStandardMaterial({ roughness: 0.8 }), true, clump(1, 0.6, 0.3));
  {
    const { at: [x, z], radius: q } = campus.wisdomTree as { at: Pt; radius: number };
    add(prism(circle(x, z, q, 24), 0, 0.5), surface("plaster", { color: "#a5604c" }), true);
    add(new THREE.CylinderGeometry(q + 1.6, q + 1.6, 0.1, 40).translate(x, 0.05, z), ground.paving);
  }

  for (const { at: [x, z], radius: q } of campus.gazebos as Array<{ at: Pt; radius: number }>) {
    add(new THREE.ConeGeometry(q + 0.75, 1.3, 8).rotateY(Math.PI / 8).translate(x, 3.5, z), new THREE.MeshStandardMaterial({ color: "#5f9e84", roughness: 0.6, flatShading: true }), true);
    add(new THREE.CylinderGeometry(0.55, 0.55, 0.5, 8).translate(x, 4.2, z), kit2white, true);
    add(new THREE.ConeGeometry(0.8, 0.5, 8).translate(x, 4.7, z), new THREE.MeshStandardMaterial({ color: "#5f9e84", roughness: 0.6, flatShading: true }), true);
    add(new THREE.CylinderGeometry(q + 0.6, q + 0.6, 0.1, 8).translate(x, 0.04, z), ground.paving);
    const rim = circle(x, z, q, 8);
    rim.forEach(([ax, az], i) => { // rails between the posts, open at the front
      if (i === 5 || i === 1) return;
      const [bx, bz] = rim[(i + 1) % 8]!;
      for (const y of [0.45, 0.9]) kit.trim.add((ax + bx) / 2, y, (az + bz) / 2, Math.hypot(bx - ax, bz - az), 0.07, 0.07, Math.atan2(-(bz - az), bx - ax), CREAM);
    });
  }

  // Perimeter wall and gates.
  map.boundary.forEach(([ax, az], i) => {
    const [bx, bz] = map.boundary[(i + 1) % map.boundary.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    const turn = Math.atan2(-(bz - az), bx - ax);
    kit.trim.add((ax + bx) / 2, 1.1, (az + bz) / 2, len, 2.2, 0.35, turn, TRIM);
    kit.trim.add((ax + bx) / 2, 2.3, (az + bz) / 2, len, 0.2, 0.6, turn, CREAM);
    for (let s = 0; s < len; s += 6) kit.trim.add(ax + ((bx - ax) * s) / len, 1.35, az + ((bz - az) * s) / len, 0.6, 2.7, 0.6, turn, CREAM);
  });
  for (const g of campus.gates) {
    const [x, z] = g.center as Pt;
    for (const s of [-6, 6]) kit.trim.add(x + s, 3, z, 1.4, 6, 1.6, 0, CREAM);
    kit.trim.add(x, 6.2, z, 15, 1.5, 1.8, 0, CREAM);
    kit.metal.add(x, 1.3, z + 0.3, 10.6, 2.6, 0.2, 0, "#1c3f73");
    sign(scene, `FAST-NUCES  ${g.name}`, x, 6.2, z + 0.95, 0, 1.2, "#1b3f78", 12);
  }

  const lampHeads = new Boxes();
  // Street lamps: the bulbs are brighter than white, which is what makes them bloom.
  for (const [x, z] of map.lamps) {
    kit.metal.add(x, 2.5, z, 0.12, 5, 0.12, 0, "#3a3f45");
    kit.metal.add(x, 5.05, z, 0.9, 0.1, 0.35, 0, "#3a3f45");
    lampHeads.add(x, 4.96, z, 0.7, 0.08, 0.25);
  }

  const paintMat = new THREE.MeshStandardMaterial({ roughness: 0.55 });
  const room = {
    trim: indoors(surface("plaster")), paint: indoors(paintMat.clone()), metal: indoors(new THREE.MeshStandardMaterial({ roughness: 0.4, metalness: 0.35 })),
    ceiling: indoors(surface("panels")), glow: new THREE.MeshBasicMaterial(),
  };
  const groups = [...floors].map(([key, k]) => {
    const [id, f] = key.split("/") as [string, string];
    const b = map.buildings.find((x) => x.id === id)!;
    const g = new THREE.Group();
    k.trim.build(g, room.trim, true);
    k.paint.build(g, room.paint, true);
    k.metal.build(g, room.metal, false);
    k.floor.build(g, tiles, false);
    k.ceiling.build(g, room.ceiling, true);
    k.glow.build(g, room.glow, false);
    scene.add(g);
    const xs = b.poly.map((p) => p[0]);
    const zs = b.poly.map((p) => p[1]);
    return { g, y: Number(f) * b.storey, storey: b.storey, floor: Number(f), x0: Math.min(...xs), x1: Math.max(...xs), z0: Math.min(...zs), z1: Math.max(...zs) };
  });
  const lamps = { value: 1 };
  const bulbs = new THREE.MeshBasicMaterial({ color: new THREE.Color(4.6, 2.9, 1.2) });
  roofs.build(scene, roof, true);
  kit.trim.build(scene, plaster, true);
  kit.floor.build(scene, surface("tiles"), false);
  kit.glass.build(scene, windowGlass({ value: 0 }, daylight), false, Boxes.pane);
  kit.lit.build(scene, windowGlass(lamps, daylight), false, Boxes.pane);
  lampHeads.build(scene, bulbs, false);
  kit.paint.build(scene, paintMat, true);
  kit.metal.build(scene, new THREE.MeshStandardMaterial({ roughness: 0.45, metalness: 0.5 }), true);

  // Trees inside (solid) and a forest belt outside (scenery).
  const outside: Pt[] = [];
  while (outside.length < 420) {
    const a = rnd() * Math.PI * 2;
    const r = 130 + rnd() * 420;
    const [x, z] = [Math.cos(a) * r * 1.2, Math.sin(a) * r];
    if (x > -170 && x < 182 && z > -119 && z < 112) continue;
    if (Math.abs(z - 95) < 12) continue;
    outside.push([x, z]);
  }
  const crown = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, map: treeTexture(), alphaTest: 0.45, side: THREE.DoubleSide });
  // Both sides of a leaf card take the crown's light; by default the back would turn dark.
  const wind = { value: 0 };
  const sunlight = { value: 1 };
  crown.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uTime: wind, uSunlight: sunlight, uSun: { value: SUN_DIR } });
    s.vertexShader = `uniform float uTime;\n${s.vertexShader}`.replace("#include <begin_vertex>", /* glsl */ `
      #include <begin_vertex>
      {
        vec2 root = instanceMatrix[3].xz;
        float bend = max(0.0, position.y - 2.0) * 0.012;
        transformed.xz += bend * vec2(sin(uTime * 0.9 + root.x * 0.11), cos(uTime * 0.7 + root.y * 0.13));
        transformed.y += step(2.2, position.y) * 0.02 * sin(uTime * 3.2 + position.x * 4.0 + position.z * 5.0 + root.x);
      }`);
    s.fragmentShader = `uniform float uSunlight; uniform vec3 uSun;\n${s.fragmentShader}`
      .replace("#include <normal_fragment_begin>", "#include <normal_fragment_begin>\nnormal = normalize(vNormal);")
      // Leaves glow when the sun is behind them. Only leaves: they are the green parts.
      .replace("#include <lights_fragment_end>", /* glsl */ `
        #include <lights_fragment_end>
        float leaf = step(diffuseColor.r, diffuseColor.g * 0.97);
        float behind = pow(saturate(dot(-geometryViewDir, normalize((viewMatrix * vec4(uSun, 0.0)).xyz))), 3.0);
        reflectedLight.directDiffuse += leaf * diffuseColor.rgb * vec3(1.5, 1.35, 0.45) * (0.10 + 0.9 * behind) * uSunlight;`);
  };
  const tone = () => new THREE.Color().setHSL(0.1 + rnd() * 0.12, 0.25, 0.75 + rnd() * 0.2);
  /** One draw call for every crown shape. */
  const plant = (all: Array<{ x: number; y: number; z: number; turn: number; wide: number; tall: number; color: THREE.Color }>, near: boolean) =>
    CROWNS.map((blobs, k) => {
      const mine = all.filter((_, i) => i % CROWNS.length === k);
      const mesh = new THREE.InstancedMesh(treeGeometry(blobs, false, !near), crown, mine.length);
      mine.forEach((t, i) => { place(mesh, i, t.x, t.y, t.z, t.turn, t.wide, t.tall); mesh.setColorAt(i, t.color); });
      mesh.castShadow = mesh.receiveShadow = near;
      scene.add(mesh);
      return mesh;
    });
  plant(map.trees.map((t) => ({ x: t.x, y: 0, z: t.z, turn: t.turn, wide: t.scale * (0.92 + rnd() * 0.2), tall: t.scale * (0.9 + rnd() * 0.25), color: tone() })), true);
  const [wx, wz] = campus.wisdomTree.at as Pt;
  const wisdom = new THREE.InstancedMesh(treeGeometry(WISDOM, true), crown, 1);
  place(wisdom, 0, wx, 0, wz, 0, 1);
  wisdom.setColorAt(0, new THREE.Color(2.1, 1.12, 0.85)); // turns the green of the leaf picture into gold
  wisdom.castShadow = wisdom.receiveShadow = true;
  scene.add(wisdom);
  // Trees beyond the wall are only scenery: no shadows, which saves a lot of drawing.
  const beyond = plant(outside.map(([x, z]) => ({ x, y: 0, z, turn: rnd() * 6, wide: 1.1 + rnd() * 1.1, tall: 1.1 + rnd() * 1.1, color: tone() })), false);

  const paints = ["#e8e8e6", "#d9dadb", "#9aa0a6", "#24272b", "#7d1f24", "#24406b", "#f2f1ec"];
  const cars = new THREE.InstancedMesh(carGeometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.1, envMap: scene.environment, envMapIntensity: 0.4 }), map.cars.length);
  map.cars.forEach((c, i) => {
    place(cars, i, c.x, 0.03, c.z, c.turn, 1);
    cars.setColorAt(i, new THREE.Color(paints[Math.floor(c.tint * paints.length)]));
  });
  cars.castShadow = cars.receiveShadow = true;
  scene.add(cars);

  const grass = grassField(scene, lawns, maxGrass);

  const splash = fallingWater(falls);
  scene.add(...splash.mesh);
  const eight = new THREE.ShapeGeometry(new THREE.Shape(circle(0, 0, 1, 8).map(([a, b]) => new THREE.Vector2(a, b))));
  const ponds = (campus.fountains as Array<{ at: Pt; radius: number }>).map(({ at: [x, z], radius }) => ({ x, y: 0.36, z, w: radius - 0.45, d: radius - 0.45 }));
  const lobbies = map.buildings.flatMap((b) => (b.plans[0]?.rooms ?? []).filter((q) => q.type === "lobby").map(({ rect: [x0, z0, x1, z1] }) => ({ x: (x0 + x1) / 2, y: 0.125, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0 })));
  const mirrors = new Mirrors(scene, ponds, eight, pools, lobbies, SUN_DIR, [grass.mesh, ...beyond]);

  const night = buildNight(scene, map.lamps);
  const dust = buildDust(scene);
  const day = { env: scene.environmentIntensity, fog: (scene.fog as THREE.FogExp2).color.clone(), sun: sun.intensity };

  const focusStep = 2; // move the shadow window in steps, or shadow edges shimmer
  return {
    sun,
    setMirrors(on) {
      mirrors.on = on;
    },
    setGrass(count) {
      grass.mesh.count = Math.min(count, maxGrass);
      grass.mesh.visible = count > 0;
    },
    setNight(on) {
      sky.visible = !on;
      night.visible = on;
      scene.environmentIntensity = on ? 0.035 : day.env;
      for (const m of indoor) m.envMapIntensity = on ? 0.006 : 0.2;
      daylight.value = on ? 0.012 : 1;
      sunlight.value = on ? 0.01 : 1;
      sun.color.set(on ? "#8fb0ff" : SUN_COLOR);
      sun.intensity = on ? 0.34 : day.sun;
      const fog = scene.fog as THREE.FogExp2;
      fog.color.copy(on ? new THREE.Color("#060a14") : day.fog);
      fog.density = on ? 0.009 : 0.0016;
      room.glow.color.setScalar(on ? 0.02 : 1);
      for (const h of ridge) h.visible = !on;
      dust.setNight(on);
      mirrors.setNight(on);
      splash.light.value = on ? 0.06 : 1;
    },
    update(time, focus) {
      grass.time.value = wind.value = time;
      dust.update(time, focus);
      mirrors.update(time, focus);
      splash.time.value = time;
      for (const [i, p] of pools.entries()) p.position.y = Math.sin(time * 1.7 + i) * 0.012;
      sun.target.position.set(Math.round(focus.x / focusStep) * focusStep, 0, Math.round(focus.z / focusStep) * focusStep);
      sun.position.copy(sun.target.position).addScaledVector(SUN_DIR, 200);
      for (const f of groups) {
        const away = Math.hypot(Math.max(f.x0 - focus.x, 0, focus.x - f.x1), Math.max(f.z0 - focus.z, 0, focus.z - f.z1));
        // From inside: this floor and its neighbours. From outside: the ground floor, through its doors.
        const near = focus.y > f.y - f.storey * 1.1 && focus.y < f.y + f.storey * 2;
        f.g.visible = near && away < (f.floor === 0 ? 45 : 14);
      }
    },
  };
}

/** Moon, stars, and a pool of light on the ground under every lamp. */
function buildNight(scene: THREE.Scene, lamps: Pt[]): THREE.Group {
  const g = new THREE.Group();
  g.visible = false;
  const rnd = seededRandom(4);
  const pos: number[] = [];
  for (let i = 0; i < 1400; i++) {
    const a = rnd() * Math.PI * 2;
    const y = rnd() ** 1.4;
    const flatR = Math.sqrt(1 - y * y);
    pos.push(Math.cos(a) * flatR * 3000, y * 3000 + 40, Math.sin(a) * flatR * 3000);
  }
  const stars = new THREE.BufferGeometry();
  stars.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.add(new THREE.Points(stars, new THREE.PointsMaterial({ color: "#cfdcff", size: 2.2, sizeAttenuation: false, fog: false, transparent: true, opacity: 0.8 })));
  const dome = new THREE.Mesh(new THREE.SphereGeometry(3400, 24, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    vertexShader: "varying vec3 p; void main() { p = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "varying vec3 p; void main() { gl_FragColor = vec4(mix(vec3(0.030, 0.034, 0.060), vec3(0.004, 0.007, 0.020), smoothstep(-0.05, 0.6, p.y)), 1.0); }",
  }));
  dome.renderOrder = 10;
  g.add(dome);
  const moon = new THREE.Mesh(new THREE.CircleGeometry(70, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(2.2, 2.4, 2.9), fog: false }));
  moon.position.copy(SUN_DIR).multiplyScalar(2800);
  moon.lookAt(0, 0, 0);
  g.add(moon);
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const c = canvas.getContext("2d")!;
  const fade = c.createRadialGradient(64, 64, 2, 64, 64, 64);
  fade.addColorStop(0, "#ffffff");
  fade.addColorStop(0.35, "#6a6a6a");
  fade.addColorStop(1, "#000000");
  c.fillStyle = fade;
  c.fillRect(0, 0, 128, 128);
  const mat = new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(canvas), color: new THREE.Color(0.55, 0.34, 0.14), blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4 });
  const pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), mat, lamps.length);
  lamps.forEach(([x, z], i) => place(pools, i, x, 0.13, z, 0, 1));
  g.add(pools);
  scene.add(g);
  return g;
}

/** Specks in the air, moved entirely by the graphics chip: dust in the sun by day, fireflies at night. */
function buildDust(scene: THREE.Scene): { setNight(on: boolean): void; update(time: number, focus: THREE.Vector3): void } {
  const n = 700;
  const seeds = new Float32Array(n * 3).map(() => Math.random());
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(seeds, 3));
  const uniforms = { uTime: { value: 0 }, uFocus: { value: new THREE.Vector3() }, uNight: { value: 0 } };
  const mat = new THREE.ShaderMaterial({
    uniforms, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: /* glsl */ `
      uniform float uTime, uNight;
      uniform vec3 uFocus;
      varying float vShine;
      void main() {
        vec3 box = vec3(36.0, 9.0, 36.0);
        vec3 drift = vec3(sin(uTime * 0.13 + position.y * 40.0), uTime * 0.02 + sin(uTime * 0.4 + position.x * 60.0) * 0.1, cos(uTime * 0.11 + position.x * 50.0)) * 0.6;
        // The box follows you: specks that leave one side come back on the other.
        vec3 p = mod(position * box + drift - uFocus, box) - box * 0.5 + uFocus;
        vec4 v = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * v;
        float blink = smoothstep(0.55, 1.0, sin(uTime * (0.7 + position.z) + position.x * 90.0));
        vShine = mix(0.22, blink * step(position.y, 0.4), uNight) * smoothstep(18.0, 8.0, length(v.xyz)) * smoothstep(0.4, 1.5, -v.z);
        gl_PointSize = mix(26.0, 42.0, uNight) * (0.5 + position.y * 0.5) / max(0.5, -v.z);
      }`,
    fragmentShader: /* glsl */ `
      uniform float uNight;
      varying float vShine;
      void main() {
        float soft = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
        gl_FragColor = vec4(mix(vec3(1.0, 0.8, 0.5), vec3(2.6, 3.4, 0.7), uNight) * soft * vShine, 1.0);
      }`,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  scene.add(points);
  return {
    setNight(on) { uniforms.uNight.value = on ? 1 : 0; },
    update(time, focus) {
      uniforms.uTime.value = time;
      uniforms.uFocus.value.copy(focus);
    },
  };
}
