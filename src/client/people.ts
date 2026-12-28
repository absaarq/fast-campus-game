// The animated 3D people: players with their own shirt colour, and the bodies of the bosses.
import * as THREE from "three";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { clone } from "three/addons/utils/SkeletonUtils.js";
import { LOOKS, type Look } from "../shared/looks.ts";
import { again } from "./again.ts";
import { rounded, stuff, type Stuff } from "./cloth.ts";
import { dress } from "./wear.ts";

const FILES = ["hoodie", "casual", "woman", "beach"] as const;
export type Body = (typeof FILES)[number];
/** In the order of LOOKS.body, and which material is their shirt. */
const OUTFITS: Array<{ body: Body; shirt: string }> = [
  { body: "hoodie", shirt: "Purple" }, { body: "casual", shirt: "LightBrown" }, { body: "woman", shirt: "LimeGreen" }, { body: "beach", shirt: "LightBrown" },
];
const HEIGHT = 1.78;
/** Materials in the files that are not cloth. */
const NOT_CLOTH: Record<string, Stuff | null> = { Skin: "skin", Skin_Darker: "skin", Hair: "hair", Eyebrows: "hair", Eye: null, Earrings: null, Gold: null };
interface Template { metres: number; scene: THREE.Object3D; clips: THREE.AnimationClip[]; hand: THREE.Matrix4 }

const loader = new GLTFLoader();
const templates = new Map(FILES.map((file) => [file, again(() => loader.loadAsync(`/assets/people/${file}.glb`)).then(({ scene, animations }): Template => {
  const size = new THREE.Box3().setFromObject(scene, true);
  const holder = new THREE.Group();
  scene.scale.multiplyScalar(HEIGHT / (size.max.y - size.min.y));
  holder.add(scene);
  // Bodies are stored in their own units: compare their height there with the height they should have.
  const raw = new THREE.Box3();
  scene.traverse((o) => { if (o instanceof THREE.Mesh) raw.union(new THREE.Box3().setFromBufferAttribute(o.geometry.getAttribute("position"))); });
  const tall = raw.getSize(new THREE.Vector3());
  const metres = HEIGHT / Math.max(tall.x, tall.y, tall.z);
  const made = new Map<string, THREE.Material>();
  holder.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry = rounded(o.geometry);
    const old = o.material as THREE.MeshStandardMaterial;
    const kind = file === "woman" && /Head/.test(o.parent!.name + o.name) && old.name !== "Skin" ? "hair" : old.name in NOT_CLOTH ? NOT_CLOTH[old.name]! : "cloth";
    if (kind) {
      const key = old.name + kind;
      if (!made.has(key)) made.set(key, Object.assign(stuff(kind, metres, old.color), { name: old.name }));
      o.material = made.get(key)!;
    }
    o.castShadow = o.receiveShadow = true;
    o.frustumCulled = false; // its bounds are for the resting pose, not the animated one
  });
  // Where the right hand is in the aiming pose, so that whatever it holds points straight ahead.
  const mixer = new THREE.AnimationMixer(holder);
  mixer.clipAction(animations.find((c) => c.name === "Idle_Gun_Pointing")!).play();
  mixer.update(0.01);
  holder.updateMatrixWorld(true);
  const world = holder.getObjectByName("WristR")!.matrixWorld;
  const at = new THREE.Vector3().setFromMatrixPosition(world);
  const hand = world.clone().invert().multiply(new THREE.Matrix4().makeTranslation(at.x, at.y, at.z + 0.06));
  mixer.stopAllAction();
  return { metres, scene: holder, clips: animations, hand };
})]));

interface Rider { item: THREE.Object3D; bone: string; up: number; share: number; rest: THREE.Quaternion | null }
const [M, INV, P, Q, S] = [new THREE.Matrix4(), new THREE.Matrix4(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
const STILL = new THREE.Quaternion();
/** Heads and things to wear are built facing +z, the game faces -z. */
const AHEAD = new THREE.Quaternion(0, 1, 0, 0);

/** An animated body. Subclasses and callers dress it once its file has arrived. */
export class Figure {
  root = new THREE.Group();
  body: THREE.Object3D | null = null;
  own: THREE.Material[] = [];
  private mixer: THREE.AnimationMixer | null = null;
  private actions = new Map<string, THREE.AnimationAction>();
  private playing = "";
  private skeletons: THREE.Skeleton[] = [];
  private gone = false;
  private riders: Rider[] = [];

  constructor(file: Body, ready: (body: THREE.Object3D, hand: THREE.Matrix4, metres: number) => void) {
    templates.get(file)!.then((t) => {
      if (this.gone) return;
      const body = (this.body = clone(t.scene));
      body.rotation.y = Math.PI; // the files face +z, the game faces -z
      body.traverse((o) => { if (o instanceof THREE.SkinnedMesh) this.skeletons.push(o.skeleton); });
      this.root.add(body);
      this.mixer = new THREE.AnimationMixer(body);
      for (const clip of t.clips) this.actions.set(clip.name, this.mixer.clipAction(clip));
      for (const once of ["Death", "Wave", "Punch_Right", "HitRecieve"]) {
        const a = this.actions.get(once);
        a?.setLoop(THREE.LoopOnce, 1);
        if (a) a.clampWhenFinished = true;
      }
      ready(body, t.hand, t.metres);
    }).catch((e) => console.warn(`The character ${file} did not load`, e));
  }

  /** Repaints parts by the name of their material. */
  paint(parts: Record<string, THREE.Material | null>): void {
    this.body!.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const next = parts[(o.material as THREE.Material).name];
      if (next === null) o.visible = false;
      else if (next) o.material = next;
    });
    for (const m of Object.values(parts)) if (m) this.own.push(m);
  }

  play(name: string, speed: number, dt: number): void {
    const next = this.actions.get(name);
    if (!this.mixer || !next) return;
    if (name !== this.playing) {
      const prev = this.actions.get(this.playing);
      next.reset().play();
      if (prev) next.crossFadeFrom(prev, 0.16, false);
      this.playing = name;
    }
    next.timeScale = speed;
    this.mixer.update(dt);
  }

  /** Hangs something on a bone, up metres above it. share: how much of the bone's turning it follows. */
  attach(item: THREE.Object3D, bone: string, up: number, share: number): void {
    this.riders.push({ item, bone, up, share, rest: null });
    this.root.add(item);
  }

  drop(item: THREE.Object3D): void {
    this.riders = this.riders.filter((r) => r.item !== item);
    item.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); });
    item.removeFromParent();
  }

  /** Call after play(): moves everything that rides on a bone. */
  carry(): void {
    if (!this.body || !this.riders.length) return;
    this.root.updateWorldMatrix(true, true);
    INV.copy(this.root.matrixWorld).invert();
    for (const r of this.riders) {
      M.multiplyMatrices(INV, this.body.getObjectByName(r.bone)!.matrixWorld).decompose(P, Q, S);
      // Bones have their own idea of "up": remember how they start and copy only the change.
      r.rest ??= Q.clone().invert();
      r.item.quaternion.slerpQuaternions(STILL, Q.multiply(r.rest), r.share).multiply(AHEAD);
      r.item.position.copy(P).add(S.set(0, r.up, 0).applyQuaternion(r.item.quaternion));
    }
  }

  dispose(): void {
    this.gone = true;
    this.mixer?.stopAllAction();
    for (const m of this.own) m.dispose();
    for (const s of this.skeletons) s.dispose();
    this.root.removeFromParent();
  }
}

/** A player: their shirt colour, and whatever they are holding. */
export class Person extends Figure {
  private held = new THREE.Group();

  constructor(look: Look) {
    const { body, shirt } = OUTFITS[look[0]!]!;
    super(body, (b, hand, metres) => {
      this.paint({ [shirt]: stuff("cloth", metres, LOOKS.color[look[1]!]!) });
      this.held.applyMatrix4(hand);
      b.getObjectByName("WristR")!.add(this.held);
      dress(this, look);
    });
  }

  hold(item: THREE.Object3D): void {
    this.held.clear();
    this.held.add(item);
  }

  /** pace is in metres a second. */
  update(pace: number, dead: boolean, sliding: boolean, swing: boolean, emote: number, dt: number, time: number): void {
    const run = pace > 0.6 && !sliding;
    this.root.rotation.x = sliding ? 0.75 : 0; // leaning back, feet first
    this.root.position.y = 0;
    this.held.visible = emote < 0;
    if (emote >= 0 && !dead) {
      if (emote === 0) { // the dance: hopping, spinning, one arm up
        this.root.rotation.y += time * 5;
        this.root.position.y = Math.abs(Math.sin(time * 9)) * 0.22;
        this.play("Wave", 1.6, dt);
      } else if (emote === 1) { // sobbing: bent over, shaking
        this.root.rotation.x = -0.35 + Math.sin(time * 26) * 0.04;
        this.play("Idle", 1, dt);
      } else this.play("Death", 1.4, dt);
      this.carry();
      return;
    }
    this.play(dead ? "Death" : swing ? "Punch_Right" : run ? "Run_Shoot" : "Idle_Gun_Pointing", run ? Math.max(0.6, pace / 6.5) : swing ? 2 : 1, dt);
    this.carry();
  }
}
