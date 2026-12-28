// The campus cats. They sit by the big tree, and follow whoever has the worst GPA. Only decoration: every
// browser runs its own cats, so nothing about them goes over the network.
import * as THREE from "three";
import { floorAt, pushOut } from "../shared/collision.ts";
import type { Layout } from "../shared/layout.ts";

const COATS = [["#d98a3d", "#f4e3c8"], ["#4a4d55", "#e9e6df"], ["#e9e2d2", "#c08a55"]] as const;

function build(coat: string, belly: string): { root: THREE.Group; legs: THREE.Mesh[]; tail: THREE.Object3D } {
  const root = new THREE.Group();
  const mats = [coat, belly, "#16181d", "#8fd06a", "#e79aa0"].map((color) => new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
  const add = (g: THREE.BufferGeometry, m: number, x: number, y: number, z: number, parent: THREE.Object3D = root) => {
    const mesh = new THREE.Mesh(g, mats[m]);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    parent.add(mesh);
    return mesh;
  };
  add(new THREE.CapsuleGeometry(0.095, 0.24, 6, 12).rotateX(Math.PI / 2), 0, 0, 0.25, 0);
  add(new THREE.SphereGeometry(0.07, 12, 10).scale(1, 0.9, 1.4), 1, 0, 0.215, 0.09);
  add(new THREE.SphereGeometry(0.095, 16, 12), 0, 0, 0.37, 0.23);
  add(new THREE.SphereGeometry(0.045, 10, 8), 1, 0, 0.345, 0.3);
  add(new THREE.SphereGeometry(0.012, 6, 6), 4, 0, 0.36, 0.343);
  for (const s of [-1, 1]) {
    add(new THREE.ConeGeometry(0.035, 0.08, 4), 0, s * 0.055, 0.465, 0.22);
    add(new THREE.SphereGeometry(0.02, 8, 8), 3, s * 0.04, 0.39, 0.305);
    add(new THREE.SphereGeometry(0.01, 6, 6), 2, s * 0.041, 0.39, 0.323);
  }
  const leg = new THREE.CylinderGeometry(0.026, 0.024, 0.2, 8).translate(0, -0.1, 0);
  const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([x, z]) => add(leg, 0, x! * 0.055, 0.2, z! * 0.13));
  const tail = new THREE.Group();
  tail.position.set(0, 0.29, -0.2);
  add(new THREE.CapsuleGeometry(0.022, 0.28, 4, 8).translate(0, 0.15, 0), 0, 0, 0, 0, tail);
  root.add(tail);
  return { root, legs, tail };
}

export class Cats {
  private map: Layout;
  private home: THREE.Vector3;
  private all: Array<ReturnType<typeof build> & { yaw: number; pace: number }>;

  constructor(scene: THREE.Scene, map: Layout, [x, z]: [number, number]) {
    this.map = map;
    this.home = new THREE.Vector3(x, 0, z);
    this.all = COATS.map(([a, b]) => ({ ...build(a, b), yaw: 0, pace: 0 }));
    this.all.forEach((c, i) => {
      c.root.position.copy(this.spot(this.home, i));
      scene.add(c.root);
    });
  }

  private spot(around: { x: number; y: number; z: number }, i: number): THREE.Vector3 {
    const a = i * 2.1 + 0.6;
    return new THREE.Vector3(around.x + Math.cos(a) * 1.7, around.y, around.z + Math.sin(a) * 1.7);
  }

  /** loser: who to follow, or null to go and sit by the tree. */
  update(shown: boolean, loser: { x: number; y: number; z: number } | null, time: number, dt: number): void {
    this.all.forEach((c, i) => {
      c.root.visible = shown;
      if (!shown) return;
      const p = c.root.position;
      const goal = this.spot(loser ?? this.home, i);
      const [dx, dz] = [goal.x - p.x, goal.z - p.z];
      const far = Math.hypot(dx, dz);
      // Cats do not take the stairs. They are simply there.
      if (far > 30 || Math.abs(goal.y - p.y) > 2.5) {
        const [x, z] = pushOut(this.map, goal.x, goal.z, 0.3, goal.y);
        p.set(x, floorAt(this.map, x, z, goal.y + 0.3), z);
        return;
      }
      const speed = far > 0.35 ? Math.min(6.5, 1 + far * 1.4) : 0;
      c.pace += (speed - c.pace) * Math.min(1, dt * 6);
      if (speed) {
        const step = Math.min(far, speed * dt) / far;
        const [x, z] = pushOut(this.map, p.x + dx * step, p.z + dz * step, 0.25, p.y);
        const floor = floorAt(this.map, x, z, p.y + 0.3);
        p.set(x, p.y + (floor - p.y) * Math.min(1, dt * 12), z);
      }
      const want = speed ? Math.atan2(dx, dz) : loser ? Math.atan2(loser.x - p.x, loser.z - p.z) : c.yaw;
      c.yaw += Math.atan2(Math.sin(want - c.yaw), Math.cos(want - c.yaw)) * Math.min(1, dt * 8);
      c.root.rotation.y = c.yaw;
      const swing = Math.sin(time * 14 + i) * Math.min(0.7, c.pace * 0.2);
      c.legs.forEach((l, k) => { l.rotation.x = k === 0 || k === 3 ? swing : -swing; });
      c.tail.rotation.set(-0.5 + Math.sin(time * 1.7 + i) * 0.15, 0, Math.sin(time * 2.3 + i * 2) * 0.35);
    });
  }
}
