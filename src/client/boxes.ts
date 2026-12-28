import * as THREE from "three";

/** Procedural instancing: collect thousands of boxes, then draw them all in a single call. */
export class Boxes {
  private items: Array<{ m: THREE.Matrix4; c: THREE.Color }> = [];
  private static q = new THREE.Quaternion();
  private static e = new THREE.Euler(0, 0, 0, "YXZ");

  /** turn spins the box on the spot, tilt leans it back. */
  add(x: number, y: number, z: number, sx: number, sy: number, sz: number, turn = 0, color: THREE.ColorRepresentation = 0xffffff, tilt = 0): void {
    const m = new THREE.Matrix4().compose(
      new THREE.Vector3(x, y, z), Boxes.q.setFromEuler(Boxes.e.set(tilt, turn, 0)), new THREE.Vector3(sx, sy, sz),
    );
    this.items.push({ m, c: new THREE.Color(color) });
  }

  build(parent: THREE.Object3D, mat: THREE.Material, castShadow: boolean, shape: THREE.BufferGeometry = Boxes.cube): void {
    if (!this.items.length) return;
    const mesh = new THREE.InstancedMesh(shape, mat, this.items.length);
    this.items.forEach(({ m, c }, i) => {
      mesh.setMatrixAt(i, m);
      mesh.setColorAt(i, c);
    });
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    parent.add(mesh);
  }

  static cube = new THREE.BoxGeometry(1, 1, 1);
  /** One-way glass: you see it from the front only, so rooms look out and nobody looks in. */
  static pane = new THREE.PlaneGeometry(1, 1).rotateY(Math.PI);
}
