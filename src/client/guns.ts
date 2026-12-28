// What people hold: made-up blasters, very silly weapons and a torch, built from a few simple shapes.
import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

type Part = [shape: "box" | "tube" | "ball", color: string, x: number, y: number, z: number, w: number, h: number, d: number, tilt?: number];
/** z points forward. Tubes run along z: w is the radius at the back, h at the front. */
const PARTS: Part[][] = [
  [ // Blaster
    ["box", "#dfe4ea", 0, 0.05, 0.14, 0.065, 0.1, 0.34], ["box", "#2a2e35", 0, -0.04, 0.03, 0.045, 0.13, 0.06, 0.25], ["tube", "#2a2e35", 0, 0.06, 0.38, 0.026, 0.022, 0.18],
    ["box", "#2f7de1", 0, 0.035, 0.18, 0.07, 0.025, 0.2], ["box", "#2a2e35", 0, -0.045, 0.17, 0.04, 0.1, 0.06, -0.12], ["box", "#2a2e35", 0, 0.115, 0.1, 0.03, 0.03, 0.12],
  ],
  [ // Scattergun
    ["box", "#e58b2f", 0, 0.05, 0.1, 0.085, 0.11, 0.28], ["box", "#2a2e35", 0, -0.04, 0.03, 0.05, 0.13, 0.07, 0.25], ["tube", "#3a4048", -0.027, 0.07, 0.42, 0.034, 0.042, 0.4],
    ["tube", "#3a4048", 0.027, 0.07, 0.42, 0.034, 0.042, 0.4], ["box", "#f3efe4", 0, 0.02, 0.38, 0.075, 0.05, 0.16], ["box", "#2a2e35", 0, 0.03, -0.12, 0.05, 0.09, 0.2, 0.15],
  ],
  [ // Longshot
    ["box", "#3f8f6a", 0, 0.05, 0.14, 0.06, 0.09, 0.46], ["box", "#2a2e35", 0, -0.04, 0.03, 0.045, 0.13, 0.06, 0.25], ["tube", "#c9ced2", 0, 0.065, 0.66, 0.024, 0.018, 0.6],
    ["tube", "#2a2e35", 0, 0.145, 0.14, 0.034, 0.034, 0.24], ["box", "#2a2e35", 0, 0.03, -0.18, 0.045, 0.1, 0.22, 0.12], ["tube", "#2a2e35", 0, 0.065, 0.97, 0.034, 0.034, 0.07],
  ],
  [ // Baguette: over a metre of bread
    ["tube", "#c98b45", 0, 0.05, 0.62, 0.07, 0.062, 1.05], ["ball", "#b87a38", 0, 0.05, 0.1, 0.07, 0.07, 0.1], ["ball", "#b87a38", 0, 0.05, 1.14, 0.062, 0.062, 0.12],
    ...[0.25, 0.43, 0.61, 0.79, 0.97].map((z): Part => ["box", "#f1d9a6", 0, 0.112, z, 0.085, 0.016, 0.035, 0.12]), ["box", "#fbfaf5", 0, 0.05, 0.02, 0.15, 0.15, 0.09],
  ],
  [ // Chappal: a blue and white bathroom slipper, sole upwards
    ["box", "#f3f1ea", 0, 0.04, 0.16, 0.12, 0.03, 0.26], ["ball", "#f3f1ea", 0, 0.04, 0.29, 0.062, 0.015, 0.06], ["ball", "#f3f1ea", 0, 0.04, 0.03, 0.055, 0.015, 0.05], ["box", "#2f7de1", 0, 0.02, 0.16, 0.122, 0.014, 0.27],
    ["box", "#2f7de1", 0.032, 0.075, 0.17, 0.018, 0.03, 0.15, 0.32], ["box", "#2f7de1", -0.032, 0.075, 0.17, 0.018, 0.03, 0.15, 0.32],
  ],
  [ // Rubber chicken
    ["ball", "#f2d24b", 0, 0.05, 0.12, 0.07, 0.08, 0.14], ["tube", "#f2d24b", 0, 0.08, 0.27, 0.035, 0.028, 0.16], ["ball", "#f2d24b", 0, 0.1, 0.37, 0.045, 0.045, 0.055],
    ["ball", "#d8432f", 0, 0.155, 0.37, 0.012, 0.03, 0.04], ["tube", "#e8762a", 0, 0.095, 0.44, 0.022, 0.004, 0.06], ["ball", "#101114", 0.036, 0.115, 0.39, 0.01, 0.01, 0.01], ["ball", "#101114", -0.036, 0.115, 0.39, 0.01, 0.01, 0.01],
    ["tube", "#e8762a", 0.035, 0.02, -0.08, 0.012, 0.012, 0.16], ["tube", "#e8762a", -0.035, 0.02, -0.08, 0.012, 0.012, 0.16], ["box", "#e8762a", 0.035, 0.02, -0.17, 0.06, 0.012, 0.04], ["box", "#e8762a", -0.035, 0.02, -0.17, 0.06, 0.012, 0.04],
  ],
  [ // Samosa launcher: a steel pipe with one ready to go
    ["tube", "#b9c0c6", 0, 0.07, 0.2, 0.07, 0.08, 0.6], ["tube", "#8a5a34", 0, 0.07, 0.06, 0.076, 0.076, 0.14], ["box", "#2a2e35", 0, -0.05, 0.03, 0.045, 0.15, 0.06, 0.2], ["box", "#2a2e35", 0, -0.05, 0.28, 0.04, 0.13, 0.05],
    ["tube", "#d99a3f", 0, 0.07, 0.52, 0.062, 0.004, 0.14],
  ],
  [ // Torch
    ["tube", "#23262b", 0, 0.05, 0.08, 0.024, 0.024, 0.22], ["tube", "#d9a52b", 0, 0.05, 0.22, 0.026, 0.048, 0.08],
  ],
];
/** The strip, sight or lens that shines. */
const SHINE: Array<[number, number, number, number, number, number]> = [
  [0, 0.105, 0.24, 0.05, 0.02, 0.1], [0, 0.11, 0.12, 0.05, 0.02, 0.16], [0, 0.1, 0.3, 0.03, 0.02, 0.14], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0], [0, 0.155, 0.12, 0.03, 0.02, 0.1], [0, 0.05, 0.263, 0.07, 0.07, 0.006],
];
export const TORCH = 7;

export const [BAGUETTE, CHAPPAL, CHICKEN, SAMOSA] = [3, 4, 5, 6];

const metal = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.38, metalness: 0.35 });
const glow = [new THREE.Color(0.6, 2, 3), new THREE.Color(3, 1.3, 0.3), new THREE.Color(0.5, 3, 1.2), new THREE.Color(1, 1, 1), new THREE.Color(1, 1, 1), new THREE.Color(1, 1, 1), new THREE.Color(3, 1.2, 0.3), new THREE.Color(5, 4.4, 3.2)].map((color) => new THREE.MeshBasicMaterial({ color }));
const shapes = PARTS.map((parts) => mergeGeometries(parts.map(([shape, color, x, y, z, w, h, d, tilt = 0]) => {
  const g = shape === "box" ? new THREE.BoxGeometry(w, h, d) : shape === "ball" ? new THREE.SphereGeometry(1, 14, 10).scale(w, h, d) : new THREE.CylinderGeometry(h, w, d, 14).rotateX(Math.PI / 2);
  g.rotateX(tilt).translate(x, y, z);
  const c = new THREE.Color(color);
  g.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: g.attributes.position!.count }, () => [c.r, c.g, c.b]).flat(), 3));
  return g;
})));
const strips = SHINE.map(([x, y, z, w, h, d]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));

export function makeItem(i: number): THREE.Group {
  const g = new THREE.Group();
  const body = new THREE.Mesh(shapes[i], metal);
  body.castShadow = true;
  g.add(body);
  if (SHINE[i]![3]) g.add(new THREE.Mesh(strips[i], glow[i]));
  return g;
}

/** The item in your own hands. It is small and very close, so it never pokes through a wall. */
export class ViewModel {
  root = new THREE.Group();
  private items = PARTS.map((_, i) => makeItem(i));
  private kick = 0;
  private raise = 1;
  private shown = -1;
  private phase = 0;
  private wobble = 0;

  constructor(camera: THREE.Camera) {
    const skin = new THREE.MeshStandardMaterial({ color: "#a9744f", roughness: 0.7 });
    const sleeve = new THREE.MeshStandardMaterial({ color: "#2f4f86", roughness: 0.9 });
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.05, 12, 10).scale(1, 1.15, 1.2).translate(0, -0.03, 0.02), skin);
    const arm = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 0.3, 4, 10).rotateX(Math.PI / 2 + 0.35).translate(0.02, -0.13, -0.2), sleeve);
    for (const i of this.items) {
      i.traverse((o) => { o.castShadow = false; });
      this.root.add(i);
    }
    this.root.add(hand, arm);
    this.root.rotation.y = Math.PI;
    this.root.scale.setScalar(0.5);
    camera.add(this.root);
  }

  fire(weapon: number): void {
    this.kick = [0.35, 1, 0.9, 1.6, 1, 0.8, 1][weapon]!;
  }

  update(item: number, pace: number, zoomed: boolean, reloading: boolean, sliding: boolean, dt: number): void {
    if (item !== this.shown) {
      this.shown = item;
      this.raise = 0;
      this.items.forEach((x, i) => { x.visible = i === item; });
    }
    this.raise = Math.min(1, this.raise + dt * 5);
    this.kick = Math.max(0, this.kick - dt * 6);
    this.phase += dt * pace * 1.35;
    const bob = Math.min(1, pace / 9) * (zoomed ? 0.15 : 1);
    const low = (1 - this.raise) * 0.16 + (reloading ? 0.09 : 0);
    this.root.position.set(
      (zoomed ? 0.03 : 0.125) + Math.sin(this.phase) * 0.006 * bob,
      (zoomed ? -0.082 : -0.1) - Math.abs(Math.cos(this.phase)) * 0.007 * bob - low,
      -0.24 + this.kick * 0.045,
    );
    if (item === BAGUETTE) { // held up, then swept across; it never quite stops wobbling
      const swing = Math.max(0, this.kick - 0.2) / 1.4;
      this.wobble = Math.max(this.wobble * Math.exp(-dt * 3), swing, Math.min(0.25, pace * 0.02));
      const sweep = Math.sin(swing * Math.PI);
      this.root.rotation.set(0.6 - sweep * 0.55, Math.PI - 0.12 + sweep * (0.5 - swing) * 2.4, 0.25 + Math.sin(this.phase * 2 + this.kick * 20) * 0.14 * this.wobble);
      return;
    }
    // A thrown chappal is out of your hand until it comes back.
    const away = item === CHAPPAL && reloading;
    this.items[CHAPPAL]!.visible = item === CHAPPAL && !away;
    this.root.rotation.set(this.kick * 0.13 + (reloading && !away ? 0.7 : 0), Math.PI, sliding ? 0.35 : 0);
  }
}
