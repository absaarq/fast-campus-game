// Turns campus.json into plain shapes. Browser and server both run this,
// so what you see and what you bump into always match.
import campus from "../map/campus.json" with { type: "json" };

export type Pt = [number, number];
/** x0, z0, x1, z1 */
export type Rect = [number, number, number, number];
type Dir = "n" | "s" | "e" | "w";

export interface Door { edge: number; at: number; width: number; floors: number[] }
export interface Building {
  id: string;
  name: string;
  letter: string;
  style: string;
  height: number;
  floors: number;
  /** Height of one floor. */
  storey: number;
  signEdge: number;
  poly: Pt[];
  open: boolean;
  doors: Door[];
  /** Windows without glass, to jump out of. */
  windows: Door[];
  /** What is on each floor, ground floor first. */
  plans: Plan[];
}
export interface Plan { inner: Wall[]; rooms: Room[] }
export interface Wall { a: Pt; b: Pt; doors: Array<{ at: number; width: number }> }
export interface Room { type: string; rect: Rect }
/** A box standing on the floor at height y. Everything here is solid. */
export interface Furniture { kind: "desk" | "pc" | "shelf" | "crate" | "counter" | "table" | "column" | "teacher" | "study" | "picnic" | "solar" | "bench" | "basin" | "stall"; x: number; z: number; y: number; w: number; d: number; h: number; key: string }
export interface Tree { x: number; z: number; scale: number; turn: number }
export interface Car { x: number; z: number; turn: number; tint: number }

/** A plain box that is drawn exactly where it is solid. key names the floor it is inside of, if any. */
export interface Block { kind: "step" | "slab" | "deck" | "rail" | "post" | "cover" | "wall" | "parapet" | "roof" | "carport"; x: number; z: number; w: number; d: number; y0: number; y1: number; key: string }

/** Like Block, for shapes with corners: spiral steps and the panels around the main doors. */
export interface Prism { kind: "tread" | "spiralRail" | "portal" | "canopy"; poly: Pt[]; y0: number; y1: number }

/** A solid upright prism: an outline from base up to height. A raised base (upper floors, door tops) lets you walk under. */
export interface Solid { poly: Pt[]; base: number; height: number; minX: number; maxX: number; minZ: number; maxZ: number }

export interface Snack { kind: "chai" | "samosa" | "biryani"; x: number; y: number; z: number }
export interface Layout {
  buildings: Building[];
  trees: Tree[];
  lamps: Pt[];
  cars: Car[];
  furniture: Furniture[];
  blocks: Block[];
  prisms: Prism[];
  solids: Solid[];
  /** The same solids sorted into squares of CELL metres, so checking one spot does not visit them all. */
  grid: Map<number, Solid[]>;
  boundary: Pt[];
  spawns: Pt[];
  snacks: Snack[];
}

export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function rect(x: number, z: number, w: number, d: number): Pt[] {
  return [[x - w / 2, z - d / 2], [x + w / 2, z - d / 2], [x + w / 2, z + d / 2], [x - w / 2, z + d / 2]];
}

export function circle(x: number, z: number, r: number, sides = 12): Pt[] {
  return Array.from({ length: sides }, (_, i) => [x + Math.cos((i * 2 * Math.PI) / sides) * r, z + Math.sin((i * 2 * Math.PI) / sides) * r] as Pt);
}

function solid(poly: Pt[], height: number, base = 0): Solid {
  const xs = poly.map((p) => p[0]);
  const zs = poly.map((p) => p[1]);
  return { poly, base, height, minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
}

function along(row: { from: number[]; to: number[]; spacing: number }): Pt[] {
  const [ax, az] = row.from as Pt;
  const [bx, bz] = row.to as Pt;
  const n = Math.floor(Math.hypot(bx - ax, bz - az) / row.spacing);
  return Array.from({ length: n + 1 }, (_, i) => [ax + ((bx - ax) * i) / (n || 1), az + ((bz - az) * i) / (n || 1)] as Pt);
}

export const DOOR_HEIGHT = 2.7;
/** Open windows upstairs, from sill to top. Jump to get through: the sill is too high to step onto, the top clears a full jump. */
export const WINDOW = { y0: 0.9, y1: 3.2, width: 2.2 };
const WALL = 0.3;
/** Thickness of the floor between two storeys. */
const SLAB = 0.3;
const RAIL = 1.05;
const STEP_RISE = 0.25;

/** Splits a wall into the stretches between its doors: [start, end] in metres along it. */
export function stretches(len: number, doors: Array<{ at: number; width: number }>): Pt[] {
  const out: Pt[] = [];
  let from = 0;
  for (const d of [...doors].sort((p, q) => p.at - q.at)) {
    out.push([from, d.at - d.width / 2]);
    from = d.at + d.width / 2;
  }
  out.push([from, len]);
  return out.filter(([s, e]) => e - s > 0.01);
}

/** The slab of wall between two distances along a line. It sits on the right-hand side, or centred for inner walls. */
function wallSlab(a: Pt, b: Pt, from: number, to: number, centred: boolean): Pt[] {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / len, (b[1] - a[1]) / len];
  const [near, far] = centred ? [-WALL / 2, WALL / 2] : [0, WALL];
  const at = (s: number, o: number): Pt => [a[0] + ux * s - uz * o, a[1] + uz * s + ux * o];
  return [at(from, near), at(to, near), at(to, far), at(from, far)];
}

function buildingSolids(b: Building): Solid[] {
  if (!b.open) return [solid(b.poly, b.height)];
  const out: Solid[] = [];
  b.plans.forEach((plan, f) => {
    const y = f * b.storey;
    const top = y + b.storey;
    const wall = (a: Pt, c: Pt, doors: Array<{ at: number; width: number; top?: number }>, centred: boolean) => {
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      for (const [s, e] of stretches(len, doors)) out.push(solid(wallSlab(a, c, s, e, centred), top, y));
      for (const d of doors) out.push(solid(wallSlab(a, c, d.at - d.width / 2, d.at + d.width / 2, centred), top, y + (d.top ?? DOOR_HEIGHT)));
    };
    b.poly.forEach((p, i) => {
      const q = b.poly[(i + 1) % b.poly.length]!;
      const here = (d: Door) => d.edge === i && d.floors.includes(f);
      const windows = b.windows.filter(here);
      wall(p, q, [...b.doors.filter(here), ...windows.map((w) => ({ ...w, top: WINDOW.y1 }))], false);
      for (const w of windows) out.push(solid(wallSlab(p, q, w.at - w.width / 2, w.at + w.width / 2, false), y + WINDOW.y0, y));
    });
    for (const w of plan.inner) wall(w.a, w.b, w.doors, true);
  });
  return out;
}

const box = (kind: Block["kind"], [x0, z0, x1, z1]: Rect, y0: number, y1: number, key = ""): Block =>
  ({ kind, x: (x0 + x1) / 2, z: (z0 + z1) / 2, w: x1 - x0, d: z1 - z0, y0, y1, key });

/** What is left of some rectangles after cutting one out: how floors get their stairwells. */
export function cutOut(rects: Rect[], [hx0, hz0, hx1, hz1]: Rect): Rect[] {
  return rects.flatMap(([x0, z0, x1, z1]): Rect[] => {
    if (hx0 >= x1 || hx1 <= x0 || hz0 >= z1 || hz1 <= z0) return [[x0, z0, x1, z1]];
    const [mz0, mz1] = [Math.max(z0, hz0), Math.min(z1, hz1)];
    const parts: Rect[] = [[x0, z0, x1, mz0], [x0, mz1, x1, z1], [x0, mz0, hx0, mz1], [hx1, mz0, x1, mz1]];
    return parts.filter(([a, b, c, d]) => c - a > 0.01 && d - b > 0.01);
  });
}

/**
 * A straight flight filling a rectangle, climbing towards dir. Each tread is a thin box, so you can pass underneath.
 */
function flight([x0, z0, x1, z1]: Rect, dir: Dir, y0: number, y1: number, key: string): Block[] {
  const n = Math.round((y1 - y0) / STEP_RISE);
  return Array.from({ length: n }, (_, i) => {
    const top = y0 + ((i + 1) * (y1 - y0)) / n;
    const [s, e] = [i / n, (i + 1) / n];
    const w = x1 - x0;
    const d = z1 - z0;
    const r: Rect = dir === "e" ? [x0 + w * s, z0, x0 + w * e, z1] : dir === "w" ? [x1 - w * e, z0, x1 - w * s, z1]
      : dir === "s" ? [x0, z0 + d * s, x1, z0 + d * e] : [x0, z1 - d * e, x1, z1 - d * s];
    return box("step", r, Math.max(y0, top - 0.4), top, key);
  });
}

const LANDING = 1.6;
/**
 * A stairwell from the ground to the top floor or the roof: up one side, turn on a landing, back up the other side.
 * dir is the way you face on the first flight; you enter from the opposite side.
 */
function stairwell(b: Building, [x0, z0, x1, z1]: Rect, dir: Dir, toRoof: boolean): Block[] {
  const out: Block[] = [];
  const alongX = dir === "e" || dir === "w";
  const mid = alongX ? (z0 + z1) / 2 : (x0 + x1) / 2;
  const [gap, thick] = [0.08, 0.15];
  const flights: Rect = dir === "e" ? [x0, z0, x1 - LANDING, z1] : dir === "w" ? [x0 + LANDING, z0, x1, z1] : dir === "s" ? [x0, z0, x1, z1 - LANDING] : [x0, z0 + LANDING, x1, z1];
  const landing = cutOut([[x0, z0, x1, z1]], flights)[0]!;
  const first: Rect = alongX ? [flights[0], z0, flights[2], mid - gap] : [x0, flights[1], mid - gap, flights[3]];
  const second: Rect = alongX ? [flights[0], mid + gap, flights[2], z1] : [mid + gap, flights[1], x1, flights[3]];
  const spine: Rect = alongX ? [flights[0], mid - gap, flights[2], mid + gap] : [mid - gap, flights[1], mid + gap, flights[3]];
  const back = { e: "w", w: "e", n: "s", s: "n" }[dir] as Dir;
  const sides: Rect[] = [
    alongX ? [x0, z0 - thick, x1, z0] : [x0 - thick, z0, x0, z1],
    alongX ? [x0, z1, x1, z1 + thick] : [x1, z0, x1 + thick, z1],
    dir === "e" ? [x1, z0 - thick, x1 + thick, z1 + thick] : dir === "w" ? [x0 - thick, z0 - thick, x0, z1 + thick]
      : dir === "s" ? [x0 - thick, z1, x1 + thick, z1 + thick] : [x0 - thick, z0 - thick, x1 + thick, z0],
  ];
  for (let f = 0; f < b.floors; f++) {
    const y = f * b.storey;
    const half = y + b.storey / 2;
    const key = `${b.id}/${f}`;
    for (const s of sides) out.push(box("wall", s, y, y + b.storey, key));
    if (f === b.floors - 1 && !toRoof) break;
    out.push(...flight(first, dir, y, half, key), ...flight(second, back, half, y + b.storey, key));
    out.push(box("slab", landing, half - 0.3, half, key));
    out.push(box("rail", spine, y, y + b.storey, key));
  }
  const top = toRoof ? b.height : b.height - b.storey;
  if (toRoof) {
    // The little house on the roof that the stairs come out of.
    for (const s of sides) out.push(box("parapet", s, top, top + 2.9));
    out.push(box("roof", [x0 - 0.5, z0 - 0.5, x1 + 0.5, z1 + 0.5], top + 2.9, top + 3.1));
  }
  // Where the stairs end, a rail guards the open half of the well.
  const open: Rect = dir === "e" ? [x0 - 0.1, z0, x0, mid] : dir === "w" ? [x1, z0, x1 + 0.1, mid] : dir === "s" ? [x0, z0 - 0.1, mid, z0] : [x0, z1, mid, z1 + 0.1];
  out.push(box("rail", open, top, top + RAIL, toRoof ? "" : `${b.id}/${b.floors - 1}`));
  return out;
}

/** Floors and roof of an open building, with holes where the stairs pass. */
function slabs(b: Building, parts: Rect[], wells: Rect[], toRoof: boolean): Block[] {
  const left = wells.reduce(cutOut, parts);
  const out: Block[] = [];
  for (let f = 1; f < b.floors; f++) for (const r of left) out.push(box("slab", r, f * b.storey - SLAB, f * b.storey, `${b.id}/${f}`));
  for (const r of toRoof ? left : parts) out.push(box("roof", r, b.height - SLAB, b.height));
  b.poly.forEach(([ax, az], i) => {
    const [bx, bz] = b.poly[(i + 1) % b.poly.length]!;
    out.push(box("parapet", [Math.min(ax, bx) - 0.12, Math.min(az, bz) - 0.12, Math.max(ax, bx) + 0.12, Math.max(az, bz) + 0.12], b.height, b.height + 1));
  });
  return out;
}

/** Bridges, terraces and galleries: floors in the air with rails, one above another, posts below and a cover on top. */
function deck(d: { rect: number[]; ys: number[]; rails: string; posts?: number; cover?: number }): Block[] {
  const [x0, z0, x1, z1] = d.rect as Rect;
  const out: Block[] = [];
  const side = (s: string): Rect => s === "n" ? [x0, z0, x1, z0 + 0.12] : s === "s" ? [x0, z1 - 0.12, x1, z1] : s === "w" ? [x0, z0, x0 + 0.12, z1] : [x1 - 0.12, z0, x1, z1];
  for (const y of d.ys) {
    out.push(box("deck", [x0, z0, x1, z1], y - SLAB, y));
    for (const s of d.rails) out.push(box("rail", side(s), y, y + RAIL));
  }
  const top = d.ys.at(-1)! + (d.cover ?? 0);
  if (d.cover) out.push(box("cover", [x0 - 0.2, z0 - 0.2, x1 + 0.2, z1 + 0.2], top, top + 0.15));
  const long = x1 - x0 > z1 - z0;
  const len = long ? x1 - x0 : z1 - z0;
  const n = Math.max(1, Math.round((len - 0.5) / (d.posts || 5)));
  // Posts stand on the outer edges, the ones that have a rail.
  if (d.posts || d.cover) for (const s of d.rails) {
    if (long !== (s === "n" || s === "s")) continue;
    for (let i = 0; i <= n; i++) {
      const t = 0.25 + ((len - 0.5) * i) / n;
      const [px, pz] = long ? [x0 + t, s === "n" ? z0 + 0.2 : z1 - 0.2] : [s === "w" ? x0 + 0.2 : x1 - 0.2, z0 + t];
      out.push(box("post", [px - 0.2, pz - 0.2, px + 0.2, pz + 0.2], d.posts ? 0 : d.ys[0]!, top));
    }
  }
  return out;
}

const TURN = 16;
/** How many of the 16 wedges make the flat landing at every floor. */
const FLAT = 3;
/**
 * A spiral stair: one full turn per floor. exit is the direction (radians) of the balcony, whose edge is 5 cm past the
 * radius. At every floor a flat landing reaches the balcony along its whole width, without a rail in the way.
 */
function spiral(s: { at: number[]; radius: number; floors: number; storey: number; exit: number }): Prism[] {
  const [x, z] = s.at as Pt;
  const at = (a: number, r: number): Pt => [x + Math.cos(a) * r, z + Math.sin(a) * r];
  const wedge = (2 * Math.PI) / TURN;
  const half = (FLAT * wedge) / 2;
  const edge = (s.radius + 0.05) / Math.cos(half);
  const n = TURN - FLAT;
  const out: Prism[] = [{ kind: "tread", poly: circle(x, z, 0.35, 8), y0: 0, y1: s.floors * s.storey + RAIL }];
  for (let f = 0; f < s.floors; f++) {
    const y = f * s.storey;
    const up = y + s.storey;
    for (let i = 0; i < n; i++) {
      const a = s.exit + half + i * wedge;
      const top = y + ((i + 1) * s.storey) / (n + 1);
      out.push({ kind: "tread", poly: [at(a, 0.2), at(a, s.radius), at(a + wedge, s.radius), at(a + wedge, 0.2)], y0: Math.max(0, top - 0.3), y1: top });
      if (f || i) out.push({ kind: "spiralRail", poly: [at(a, s.radius - 0.1), at(a, s.radius), at(a + wedge, s.radius), at(a + wedge, s.radius - 0.1)], y0: top, y1: top + RAIL });
    }
    out.push({ kind: "tread", poly: [at(s.exit - half, 0.2), at(s.exit - half, edge), at(s.exit + half, edge), at(s.exit + half, 0.2)], y0: up - 0.3, y1: up });
  }
  // Nothing climbs on from the top landing, so a rail closes that side.
  const [a, y] = [s.exit + half, s.floors * s.storey];
  out.push({ kind: "spiralRail", poly: [at(a, 0.3), at(a, s.radius), at(a + 0.04, s.radius), at(a + 0.04, 0.3)], y0: y, y1: y + RAIL });
  return out;
}

/** Fills a room by type, always leaving a clear walkway of about two metres along its walls. */
function furnish(room: Room, y: number, key: string): Furniture[] {
  const out: Furniture[] = [];
  const [x0, z0, x1, z1] = room.rect;
  const [w, d] = [x1 - x0, z1 - z0];
  const [cx, cz] = [(x0 + x1) / 2, (z0 + z1) / 2];
  const add = (kind: Furniture["kind"], x: number, z: number, fw: number, fd: number, h: number) => out.push({ kind, x, z, y, w: fw, d: fd, h, key });
  const grid = (stepX: number, stepZ: number, margin: number, each: (x: number, z: number) => void) => {
    const nx = Math.max(1, Math.floor((w - margin * 2) / stepX) + 1);
    const nz = Math.max(1, Math.floor((d - margin * 2) / stepZ) + 1);
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) each(cx + (i - (nx - 1) / 2) * stepX, cz + (j - (nz - 1) / 2) * stepZ);
  };
  if (room.type === "class" || room.type === "lab") {
    grid(3.6, 2.1, 2.9, (x, z) => add(room.type === "lab" ? "pc" : "desk", x, z, 2, 0.6, 0.75));
    add("teacher", x0 + 1.4, z0 + 2.2, 0.7, 1.6, 0.8); // off-centre: some rooms have their door in the middle of this wall
  } else if (room.type === "library") grid(5, 2.9, 2.6, (x, z) => (x > cx ? add("study", x, z, 2.4, 1, 0.75) : add("shelf", x, z, 2.8, 0.55, 2.1)));
  else if (room.type === "study") grid(4.4, 3.4, 2.8, (x, z) => add("study", x, z, 2.4, 1, 0.75));
  else if (room.type === "washroom") {
    const long = Math.min(w - 4.5, 4.5);
    add("basin", x1 - 0.5 - long / 2, z1 - 0.6, long, 0.6, 0.85);
    for (let z = z0 + 1; z < z1 - 3; z += 1.4) add("stall", x0 + 1, z, 1.4, 0.08, 2);
  } else if (room.type === "cafe") {
    add("counter", x0 + 2.4, cz, 0.9, d - 8, 1.05);
    grid(3.6, 3.4, 3.4, (x, z) => { if (x > x0 + 5) add("table", x, z, 1.1, 1.1, 0.75); });
  } else if (room.type === "lobby") {
    for (const sx of [-1, 1]) add("column", cx + sx * (w / 2 - 1.6), z0 + 2.4, 0.6, 0.6, 9);
  }
  return out;
}

export const CELL = 8;
const cellKey = (i: number, j: number) => i * 4096 + j;
export const cellOf = (x: number, z: number) => cellKey(Math.floor(x / CELL), Math.floor(z / CELL));

function sortIntoGrid(solids: Solid[]): Map<number, Solid[]> {
  const grid = new Map<number, Solid[]>();
  const reach = 2; // nobody checks a circle wider than this
  for (const s of solids) {
    for (let i = Math.floor((s.minX - reach) / CELL); i <= Math.floor((s.maxX + reach) / CELL); i++) {
      for (let j = Math.floor((s.minZ - reach) / CELL); j <= Math.floor((s.maxZ + reach) / CELL); j++) {
        const cell = grid.get(cellKey(i, j));
        if (cell) cell.push(s);
        else grid.set(cellKey(i, j), [s]);
      }
    }
  }
  return grid;
}

export function buildLayout(): Layout {
  const rnd = seededRandom(campus.seed);
  let blocks: Block[] = [];
  const gaps = campus.railGaps as Rect[];
  const buildings: Building[] = campus.buildings.map((b) => {
    const [cx, cz] = b.center as Pt;
    const move = (r: number[]): Rect => [cx + r[0]!, cz + r[1]!, cx + r[2]!, cz + r[3]!];
    const poly: Pt[] = b.footprint
      ? b.footprint.map((p) => [cx + p[0]!, cz + p[1]!])
      : rect(cx, cz, b.size![0]!, b.size![1]!);
    const plans = b.plans as unknown as Record<string, { inner: Array<{ from: number[]; to: number[]; doors?: number[] }>; rooms: Array<{ type: string; rect: number[] }> }> | undefined;
    const levels = b.levels ?? [];
    const out: Building = {
      id: b.id, name: b.name, letter: b.letter ?? "", style: b.style, height: b.height, floors: levels.length || 1, signEdge: b.signEdge, poly,
      storey: b.height / (levels.length || 1), open: levels.length > 0,
      doors: (b.doors ?? []).map((d) => ({ edge: d.edge, at: d.at, width: d.width, floors: (d as { floors?: number[] }).floors ?? [0] })),
      windows: ((b as { windows?: Array<{ edge: number; at: number; floors: number[] }> }).windows ?? []).map((w) => ({ ...w, width: WINDOW.width })),
      plans: levels.map((name) => ({
        inner: plans![name]!.inner.map((w) => ({
          a: [cx + w.from[0]!, cz + w.from[1]!], b: [cx + w.to[0]!, cz + w.to[1]!],
          doors: (w.doors ?? []).map((at) => ({ at, width: 2 })),
        })),
        rooms: plans![name]!.rooms.map((r) => ({ type: r.type, rect: move(r.rect) })),
      })),
    };
    if (out.open) {
      const wells = b.stairs!.map((s) => ({ rect: move(s.rect), dir: s.up as Dir }));
      blocks.push(...slabs(out, (b.parts ?? [[-b.size![0]! / 2, -b.size![1]! / 2, b.size![0]! / 2, b.size![1]! / 2]]).map(move), wells.map((s) => s.rect), b.stairsToRoof ?? false));
      for (const s of wells) blocks.push(...stairwell(out, s.rect, s.dir, b.stairsToRoof ?? false));
    }
    return out;
  });
  for (const d of campus.decks) blocks.push(...deck(d));
  for (const s of campus.outsideStairs) blocks.push(...flight(s.rect as Rect, s.up as Dir, 0, s.top, ""));
  const uncut = blocks;
  blocks = uncut.flatMap((b) => (b.kind !== "rail" && b.kind !== "parapet") || b.key ? [b]
    : gaps.reduce(cutOut, [[b.x - b.w / 2, b.z - b.d / 2, b.x + b.w / 2, b.z + b.d / 2] as Rect]).map((r) => box(b.kind, r, b.y0, b.y1)));
  const prisms: Prism[] = campus.spirals.flatMap(spiral);
  for (const p of campus.portals) {
    const [a, c] = [p.from as Pt, p.to as Pt];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    for (const [s, e] of stretches(len, [{ at: len / 2, width: p.door }])) prisms.push({ kind: "portal", poly: wallSlab(a, c, s, e, true), y0: 0, y1: p.height });
    prisms.push({ kind: "portal", poly: wallSlab(a, c, len / 2 - p.door / 2, len / 2 + p.door / 2, true), y0: p.height - 2, y1: p.height });
    prisms.push({ kind: "canopy", poly: [a, c, ...(p.back as Pt[])], y0: p.height - SLAB, y1: p.height });
  }
  for (const { at: [x, z], radius } of campus.gazebos as Array<{ at: Pt; radius: number }>) {
    for (const [px, pz] of circle(x, z, radius, 8)) blocks.push(box("post", [px - 0.08, pz - 0.08, px + 0.08, pz + 0.08], 0, 2.7));
    prisms.push({ kind: "canopy", poly: circle(x, z, radius + 0.5, 8), y0: 2.7, y1: 2.85 });
  }
  for (const c of campus.carports) {
    const [x0, z0, x1, z1] = c.rect as Rect;
    blocks.push(box("carport", [x0, z0, x1, z1], 2.7, 2.85));
    for (let x = x0 + 0.3; x <= x1; x += (x1 - x0 - 0.6) / Math.max(1, Math.round((x1 - x0) / 6.2))) blocks.push(box("post", [x - 0.08, (z0 + z1) / 2 - 0.08, x + 0.08, (z0 + z1) / 2 + 0.08], 0, 2.7));
  }

  const furniture: Furniture[] = buildings.flatMap((b) => b.plans.flatMap((p, f) =>
    p.rooms.flatMap((r) => furnish(r, f * b.storey, `${b.id}/${f}`)).map((x) => ({ ...x, h: Math.min(x.h, b.storey - SLAB) }))));
  for (const [x, z] of campus.picnicRows.flatMap(along)) furniture.push({ kind: "picnic", x, z, y: 0, w: 1.9, d: 1.5, h: 0.75, key: "" });
  for (const s of campus.solarRows) {
    for (const [x, z] of along(s)) furniture.push({ kind: "solar", x, z, y: s.y, w: s.size[0]!, d: s.size[1]!, h: 0.9, key: "" });
  }
  for (const s of campus.benchRows) for (const [x, z] of along(s)) furniture.push({ kind: "bench", x, z, y: s.y, w: 1.8, d: 0.5, h: 0.45, key: "" });

  const trees: Tree[] = [];
  const addTree = (x: number, z: number, size = 1) =>
    trees.push({ x, z, scale: (0.8 + rnd() * 0.6) * size + (size - 1) * 0.3, turn: rnd() * Math.PI * 2 });
  for (const row of campus.treeRows) for (const [x, z] of along(row)) addTree(x + (rnd() - 0.5) * 0.4, z + rnd() - 0.5, (row as { size?: number }).size);
  for (const s of campus.treeScatter) {
    const [x0, z0, x1, z1] = s.rect as Rect;
    for (let i = 0; i < s.count; i++) addTree(x0 + rnd() * (x1 - x0), z0 + rnd() * (z1 - z0));
  }

  const cars: Car[] = [];
  for (const row of campus.carRows) {
    for (const [x, z] of along(row)) {
      if (rnd() < row.fill) cars.push({ x, z, turn: rnd() < 0.5 ? 0 : Math.PI, tint: rnd() });
    }
  }

  const lamps = campus.lampRows.flatMap(along);
  const { wisdomTree } = campus;
  const [wx, wz] = wisdomTree.at as Pt;

  const solids = [
    ...buildings.flatMap(buildingSolids),
    ...blocks.map((b) => solid(rect(b.x, b.z, b.w, b.d), b.y1, b.y0)),
    ...furniture.map((f) => solid(rect(f.x, f.z, f.w, f.d), f.y + f.h, f.y)),
    ...trees.map((t) => solid(rect(t.x, t.z, 0.45 * t.scale, 0.45 * t.scale), 3)),
    ...lamps.map(([x, z]) => solid(rect(x, z, 0.3, 0.3), 5)),
    ...cars.map((c) => solid(rect(c.x, c.z, 1.9, 4.3), 1.4)),
    ...prisms.map((p) => solid(p.poly, p.y1, p.y0)),
    ...campus.fountains.flatMap(({ at: [x, z], radius }) => [solid(circle(x!, z!, radius, 8), 0.45), solid(circle(x!, z!, 0.9, 8), 2.6)]),
    solid(circle(wx, wz, wisdomTree.radius), 0.5),
    solid(circle(wx, wz, 1.3), 5),
    ...campus.domes.map((d) => solid(circle(d.at[0]!, d.at[1]!, d.radius), d.y + 4, d.y)),
  ];
  return {
    buildings, trees, lamps, cars, furniture, blocks, prisms, solids, grid: sortIntoGrid(solids),
    boundary: campus.boundary as Pt[],
    spawns: campus.spawns as Pt[],
    snacks: campus.snacks as Snack[],
  };
}

export { campus };
