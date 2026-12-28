// The insides: walls with real openings, ceiling lights and furniture.
import * as THREE from "three";
import { DOOR_HEIGHT, stretches, type Building, type Furniture, type Plan, type Pt } from "../shared/layout.ts";
import { seededRandom } from "../shared/layout.ts";
import { Boxes } from "./boxes.ts";

export interface Kit {
  trim: Boxes; paint: Boxes; metal: Boxes;
  /** Outside only: one-way window glass, dark and lit. Inside only: things that shine softly, floors and ceilings. */
  glass: Boxes; lit: Boxes; glow: Boxes; floor: Boxes; ceiling: Boxes;
  rnd: () => number;
}
export const newKit = (rnd: () => number): Kit => ({
  trim: new Boxes(), paint: new Boxes(), metal: new Boxes(), glass: new Boxes(), lit: new Boxes(), glow: new Boxes(), floor: new Boxes(), ceiling: new Boxes(), rnd,
});
export interface Opening { at: number; width: number; y0: number; y1: number }

const FRAME = "#5a4330";
const WALL = "#f3ecda";
/** The brown band along the bottom of the corridor walls. */
const DADO = "#b7a392";

/**
 * One floor of one wall, solid except at its openings. Same thickness as the wall the server uses.
 * An outside wall has two skins: one lit by the sky (outer), one lit like a room (inner).
 */
export function openWall(outer: Kit | null, inner: Kit, a: Pt, c: Pt, base: number, height: number, openings: Opening[], color: THREE.ColorRepresentation): void {
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
  const [ux, uz] = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
  const turn = Math.atan2(-uz, ux);
  const put = (set: Boxes, s: number, y0: number, y1: number, w: number, d: number, tone: THREE.ColorRepresentation, inset = outer ? 0.15 : 0) => {
    if (y1 - y0 > 0.02) set.add(a[0] + ux * s - uz * inset, base + (y0 + y1) / 2, a[1] + uz * s + ux * inset, w, y1 - y0, d, turn, tone);
  };
  const slab = (s: number, y0: number, y1: number, w: number) => {
    if (outer) put(outer.trim, s, y0, y1, w, 0.15, color, 0.075);
    const [d, inset] = outer ? [0.15, 0.225] : [0.3, 0];
    put(inner.trim, s, y0, Math.min(y1, 1.1), w, d, DADO, inset);
    put(inner.trim, s, Math.max(y0, 1.1), y1, w, d, WALL, inset);
  };
  for (const [s, e] of stretches(len, openings)) slab((s + e) / 2, 0, height, e - s);
  for (const o of openings) {
    slab(o.at, 0, o.y0, o.width);
    slab(o.at, o.y1, height, o.width);
    if (o.y0 > 0) continue;
    const kit = outer ?? inner;
    for (const side of [-1, 1]) put(kit.paint, o.at + side * (o.width / 2 - 0.05), 0, o.y1, 0.1, 0.38, FRAME);
    put(kit.paint, o.at, o.y1 - 0.1, o.y1, o.width, 0.38, FRAME);
  }
}

export function furnishFloor(kit: Kit, b: Building, plan: Plan, base: number): void {
  const ceiling = base + b.storey - 0.3;
  for (const w of plan.inner) {
    openWall(null, kit, w.a, w.b, base, b.storey, w.doors.map((d) => ({ ...d, y0: 0, y1: DOOR_HEIGHT })), "#ffffff");
    // Notice boards and framed posters on the longer pieces of wall, on both sides.
    const len = Math.hypot(w.b[0] - w.a[0], w.b[1] - w.a[1]);
    const [ux, uz] = [(w.b[0] - w.a[0]) / len, (w.b[1] - w.a[1]) / len];
    const turn = Math.atan2(-uz, ux);
    for (const [s, e] of stretches(len, w.doors)) for (let at = s + 2.2; at < e - 1.2; at += 5.5) for (const side of [-1, 1]) {
      const hang = (along: number, y: number, out: number, bw: number, bh: number, color: string) =>
        kit.paint.add(w.a[0] + ux * (at + along) - uz * side * out, base + y, w.a[1] + uz * (at + along) + ux * side * out, bw, bh, 0.04, turn, color);
      if (kit.rnd() < 0.5) {
        hang(0, 1.85, 0.17, 1.7, 1.1, FRAME);
        hang(0, 1.85, 0.18, 1.58, 0.98, "#2c6a4d");
        for (let k = 0; k < 5; k++) hang(-0.6 + k * 0.3, 1.7 + kit.rnd() * 0.35, 0.19, 0.2, 0.28, ["#f7f5ee", "#f3d97a", "#a9d3ee", "#f0b4b4"][Math.floor(kit.rnd() * 4)]!);
      } else {
        hang(0, 1.9, 0.17, 0.7, 0.95, "#22252b");
        hang(0, 1.9, 0.18, 0.62, 0.87, ["#1b4f9c", "#d8a53a", "#b5473c", "#3f8f6a"][Math.floor(kit.rnd() * 4)]!);
        hang(0, 2.02, 0.19, 0.42, 0.3, "#f7f5ee");
      }
    }
  }
  for (const { type, rect: [x0, z0, x1, z1] } of plan.rooms) {
    const nx = Math.max(1, Math.round((x1 - x0) / 4.5));
    const nz = Math.max(1, Math.round((z1 - z0) / 4.5));
    for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
      kit.glow.add(x0 + ((i + 0.5) * (x1 - x0)) / nx, ceiling - 0.03, z0 + ((j + 0.5) * (z1 - z0)) / nz, 1.2, 0.06, 1.2, 0, new THREE.Color(2.2, 2.15, 2));
    }
    if (type === "class" || type === "lab") {
      kit.paint.add(x1 - 1.9, base + 1.75, z0 + 0.34, 2.5, 1.35, 0.06, 0, "#8d9499");
      kit.paint.add(x1 - 1.9, base + 1.75, z0 + 0.38, 2.36, 1.21, 0.04, 0, "#eef1f2");
    }
    if (type === "washroom") kit.metal.add((x0 + x1) / 2, base + 1.7, z1 - 0.32, x1 - x0 - 5, 1.1, 0.03, 0, "#dfeaf0"); // mirror
    if (type === "lobby") for (const x of [x0 + 0.7, x0 + 1.5, x1 - 0.7, x1 - 1.5]) { // white pots of snake plants
      kit.paint.add(x, base + 0.25, z0 + 1.1, 0.4, 0.5, 0.4, 0, "#f4f3ee");
      for (let k = 0; k < 6; k++) kit.paint.add(x + (kit.rnd() - 0.5) * 0.26, base + 0.85, z0 + 1.1 + (kit.rnd() - 0.5) * 0.26, 0.05, 0.5 + kit.rnd() * 0.5, 0.05, kit.rnd() * 3, k % 2 ? "#3f6b34" : "#5b8a3f");
    }
  }
}

const BOOKS = ["#7d2b2b", "#2b4a7d", "#31633f", "#b08a3a", "#4b3563", "#c9c2b0", "#23262d"];

/** Everything is written as if it stood on the ground; lift() raises it to its own floor. */
export function drawFurniture(kitFor: (key: string) => Kit, all: Furniture[]): void {
  const rnd = seededRandom(31);
  let kit: Kit;
  let up = 0;
  const lift = (set: "paint" | "metal" | "glow" | "trim") => ({
    add: (x: number, y: number, z: number, w: number, h: number, d: number, turn = 0, color: THREE.ColorRepresentation = "#ffffff", tilt = 0) => kit[set].add(x, y + up, z, w, h, d, turn, color, tilt),
  });
  const [paint, metal, glow, trim] = [lift("paint"), lift("metal"), lift("glow"), lift("trim")];
  const legs = (f: Furniture, y: number) => {
    for (const s of [-1, 1]) metal.add(f.x + s * (f.w / 2 - 0.08), y / 2, f.z, 0.05, y, f.d * 0.8, 0, "#50565c");
  };
  const chair = (x: number, z: number, color: string) => {
    paint.add(x, 0.46, z, 0.44, 0.05, 0.42, 0, color);
    paint.add(x, 0.78, z + 0.22, 0.44, 0.4, 0.04, 0, color);
    metal.add(x, 0.23, z, 0.34, 0.44, 0.04, 0, "#50565c");
    metal.add(x, 0.55, z + 0.23, 0.3, 0.2, 0.03, 0, "#50565c");
  };
  for (const f of all) {
    const { x, z, w, d, h } = f;
    kit = kitFor(f.key);
    up = f.y;
    if (f.kind === "desk" || f.kind === "pc") {
      paint.add(x, h - 0.03, z, w, 0.06, d, 0, f.kind === "pc" ? "#d9d5cb" : "#b98a5a");
      paint.add(x, h - 0.28, z - d / 2 + 0.03, w - 0.2, 0.4, 0.03, 0, "#a87b4e");
      legs(f, h - 0.06);
      for (const s of [-0.5, 0.5]) {
        chair(x + s, z + 0.62 + rnd() * 0.12, f.kind === "pc" ? "#22262c" : "#2d5fa0");
        if (f.kind === "desk") {
          if (rnd() < 0.4) paint.add(x + s, h + 0.02, z, 0.22, 0.04, 0.3, rnd() - 0.5, BOOKS[Math.floor(rnd() * 7)]);
          continue;
        }
        metal.add(x + s, h + 0.31, z - 0.12, 0.58, 0.36, 0.04, 0, "#15171a");
        metal.add(x + s, h + 0.07, z - 0.14, 0.08, 0.14, 0.08, 0, "#15171a");
        glow.add(x + s, h + 0.31, z - 0.095, 0.53, 0.31, 0.01, 0, rnd() < 0.2 ? "#0a0c10" : new THREE.Color().setHSL(0.5 + rnd() * 0.2, 0.7, 0.45).multiplyScalar(1.7));
        paint.add(x + s, h + 0.015, z + 0.14, 0.42, 0.03, 0.14, 0, "#22262c");
      }
    } else if (f.kind === "teacher") {
      paint.add(x, h / 2, z, w, h, d, 0, "#8a5f3a");
      paint.add(x, h + 0.02, z, w + 0.1, 0.05, d + 0.1, 0, "#6e4a2c");
    } else if (f.kind === "shelf") {
      paint.add(x, h / 2, z, w, h, 0.04, 0, "#6e4a2c");
      for (const s of [-1, 0, 1]) paint.add(x + s * (w / 2 - 0.03), h / 2, z, 0.05, h, d, 0, "#7d5735");
      for (let k = 0; k <= 5; k++) paint.add(x, 0.05 + k * ((h - 0.1) / 5), z, w, 0.04, d, 0, "#7d5735");
      for (let k = 0; k < 5; k++) for (const s of [-1, 1]) for (let u = -w / 2 + 0.1; u < w / 2 - 0.15; ) {
        const bw = 0.12 + rnd() * 0.2; // a few books that look alike
        if (rnd() < 0.88) paint.add(x + u + bw / 2, 0.07 + k * ((h - 0.1) / 5) + 0.15, z + s * 0.14, bw - 0.01, 0.24 + rnd() * 0.08, 0.2, 0, BOOKS[Math.floor(rnd() * 7)]);
        u += bw;
      }
    } else if (f.kind === "crate") {
      paint.add(x, h / 2, z, w, h, d, 0, "#a57c4f");
      for (const s of [-1, 0, 1]) paint.add(x + s * (w / 2 - 0.08), h / 2, z, 0.14, h + 0.04, d + 0.06, 0, "#7f5c37");
      for (const y of [0.1, h - 0.1]) paint.add(x, y, z, w + 0.05, 0.14, d + 0.05, 0, "#8a6640");
    } else if (f.kind === "counter") {
      paint.add(x, h / 2, z, w, h, d, 0, "#1c5fb8");
      paint.add(x, h + 0.02, z, w + 0.16, 0.06, d + 0.16, 0, "#e9e4d8");
      for (let s = -d / 2 + 1; s < d / 2; s += 2) metal.add(x, h + 0.22, z + s, 0.5, 0.36, 0.7, 0, "#b9bec2");
    } else if (f.kind === "table") {
      paint.add(x, h - 0.03, z, w, 0.06, d, 0, "#e4ded0");
      metal.add(x, h / 2, z, 0.1, h, 0.1, 0, "#50565c");
      metal.add(x, 0.03, z, 0.6, 0.06, 0.6, 0, "#50565c");
      for (const s of [-1, 1]) {
        paint.add(x + s * 0.95, 0.45, z, 0.4, 0.06, 0.4, 0, ["#c23a30", "#23407a", "#6e4a2c"][Math.abs(Math.round(x + z * 2)) % 3]!);
        metal.add(x + s * 0.95, 0.21, z, 0.07, 0.42, 0.07, 0, "#50565c");
      }
    } else if (f.kind === "study") {
      paint.add(x, h - 0.03, z, w, 0.06, d, 0, "#eceae4");
      legs(f, h - 0.06);
      for (const s of [-0.6, 0.6]) {
        chair(x + s, z + 0.75, "#2d5fa0");
        paint.add(x + s, 0.46, z - 0.75, 0.44, 0.05, 0.42, 0, "#2d5fa0");
        paint.add(x + s, 0.78, z - 0.97, 0.44, 0.4, 0.04, 0, "#2d5fa0");
        metal.add(x + s, 0.23, z - 0.75, 0.34, 0.44, 0.04, 0, "#50565c");
        if (rnd() < 0.5) paint.add(x + s, h + 0.02, z + (rnd() - 0.5) * 0.4, 0.22, 0.04, 0.3, rnd() - 0.5, BOOKS[Math.floor(rnd() * 7)]);
      }
    } else if (f.kind === "picnic") {
      paint.add(x, h - 0.04, z, w, 0.08, 0.75, 0, "#1f4a3c");
      for (const s of [-1, 1]) {
        paint.add(x, 0.44, z + s * 0.62, w, 0.06, 0.28, 0, "#1f4a3c");
        metal.add(x + s * (w / 2 - 0.35), 0.36, z, 0.07, 0.72, 0.07, 0, "#20262a");
        metal.add(x + s * (w / 2 - 0.35), 0.38, z, 0.07, 0.06, 1.3, 0, "#20262a");
      }
    } else if (f.kind === "bench") {
      metal.add(x, h, z, w, 0.05, d, 0, "#aeb4b8");
      metal.add(x, h + 0.35, z + d / 2, w, 0.45, 0.05, 0, "#aeb4b8");
      for (const s of [-1, 1]) metal.add(x + s * (w / 2 - 0.1), h / 2, z, 0.06, h, d, 0, "#6d7378");
    } else if (f.kind === "solar") {
      metal.add(x, 0.62, z, w, 0.06, d, 0, "#17233f", 0.24);
      for (let s = -w / 2; s <= w / 2 + 0.01; s += w / 5) {
        metal.add(x + s, 0.66, z, 0.05, 0.05, d, 0, "#c3c9ce", 0.24);
        metal.add(x + s, 0.3, z, 0.06, 0.6, 0.06, 0, "#8d9499");
      }
    } else if (f.kind === "basin") {
      paint.add(x, h - 0.06, z, w, 0.12, d, 0, "#e9e2d4");
      for (let s = -w / 2 + 0.6; s < w / 2; s += 1.1) {
        paint.add(x + s, h + 0.01, z, 0.5, 0.03, 0.38, 0, "#ffffff");
        metal.add(x + s, h + 0.14, z + 0.2, 0.05, 0.25, 0.05, 0, "#c9ced2");
      }
    } else if (f.kind === "stall") {
      paint.add(x, 1.05, z, w, 1.9, d, 0, "#c79a63");
      paint.add(x + w / 2 - 0.03, 1.05, z + 0.35, 0.05, 1.9, 0.6, 0, "#b98a52");
      paint.add(x - 0.25, 0.22, z + 0.7, 0.55, 0.44, 0.4, 0, "#fbfbf8");
    } else {
      const top = h;
      trim.add(x, top / 2, z, w, top, d, 0, "#efe9dc");
      trim.add(x, 0.15, z, w + 0.14, 0.3, d + 0.14, 0, "#a79c88");
    }
  }
}
