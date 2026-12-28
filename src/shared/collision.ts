import { cellOf, type Layout, type Pt, type Solid } from "./layout.ts";
import { PLAYER_HEIGHT, STEP_UP } from "./rules.ts";

export function insidePoly(x: number, z: number, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, zi] = poly[i]!;
    const [xj, zj] = poly[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function nearestOnEdges(x: number, z: number, poly: Pt[]): { x: number; z: number; dist: number } {
  let best = { x, z, dist: Infinity };
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i]!;
    const [bx, bz] = poly[(i + 1) % poly.length]!;
    const dx = bx - ax;
    const dz = bz - az;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz)));
    const px = ax + dx * t;
    const pz = az + dz * t;
    const dist = Math.hypot(x - px, z - pz);
    if (dist < best.dist) best = { x: px, z: pz, dist };
  }
  return best;
}

const NONE: Solid[] = [];

/** Moves a circle out of walls and back inside the campus boundary. y is the height of the feet. */
export function pushOut(map: Layout, x: number, z: number, r: number, y = 0, tall = PLAYER_HEIGHT): Pt {
  // Two passes settle corners where being pushed off one wall touches another.
  for (let pass = 0; pass < 2; pass++) {
    for (const s of map.grid.get(cellOf(x, z)) ?? NONE) {
      // Low enough to step onto, or high enough to walk under.
      if (s.height <= y + STEP_UP || s.base >= y + tall) continue;
      if (x < s.minX - r || x > s.maxX + r || z < s.minZ - r || z > s.maxZ + r) continue;
      [x, z] = separate(x, z, r, s.poly, false);
    }
    [x, z] = separate(x, z, r, map.boundary, true);
  }
  return [x, z];
}

/** The height of whatever is under a spot: the highest surface you could stand on or step up to. */
export function floorAt(map: Layout, x: number, z: number, y: number): number {
  let best = 0;
  for (const s of map.grid.get(cellOf(x, z)) ?? NONE) {
    if (s.height <= best || s.height > y + STEP_UP) continue;
    if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && insidePoly(x, z, s.poly)) best = s.height;
  }
  return best;
}

/** How high the feet can go before the head touches something. */
export function headroomAt(map: Layout, x: number, z: number, y: number): number {
  let best = Infinity;
  for (const s of map.grid.get(cellOf(x, z)) ?? NONE) {
    if (s.base <= y + 1 || s.base >= best) continue;
    if (x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ && insidePoly(x, z, s.poly)) best = s.base;
  }
  return best - PLAYER_HEIGHT;
}

function separate(x: number, z: number, r: number, poly: Pt[], keepInside: boolean): Pt {
  const wrongSide = insidePoly(x, z, poly) !== keepInside;
  const near = nearestOnEdges(x, z, poly);
  if (!wrongSide && near.dist >= r) return [x, z];
  if (near.dist < 1e-6) return [x, z];
  const push = (wrongSide ? near.dist + r : near.dist - r) / near.dist;
  return [x + (near.x - x) * push, z + (near.z - z) * push];
}

/** Distance along a ray (unit direction) to the first solid or the ground, or Infinity. */
export function rayHit(
  map: Layout, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number,
): number {
  let best = dy < 0 && -oy / dy <= max ? Math.max(0, -oy / dy) : Infinity;
  const ex = ox + dx * max;
  const ez = oz + dz * max;
  for (const s of map.solids) {
    if (Math.max(ox, ex) < s.minX || Math.min(ox, ex) > s.maxX || Math.max(oz, ez) < s.minZ || Math.min(oz, ez) > s.maxZ) continue;
    best = Math.min(best, raySolid(s, ox, oy, oz, dx, dy, dz, max));
  }
  return best;
}

function raySolid(s: Solid, ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): number {
  let best = Infinity;
  for (let i = 0; i < s.poly.length; i++) {
    const [ax, az] = s.poly[i]!;
    const [bx, bz] = s.poly[(i + 1) % s.poly.length]!;
    const wx = bx - ax;
    const wz = bz - az;
    const den = dx * wz - dz * wx;
    if (Math.abs(den) < 1e-9) continue;
    const t = ((ax - ox) * wz - (az - oz) * wx) / den;
    const u = ((ax - ox) * dz - (az - oz) * dx) / den;
    if (t >= 0 && t <= max && t < best && u >= 0 && u <= 1 && oy + dy * t <= s.height && oy + dy * t >= s.base) best = t;
  }
  // Landing on the top from above, or bumping the underside from below (a ceiling).
  const face = dy < 0 && oy > s.height ? s.height : dy > 0 && oy < s.base ? s.base : null;
  if (face !== null) {
    const t = (face - oy) / dy;
    if (t <= max && t < best && insidePoly(ox + dx * t, oz + dz * t, s.poly)) best = t;
  }
  return best;
}

/** Distance along a ray to an upright cylinder standing at height cy, or Infinity. */
export function rayCylinder(
  ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number,
  cx: number, cy: number, cz: number, r: number, height: number,
): number {
  const fx = ox - cx;
  const fz = oz - cz;
  const a = dx * dx + dz * dz;
  const c = fx * fx + fz * fz - r * r;
  let t = 0;
  if (c > 0) {
    const b = fx * dx + fz * dz;
    const disc = b * b - a * c;
    if (a < 1e-9 || disc < 0) return Infinity;
    t = (-b - Math.sqrt(disc)) / a;
  }
  const y = oy + dy * t - cy;
  return t >= 0 && t <= max && y >= 0 && y <= height ? t : Infinity;
}
