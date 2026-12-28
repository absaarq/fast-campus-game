// Things that move: players, projectiles and sparks. The bosses are in bosses.ts.
import * as THREE from "three";
import { rayHit } from "../shared/collision.ts";
import type { Layout } from "../shared/layout.ts";
import { BOSS_SHOT_LIFE_MS, EMOTE_MS, SHOT_LIFE_MS, SPRINT_SPEED } from "../shared/rules.ts";
import { WEAPONS } from "../shared/rules.ts";
import type { Look } from "../shared/looks.ts";
import { CHICKEN, makeItem } from "./guns.ts";
import { Person } from "./people.ts";
import { textTexture } from "./textures.ts";
import { fidget, graduate, probationHat } from "./wear.ts";

export function label(text: string, height: number): THREE.Sprite {
  const { map, aspect } = textTexture(text, "#ffffff");
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map, color: new THREE.Color(1.9, 1.9, 1.9), transparent: true, depthWrite: false, fog: false }));
  s.scale.set(height * aspect, height, 1);
  return s;
}

export function disposeAll(root: THREE.Object3D): void {
  root.traverse((o) => {
    if (o instanceof THREE.Mesh || o instanceof THREE.Sprite) {
      o.geometry.dispose();
      const mat = o.material as THREE.MeshBasicMaterial;
      mat.map?.dispose();
      mat.dispose();
    }
  });
  root.removeFromParent();
}

const EMOTE_TEXT = ["Too easy!", "Sir, one more mark, please!", "Zzz... attendance, sir... zzz"];

export class PlayerModel {
  root = new THREE.Group();
  private person: Person;
  private clock = 0;
  private degree: THREE.Object3D[] = [];
  private lastX = 0;
  private lastZ = 0;
  private pace = 0;
  private item = -1;
  private sad = new THREE.Group();
  private bubble: THREE.Sprite | null = null;
  private emote = -1;
  private emoteLeft = 0;
  private swingLeft = 0;
  private tag: THREE.Sprite | null = null;

  constructor(scene: THREE.Scene, look: Look, name: string | null) {
    this.person = new Person(look);
    this.sad.add(probationHat());
    this.sad.visible = false;
    this.person.attach(this.sad, "Head", 0, 1);
    this.root.add(this.person.root);
    if (name) {
      const tag = (this.tag = label(name, 0.42));
      tag.position.y = 2.25;
      this.root.add(tag);
    }
    scene.add(this.root);
  }

  /** item is a weapon number, or the torch. */
  update(at: { x: number; y: number; z: number; yaw: number }, item: number, dead: boolean, sliding: boolean, named: boolean, probation: boolean, dt: number): void {
    const speed = Math.min(SPRINT_SPEED, Math.hypot(at.x - this.lastX, at.z - this.lastZ) / Math.max(dt, 0.001));
    this.lastX = at.x;
    this.lastZ = at.z;
    this.pace += (speed - this.pace) * Math.min(1, dt * 10);
    this.emoteLeft -= dt;
    if (this.emote >= 0 && (this.emoteLeft < 0 || dead || (this.pace > 2 && this.emoteLeft < EMOTE_MS / 1000 - 0.4))) this.stopEmote();
    this.sad.visible = probation;
    this.clock += dt;
    fidget(this.person.root, this.clock);
    if (item !== this.item) this.person.hold(makeItem((this.item = item)));
    if (this.tag) this.tag.visible = named;
    this.root.position.set(at.x, at.y, at.z);
    this.person.root.rotation.set(0, at.yaw, 0, "YXZ");
    this.swingLeft -= dt;
    this.person.update(this.pace, dead, sliding, this.swingLeft > 0, this.emote, dt, EMOTE_MS / 1000 - this.emoteLeft);
  }

  /** Cap, gown and a dance, for as long as the ceremony lasts. */
  ceremony(on: boolean): void {
    if (on && !this.emoting) this.playEmote(0);
    if (on === this.degree.length > 0) return;
    if (on) this.degree = graduate(this.person);
    else {
      for (const o of this.degree) this.person.drop(o);
      this.degree = [];
    }
    const hat = this.person.root.getObjectByName("hat");
    if (hat) hat.visible = !on;
  }

  /** The arm comes across with the baguette. */
  swing(on = true): void {
    if (on) this.swingLeft = 0.45;
  }

  get emoting(): boolean {
    return this.emote >= 0;
  }

  playEmote(e: number): void {
    this.stopEmote();
    this.emote = e;
    this.emoteLeft = EMOTE_MS / 1000;
    this.bubble = label(EMOTE_TEXT[e]!, 0.5);
    this.bubble.position.y = 2.75;
    this.root.add(this.bubble);
  }

  private stopEmote(): void {
    this.emote = -1;
    if (this.bubble) disposeAll(this.bubble);
    this.bubble = null;
  }

  dispose(): void {
    this.person.dispose(); // first: its shapes are shared with other players
    disposeAll(this.root);
  }
}

interface Flying { x: number; y: number; z: number; dx: number; dy: number; dz: number; speed: number; left: number; color: THREE.Color; boss: boolean;
  /** Thrown things are drawn as themselves, not as a bolt of light. */
  item: THREE.Object3D | null; weapon: number; owner: string; out: number; home: boolean; stuck: boolean; spin: number;
}
interface Spark { x: number; y: number; z: number; vx: number; vy: number; vz: number; left: number; color: THREE.Color }

const shades = (...list: string[]) => list.map((c) => new THREE.Color(c));
const FEATHERS = shades("#f7f0d8", "#f2d24b", "#ffffff", "#e8762a");
const CRUMBS = shades("#d99a3f", "#8a5a34", "#f1d9a6", "#5b8a3f");
const CONFETTI = shades("#2f7de1", "#e2563b", "#33a06f", "#e0a526", "#d94f8c", "#ffffff");

export class Projectiles {
  private shots = new Map<string, Flying>();
  private sparks: Spark[] = [];
  private bolts: THREE.InstancedMesh;
  private dots: THREE.InstancedMesh;
  private map: Layout;
  private scene: THREE.Scene;
  private dummy = new THREE.Object3D();
  private static MAX = 400;
  // Far above 1.0, which is where the bloom pass starts to glow.
  private static PLAYER = new THREE.Color(0.7, 3.2, 5);

  constructor(scene: THREE.Scene, map: Layout) {
    this.map = map;
    this.scene = scene;
    const make = (g: THREE.BufferGeometry) => {
      const m = new THREE.InstancedMesh(g, new THREE.MeshBasicMaterial(), Projectiles.MAX);
      m.frustumCulled = false;
      m.count = 0;
      m.setColorAt(0, Projectiles.PLAYER); // allocates the color buffer
      scene.add(m);
      return m;
    };
    this.bolts = make(new THREE.IcosahedronGeometry(1, 1));
    this.dots = make(new THREE.TetrahedronGeometry(1));
  }

  fire(id: string, o: readonly [number, number, number], d: readonly [number, number, number], speed: number, color: THREE.Color | null, weapon: number, owner: string): void {
    if (this.shots.has(id)) return;
    const item = weapon > 3 ? makeItem(weapon) : null;
    if (item) this.scene.add(item);
    this.shots.set(id, { x: o[0], y: o[1], z: o[2], dx: d[0], dy: d[1], dz: d[2], speed, color: color ?? Projectiles.PLAYER, boss: weapon < 0,
      left: (weapon < 0 ? BOSS_SHOT_LIFE_MS : WEAPONS[weapon]!.fuse ?? SHOT_LIFE_MS * 2) / 1000,
      item, weapon, owner, out: (WEAPONS[weapon]?.returns ?? 0) / 1000, home: false, stuck: false, spin: 0 });
  }

  hit(id: string, x: number, y: number, z: number): void {
    const s = this.shots.get(id);
    this.burst(x, y, z, s?.color ?? Projectiles.PLAYER);
    if (!s?.out) this.remove(id); // the chappal carries on
  }

  /** Gone without a spark: caught by its owner. */
  remove(id: string): void {
    this.shots.get(id)?.item?.removeFromParent();
    this.shots.delete(id);
  }

  boom(id: string, weapon: number, x: number, y: number, z: number): void {
    this.remove(id);
    const colors = weapon === CHICKEN ? FEATHERS : CRUMBS;
    for (let i = 0; i < 46; i++) this.spark(x, y + 0.2, z, 13, 0.5 + Math.random() * 0.6, colors[i % colors.length]!);
  }

  confetti(x: number, y: number, z: number): void {
    for (let i = 0; i < 60; i++) this.spark(x, y, z, 11, 0.9 + Math.random() * 0.9, CONFETTI[i % CONFETTI.length]!);
  }

  private spark(x: number, y: number, z: number, speed: number, left: number, color: THREE.Color): void {
    if (this.sparks.length >= Projectiles.MAX) return;
    this.sparks.push({ x, y, z, vx: (Math.random() - 0.5) * speed, vy: Math.random() * speed * 0.7, vz: (Math.random() - 0.5) * speed, left, color });
  }

  clear(): void {
    for (const id of [...this.shots.keys()]) this.remove(id);
  }

  private burst(x: number, y: number, z: number, color: THREE.Color): void {
    for (let i = 0; i < 10; i++) this.spark(x, y, z, 9, 0.25 + Math.random() * 0.3, color);
  }

  /** where: finds a player, for the chappal's way home. */
  update(dt: number, where: (id: string) => { x: number; y: number; z: number } | null): void {
    let i = 0;
    for (const [id, s] of this.shots) {
      if (s.item && !this.fly(s, dt, where(s.owner))) this.remove(id);
      if (s.item) continue;
      const dist = s.speed * dt;
      const wall = rayHit(this.map, s.x, s.y, s.z, s.dx, s.dy, s.dz, dist);
      s.left -= dt;
      if (wall < Infinity || s.left <= 0) {
        this.shots.delete(id);
        if (wall < Infinity) this.burst(s.x + s.dx * wall, s.y + s.dy * wall, s.z + s.dz * wall, s.color);
        continue;
      }
      s.x += s.dx * dist;
      s.y += s.dy * dist;
      s.z += s.dz * dist;
      if (i >= Projectiles.MAX) continue;
      const r = s.boss ? 0.24 : 0.075;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.lookAt(s.x + s.dx, s.y + s.dy, s.z + s.dz);
      this.dummy.scale.set(r, r, s.boss ? r : 0.8);
      this.put(this.bolts, i++, s.color);
    }
    this.finish(this.bolts, i);

    i = 0;
    this.sparks = this.sparks.filter((s) => (s.left -= dt) > 0);
    for (const s of this.sparks) {
      s.vy -= 16 * dt;
      s.x += s.vx * dt;
      s.y = Math.max(0.05, s.y + s.vy * dt);
      s.z += s.vz * dt;
      this.dummy.position.set(s.x, s.y, s.z);
      this.dummy.scale.setScalar(s.left * 0.18);
      this.put(this.dots, i++, s.color);
    }
    this.finish(this.dots, i);
  }

  /** Thrown things follow the same rules as on the server, which has the last word. False when it is over. */
  private fly(s: Flying, dt: number, owner: { x: number; y: number; z: number } | null): boolean {
    s.left -= dt;
    s.spin += dt * 16;
    if (s.stuck) {
      s.item!.scale.setScalar(1.5 + Math.sin(s.spin * 2) * 0.25); // about to go off
      return s.left > -0.5;
    }
    const w = WEAPONS[s.weapon]!;
    if (s.out) {
      if (!s.home && (s.out -= dt) <= 0) [s.home, s.out] = [true, 1];
      if (s.home && owner) {
        const [ex, ey, ez] = [owner.x - s.x, owner.y + 1.2 - s.y, owner.z - s.z];
        const far = Math.hypot(ex, ey, ez);
        if (far < 1) return false;
        [s.dx, s.dy, s.dz] = [ex / far, ey / far, ez / far];
      }
    }
    if (w.drop) {
      const [vx, vy, vz] = [s.dx * s.speed, s.dy * s.speed - w.drop * dt, s.dz * s.speed];
      s.speed = Math.hypot(vx, vy, vz);
      [s.dx, s.dy, s.dz] = [vx / s.speed, vy / s.speed, vz / s.speed];
    }
    let dist = s.speed * dt;
    const wall = s.home ? Infinity : rayHit(this.map, s.x, s.y, s.z, s.dx, s.dy, s.dz, dist);
    if (wall < Infinity) {
      dist = Math.max(0, wall - 0.1);
      if (s.out) [s.home, s.out] = [true, 1];
      else s.stuck = true;
    }
    s.x += s.dx * dist;
    s.y += s.dy * dist;
    s.z += s.dz * dist;
    s.item!.position.set(s.x, s.y, s.z);
    s.item!.scale.setScalar(1.5);
    if (s.weapon === CHICKEN) s.item!.rotation.set(s.spin * 0.8, s.spin * 0.3, 0);
    else if (s.out) s.item!.rotation.set(0.3, s.spin * 1.5, 0);
    else s.item!.lookAt(s.x + s.dx, s.y + s.dy, s.z + s.dz);
    return s.left > 0;
  }

  private put(mesh: THREE.InstancedMesh, i: number, color: THREE.Color): void {
    this.dummy.updateMatrix();
    mesh.setMatrixAt(i, this.dummy.matrix);
    mesh.setColorAt(i, color);
  }

  private finish(mesh: THREE.InstancedMesh, count: number): void {
    mesh.count = count;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
  }
}
