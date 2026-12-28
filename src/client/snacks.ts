// The cafe power-ups, floating where campus.json puts them.
import * as THREE from "three";
import type { Snack } from "../shared/layout.ts";

const mat = (color: string, roughness = 0.6) => new THREE.MeshStandardMaterial({ color, roughness });
const GLOW = { chai: "#ff9a3d", samosa: "#6fd08c", biryani: "#ff4f4f" };

function model(kind: Snack["kind"]): THREE.Group {
  const g = new THREE.Group();
  const add = (shape: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(shape, m);
    mesh.position.set(x, y, z);
    mesh.castShadow = true;
    g.add(mesh);
  };
  if (kind === "chai") {
    add(new THREE.CylinderGeometry(0.2, 0.14, 0.34, 20), mat("#f3efe4", 0.3));
    add(new THREE.CylinderGeometry(0.18, 0.18, 0.02, 20), mat("#b06a34", 0.2), 0, 0.165);
    add(new THREE.TorusGeometry(0.1, 0.03, 8, 20), mat("#f3efe4", 0.3), 0.21, 0.02);
    add(new THREE.CylinderGeometry(0.3, 0.24, 0.03, 24), mat("#2f7de1", 0.3), 0, -0.19);
  } else {
    add(new THREE.CylinderGeometry(0.42, 0.3, 0.06, 28), mat("#f3efe4", 0.3), 0, -0.16);
    if (kind === "samosa") for (const [x, z, t] of [[-0.14, 0, 0.3], [0.15, 0.06, 1.4], [0, -0.13, 2.4]] as const) add(new THREE.ConeGeometry(0.17, 0.3, 3).rotateY(t), mat("#d0913c"), x, 0.02, z);
    else {
      add(new THREE.SphereGeometry(0.3, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.7, 1), mat("#e9b949"), 0, -0.13);
      for (let i = 0; i < 9; i++) add(new THREE.SphereGeometry(0.045, 8, 6), mat(["#8a4a22", "#5b8a3f", "#f3efe4"][i % 3]!), Math.cos(i * 2.4) * 0.17, 0.04 - (i % 3) * 0.02, Math.sin(i * 2.4) * 0.17);
    }
  }
  return g;
}

export class Snacks {
  private all: Array<{ root: THREE.Group; plate: THREE.Group; y: number }>;

  constructor(scene: THREE.Scene, list: Snack[]) {
    this.all = list.map(({ kind, x, y, z }) => {
      const root = new THREE.Group();
      const plate = model(kind);
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.62, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(GLOW[kind]).multiplyScalar(2.6), transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.y = 0.15;
      root.add(plate, ring);
      root.position.set(x, y, z);
      root.visible = false;
      scene.add(root);
      return { root, plate, y };
    });
  }

  update(out: number, time: number, focus: THREE.Vector3): void {
    this.all.forEach(({ root, plate }, i) => {
      root.visible = (out & (1 << i)) !== 0 && root.position.distanceTo(focus) < 90;
      plate.position.y = 1 + Math.sin(time * 2 + i) * 0.12;
      plate.rotation.y = time * 1.4;
    });
  }
}
