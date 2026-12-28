// Night hide and seek: your own torch, and the beams of everyone else.
import * as THREE from "three";
import { rayHit } from "../shared/collision.ts";
import type { Layout } from "../shared/layout.ts";
import { EYE_HEIGHT, MUZZLE_HEIGHT, TORCH_ANGLE, TORCH_RANGE } from "../shared/rules.ts";

const WARM = "#ffe9c4";
/** Real lights are costly, so only the nearest few torches get one. The rest still show their beam. */
const NEAR = 2;
const LONG = 10;

export interface Holder { id: string; x: number; y: number; z: number; yaw: number; pitch: number; on: boolean }

const ANGLE = TORCH_ANGLE * 1.25; // the bright middle is what finds people, the soft edge is free

export class Torches {
  private mine: THREE.SpotLight;
  private others: THREE.SpotLight[];
  private beams = new Map<string, THREE.Mesh>();
  private group = new THREE.Group();
  private map: Layout;
  private cone = new THREE.ConeGeometry(Math.tan(TORCH_ANGLE * 0.8) * LONG, LONG, 24, 1, true).translate(0, -LONG / 2, 0).rotateX(Math.PI / 2);
  private haze = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    vertexShader: "varying float d; varying vec3 n; varying vec3 v; void main() { d = -position.z / 10.0; vec4 p = modelViewMatrix * vec4(position, 1.0); n = normalMatrix * normal; v = -p.xyz; gl_Position = projectionMatrix * p; }",
    fragmentShader: "varying float d; varying vec3 n; varying vec3 v; void main() { float edge = abs(dot(normalize(n), normalize(v))); gl_FragColor = vec4(vec3(1.0, 0.88, 0.66) * pow(edge, 1.5) * pow(1.0 - d, 2.0) * 0.5, 1.0); }",
  });

  constructor(scene: THREE.Scene, map: Layout) {
    this.map = map;
    const light = (power: number, reach: number) => {
      const l = new THREE.SpotLight(WARM, power, reach, ANGLE, 0.55, 1.4);
      this.group.add(l, l.target);
      return l;
    };
    this.mine = light(150, TORCH_RANGE * 2.2);
    this.others = Array.from({ length: NEAR }, () => light(110, TORCH_RANGE));
    this.group.visible = false; // lights switched off here cost nothing in Boss Week
    scene.add(this.group);
  }

  update(night: boolean, camera: THREE.Camera, on: boolean, holders: Holder[]): void {
    this.group.visible = night;
    if (!night) return;
    // intensity 0 rather than hidden: hiding a light makes the graphics chip rebuild every material.
    this.mine.intensity = on ? 150 : 0;
    this.mine.position.set(0.1, -0.08, -0.42).applyMatrix4(camera.matrixWorld);
    this.mine.target.position.set(0, 0, -10).applyMatrix4(camera.matrixWorld);

    const lit = holders.filter((h) => h.on);
    const far = (h: Holder) => Math.hypot(h.x - camera.position.x, h.y - camera.position.y, h.z - camera.position.z);
    lit.sort((a, b) => far(a) - far(b));
    const seen = new Set<string>();
    lit.forEach((h, i) => {
      seen.add(h.id);
      const flat = Math.cos(h.pitch);
      const [dx, dy, dz] = [-Math.sin(h.yaw) * flat, Math.sin(h.pitch), -Math.cos(h.yaw) * flat];
      const reach = Math.min(TORCH_RANGE, rayHit(this.map, h.x, h.y + EYE_HEIGHT, h.z, dx, dy, dz, TORCH_RANGE));
      let beam = this.beams.get(h.id);
      if (!beam) {
        this.beams.set(h.id, (beam = new THREE.Mesh(this.cone, this.haze)));
        this.group.add(beam);
      }
      const y = h.y + MUZZLE_HEIGHT;
      beam.position.set(h.x + dx * 0.5, y, h.z + dz * 0.5);
      beam.rotation.set(h.pitch, h.yaw, 0, "YXZ");
      beam.scale.setScalar(Math.max(0.05, Math.min(1, (reach - 0.4) / LONG)));
      const l = this.others[i];
      if (!l) return;
      l.intensity = 110;
      l.distance = reach + 1.5; // stops at the wall, so it does not light the next room
      l.position.set(h.x, y, h.z);
      l.target.position.set(h.x + dx, y + dy, h.z + dz);
    });
    for (let i = lit.length; i < NEAR; i++) this.others[i]!.intensity = 0;
    for (const [id, beam] of this.beams) {
      if (seen.has(id)) continue;
      beam.removeFromParent();
      this.beams.delete(id);
    }
  }
}
