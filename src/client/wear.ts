// Hats, glasses and things for your back. Everything is built facing +z from a few simple shapes.
import * as THREE from "three";
import type { Look } from "../shared/looks.ts";
import type { Figure } from "./people.ts";

const mats = new Map<string, THREE.MeshStandardMaterial>();
const paint = (color: string, roughness = 0.7, metalness = 0): THREE.MeshStandardMaterial => {
  const key = `${color}${roughness}${metalness}`;
  let m = mats.get(key);
  if (!m) mats.set(key, (m = new THREE.MeshStandardMaterial({ color, roughness, metalness, side: THREE.DoubleSide })));
  return m;
};
type Put = (g: THREE.BufferGeometry, color: string | THREE.Material, x?: number, y?: number, z?: number, rx?: number, ry?: number, rz?: number) => THREE.Mesh;
type Maker = (put: Put, group: THREE.Group) => void;
const box = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
const tube = (top: number, bottom: number, h: number, sides = 20) => new THREE.CylinderGeometry(top, bottom, h, sides);
const ball = (r: number) => new THREE.SphereGeometry(r, 18, 14);
const TURN = Math.PI / 2;

/** y = 0 is the crown of the head, which is about 0.2 m wide. */
const HATS: Array<Maker | null> = [
  null,
  (put) => { // degree cap
    put(tube(0.115, 0.12, 0.09), "#16181d", 0, -0.03);
    put(box(0.33, 0.015, 0.33), "#16181d", 0, 0.03, 0, 0, 0.35);
    put(ball(0.014), "#e0a526", 0, 0.042);
    put(box(0.008, 0.008, 0.17), "#e0a526", 0.075, 0.042, 0.03, 0, 1.2);
    put(tube(0.006, 0.02, 0.1, 8), "#e0a526", 0.15, -0.01, 0.06);
  },
  (put) => { // traffic cone
    put(box(0.3, 0.02, 0.3), "#e8622a", 0, 0);
    put(tube(0.022, 0.115, 0.38), "#e8622a", 0, 0.2);
    put(tube(0.068, 0.086, 0.075), "#f5f3ee", 0, 0.2);
    put(tube(0.04, 0.056, 0.06), "#f5f3ee", 0, 0.31);
  },
  (put, g) => { // propeller cap
    const colors = ["#d8432f", "#2f7de1", "#e0a526", "#33a06f"];
    colors.forEach((c, i) => put(new THREE.SphereGeometry(0.122, 8, 10, i * TURN, TURN, 0, TURN), c, 0, -0.045));
    put(tube(0.17, 0.17, 0.012), "#d8432f", 0, -0.045, 0.06).scale.set(0.75, 1, 1);
    put(tube(0.006, 0.006, 0.06, 8), "#c9ced2", 0, 0.1);
    const blades = put(box(0.26, 0.006, 0.04), "#e0a526", 0, 0.13);
    blades.name = "spin";
    g.add(blades);
  },
  (put) => { // chef hat
    put(tube(0.12, 0.115, 0.12), "#f7f5ee", 0, 0.01);
    for (let i = 0; i < 6; i++) put(ball(0.075), "#f7f5ee", Math.cos(i * 1.047) * 0.075, 0.115, Math.sin(i * 1.047) * 0.075);
    put(ball(0.09), "#f7f5ee", 0, 0.14);
  },
  (put) => { // pressure cooker
    put(tube(0.135, 0.13, 0.15, 28), paint("#c9ced2", 0.25, 0.9), 0, 0.015);
    put(new THREE.SphereGeometry(0.138, 24, 8, 0, Math.PI * 2, 0, 1.1).scale(1, 0.45, 1), paint("#c9ced2", 0.25, 0.9), 0, 0.055);
    put(box(0.05, 0.03, 0.2), "#1b1d21", 0, 0.06, -0.22);
    put(tube(0.014, 0.02, 0.05, 10), "#1b1d21", 0, 0.135);
    put(ball(0.022), "#d8432f", 0, 0.165);
  },
  (put) => { // crown of assignments: every sheet marked in red
    put(tube(0.122, 0.118, 0.05), "#e0a526", 0, -0.02);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const [x, z] = [Math.sin(a) * 0.12, Math.cos(a) * 0.12];
      put(box(0.075, 0.11, 0.004), "#fbfaf5", x, 0.055, z, 0.12, a);
      put(box(0.03, 0.03, 0.006), "#d8432f", x * 1.03, 0.075, z * 1.03, 0.12, a);
    }
  },
];

/** The origin is between the eyes, on the skin. */
const FACES: Array<Maker | null> = [
  null,
  (put) => { // nerd glasses, taped in the middle
    for (const s of [-1, 1]) {
      put(new THREE.TorusGeometry(0.036, 0.007, 8, 24), "#16181d", s * 0.045, 0, 0.012);
      put(box(0.006, 0.01, 0.13), "#16181d", s * 0.088, 0.005, -0.055);
    }
    put(box(0.02, 0.018, 0.014), "#f5f3ee", 0, 0, 0.014);
  },
  (put) => { // lab goggles
    put(box(0.19, 0.075, 0.05), new THREE.MeshPhysicalMaterial({ color: "#a9e4ef", roughness: 0.08, transparent: true, opacity: 0.55 }), 0, 0, 0.012);
    for (const y of [-0.04, 0.04]) put(box(0.2, 0.012, 0.056), "#e8622a", 0, y, 0.012);
    for (const s of [-1, 1]) put(box(0.012, 0.09, 0.056), "#e8622a", s * 0.097, 0, 0.012);
    put(new THREE.TorusGeometry(0.108, 0.01, 6, 30), "#23262b", 0, 0, -0.09, TURN);
  },
  (put) => { // pixel shades
    const rows = ["1111111111", "0111001110", "0010000100"];
    rows.forEach((row, y) => [...row].forEach((on, x) => { if (on === "1") put(box(0.021, 0.021, 0.02), x % 5 === 1 && y === 0 ? "#f5f3ee" : "#0c0d10", (x - 4.5) * 0.0205, 0.018 - y * 0.0205, 0.014); }));
    for (const s of [-1, 1]) put(box(0.008, 0.018, 0.13), "#0c0d10", s * 0.098, 0.018, -0.05);
  },
  (put) => { // googly eyes
    for (const s of [-1, 1]) {
      put(ball(0.05).scale(1, 1, 0.6), "#fdfdfb", s * 0.05, 0.005, 0.005);
      const pupil = put(ball(0.022).scale(1, 1, 0.5), "#0c0d10", s * 0.05 + 0.012 * s, -0.012, 0.03);
      pupil.name = "wobble";
    }
  },
  (put) => { put(ball(0.03), paint("#d3161c", 0.2), 0, -0.045, 0.03); },
];

/** The origin is the middle of the back. */
const BACKS: Array<Maker | null> = [
  null,
  (put) => { // backpack
    put(new THREE.CapsuleGeometry(0.13, 0.2, 6, 16).scale(1.15, 1, 0.62), "#2f4f86", 0, 0.02, -0.17);
    put(new THREE.CapsuleGeometry(0.085, 0.06, 6, 14).scale(1.25, 1, 0.5), "#e0a526", 0, -0.07, -0.25);
    put(tube(0.03, 0.03, 0.17, 12), "#7fd0cf", 0.17, -0.03, -0.17); // water bottle
    for (const s of [-1, 1]) put(new THREE.TorusGeometry(0.15, 0.016, 8, 20, Math.PI).rotateY(TURN), "#e0a526", s * 0.1, 0.05, -0.03);
  },
  (put) => { // paper wings
    for (const s of [-1, 1]) for (let i = 0; i < 6; i++) {
      put(box(0.15, 0.42 - i * 0.035, 0.006), i % 2 ? "#fbfaf5" : "#eef3fb", s * (0.1 + i * 0.075), 0.12 + i * 0.045, -0.12 - i * 0.012, 0, s * 0.25, s * (-0.35 - i * 0.16));
      put(box(0.1, 0.008, 0.008), "#d8432f", s * (0.1 + i * 0.075), 0.2 + i * 0.045, -0.126 - i * 0.012, 0, s * 0.25, s * (-0.35 - i * 0.16));
    }
  },
  (put) => { // giant calculator
    put(box(0.36, 0.52, 0.07), "#23262b", 0, 0.04, -0.16);
    put(box(0.3, 0.11, 0.01), "#a9c98f", 0, 0.2, -0.2);
    for (let x = 0; x < 4; x++) for (let y = 0; y < 4; y++) put(box(0.056, 0.05, 0.02), x === 3 ? "#e8622a" : "#d7dce2", (1.5 - x) * 0.075, 0.09 - y * 0.075, -0.2);
  },
  (put) => { // two chai flasks as a jetpack
    for (const s of [-1, 1]) {
      put(tube(0.07, 0.07, 0.36, 20), paint("#c23b3b", 0.3, 0.3), s * 0.085, 0.05, -0.17);
      put(tube(0.055, 0.07, 0.07, 20), paint("#c9ced2", 0.25, 0.9), s * 0.085, 0.265, -0.17);
      put(tube(0.045, 0.065, 0.07, 20), "#23262b", s * 0.085, -0.165, -0.17);
      put(new THREE.ConeGeometry(0.045, 0.16, 12), new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 1.6, 0.3) }), s * 0.085, -0.27, -0.17, Math.PI).name = "flame";
    }
    put(box(0.2, 0.03, 0.05), "#23262b", 0, 0.12, -0.12);
  },
  (put) => { // rubber duck swimming ring
    put(new THREE.TorusGeometry(0.24, 0.085, 12, 30), paint("#f2c230", 0.35), 0, -0.2, 0, TURN);
    put(ball(0.095), paint("#f2c230", 0.35), 0, -0.05, 0.3);
    put(new THREE.ConeGeometry(0.04, 0.09, 12), "#e8622a", 0, -0.06, 0.41, TURN);
    for (const s of [-1, 1]) put(ball(0.014), "#0c0d10", s * 0.045, -0.02, 0.375);
  },
];

function make(maker: Maker): THREE.Group {
  const group = new THREE.Group();
  maker((g, color, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) => {
    const mesh = new THREE.Mesh(g, typeof color === "string" ? paint(color) : color);
    mesh.position.set(x, y, z);
    mesh.rotation.set(rx, ry, rz);
    mesh.castShadow = true;
    group.add(mesh);
    return mesh;
  }, group);
  return group;
}

/** Heights above the bones, measured on the bodies. */
const CROWN = 0.27;
const EYES = 0.135;

export function dress(figure: Figure, look: Look): void {
  const [, , hat, face, back] = look;
  const head = new THREE.Group();
  if (HATS[hat!]) {
    const g = make(HATS[hat!]!);
    g.name = "hat";
    g.position.set(0, CROWN, 0.015);
    head.add(g);
  }
  if (FACES[face!]) {
    const g = make(FACES[face!]!);
    g.position.set(0, EYES, 0.13);
    head.add(g);
  }
  if (head.children.length) figure.attach(head, "Head", 0, 1);
  if (BACKS[back!]) figure.attach(make(BACKS[back!]!), "Torso", 0.1, 1);
}

/** The propeller turns, googly eyes wobble, the jetpack flickers. */
export function fidget(root: THREE.Object3D, time: number): void {
  root.traverse((o) => {
    if (o.name === "spin") o.rotation.y = time * 14;
    else if (o.name === "wobble") o.position.y = -0.012 + Math.sin(time * 11 + o.position.x * 90) * 0.012;
    else if (o.name === "flame") o.scale.y = 0.8 + Math.sin(time * 40 + o.position.x * 50) * 0.3;
  });
}

/** For whoever wins: a black gown with a gold sash, and the cap. */
export function graduate(figure: Figure): THREE.Object3D[] {
  const cap = make(HATS[1]!);
  cap.position.y = CROWN;
  const top = new THREE.Group();
  top.add(cap);
  const gown = make((put) => {
    put(new THREE.CylinderGeometry(0.2, 0.42, 1.05, 24, 1, true), "#16181d", 0, -0.36);
    put(new THREE.CylinderGeometry(0.13, 0.21, 0.12, 24, 1, true), "#16181d", 0, 0.22);
    for (const s of [-1, 1]) put(box(0.07, 0.6, 0.015), "#e0a526", s * 0.09, -0.12, 0.27, -0.2);
  });
  figure.attach(top, "Head", 0, 1);
  figure.attach(gown, "Torso", 0.1, 0.4);
  return [top, gown];
}

/** The sad hat that everyone below a GPA of 2.0 has to wear. */
export function probationHat(): THREE.Group {
  const g = make((put) => {
    put(new THREE.ConeGeometry(0.13, 0.42, 20), "#f5f3ee", 0, 0.17);
    for (let i = 0; i < 3; i++) put(tube(0.045 + i * 0.03, 0.055 + i * 0.03, 0.02), "#d8432f", 0, 0.29 - i * 0.1);
  });
  g.position.y = CROWN;
  return g;
}
