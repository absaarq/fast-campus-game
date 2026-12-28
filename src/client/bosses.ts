// The four bosses: a cartoon body with its own outfit, and a big head carrying the photo from their sticker.
// The photo is only cropped and faded at its edge, never reshaped.
import * as THREE from "three";
import type { BossDef } from "../shared/sim.ts";
import { disposeAll, label } from "./actors.ts";
import { again } from "./again.ts";
import { Figure } from "./people.ts";

const cloth = (color: string, roughness = 0.85) => new THREE.MeshStandardMaterial({ color, roughness });

/** Horizontal stripes round a shirt, measured on the resting pose. */
function striped(a: string, b: string): THREE.MeshStandardMaterial {
  const m = cloth(a);
  m.onBeforeCompile = (s) => {
    s.uniforms.uStripe = { value: new THREE.Color(b) };
    // The files are in hundredths of a metre with z pointing up.
    s.vertexShader = `varying float vUp;\n${s.vertexShader}`.replace("#include <begin_vertex>", "#include <begin_vertex>\nvUp = position.z * 100.0;");
    s.fragmentShader = `varying float vUp;\nuniform vec3 uStripe;\n${s.fragmentShader}`.replace("#include <color_fragment>", "#include <color_fragment>\ndiffuseColor.rgb = mix(diffuseColor.rgb, uStripe, step(0.5, fract(vUp * 7.0)));");
  };
  m.customProgramCacheKey = () => "striped";
  return m;
}

/** The photo on a skin-coloured background, faded out before the edge of the face. */
async function faceTexture(def: BossDef): Promise<{ map: THREE.CanvasTexture; skin: THREE.Color }> {
  const image = await again(() => new THREE.ImageLoader().loadAsync(def.image));
  const [cx, cy, rx, ry] = def.face as [number, number, number, number];
  const canvas = document.createElement("canvas");
  const size = (canvas.width = canvas.height = 512);
  const g = canvas.getContext("2d", { willReadFrequently: true })!;
  g.imageSmoothingQuality = "high";
  g.drawImage(image, cx - rx, cy - ry, rx * 2, ry * 2, 0, 0, size, size);
  // Skin tone: the average of the middle of the face, for the neck, ears and hands.
  const px = g.getImageData(size * 0.3, size * 0.42, size * 0.4, size * 0.2).data;
  const sum = [0, 0, 0];
  for (let i = 0; i < px.length; i += 4) for (let k = 0; k < 3; k++) sum[k]! += px[i + k]!;
  const n = px.length / 4;
  const skin = new THREE.Color().setRGB(sum[0]! / n / 255, sum[1]! / n / 255, sum[2]! / n / 255, THREE.SRGBColorSpace);
  g.globalCompositeOperation = "destination-in";
  const fade = g.createRadialGradient(size / 2, size / 2, size * 0.4, size / 2, size / 2, size * 0.5);
  fade.addColorStop(0, "#000");
  fade.addColorStop(1, "transparent");
  g.fillStyle = fade;
  g.fillRect(0, 0, size, size);
  g.globalCompositeOperation = "destination-over";
  // Behind the photo: hair at the very top, skin below.
  const back = g.createLinearGradient(0, size * 0.1, 0, size * 0.24);
  back.addColorStop(0, def.hair.color);
  back.addColorStop(1, `#${skin.getHexString()}`);
  g.fillStyle = back;
  g.fillRect(0, 0, size, size);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  return { map, skin };
}

const HEAD = 0.27; // half the height of a head, on a body 1.78 m tall

/** A head that faces +z, standing on its chin at y = 0. */
function makeHead(def: BossDef, map: THREE.Texture, skin: THREE.Color): THREE.Group {
  const head = new THREE.Group();
  const [, , rx, ry] = def.face as [number, number, number, number];
  const w = HEAD * (rx / ry);
  const add = (g: THREE.BufferGeometry, m: THREE.Material, x = 0, y = 0, z = 0) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.position.set(x, y + HEAD, z);
    mesh.castShadow = true;
    head.add(mesh);
    return mesh;
  };
  // The photo goes straight onto the front, like a projector, so from the front it is exactly the photo.
  const ball = new THREE.SphereGeometry(1, 48, 32);
  const at = ball.attributes.position!;
  const uv = ball.attributes.uv!;
  for (let i = 0; i < at.count; i++) uv.setXY(i, at.getZ(i) > 0 ? at.getX(i) / 2 + 0.5 : 0, at.getZ(i) > 0 ? at.getY(i) / 2 + 0.5 : 0);
  ball.scale(w, HEAD, HEAD * 0.86);
  add(ball, new THREE.MeshStandardMaterial({ map, roughness: 0.75, emissive: "#ffffff", emissiveMap: map, emissiveIntensity: 0.3, color: "#c8c8c8" }));
  const flesh = new THREE.MeshStandardMaterial({ color: skin, roughness: 0.75 });
  for (const s of [-1, 1]) add(new THREE.SphereGeometry(0.05, 12, 10).scale(0.5, 1.2, 0.8), flesh, s * w * 1.0, -0.01, -0.01);
  add(new THREE.CylinderGeometry(0.085, 0.1, 0.2, 16), flesh, 0, -HEAD - 0.02, -0.03);

  const { style, color } = def.hair;
  const hair = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
  /** A cap over the top and back; lean pushes it backwards off the forehead. */
  const cap = (reach: number, lean: number, puff: number) =>
    add(new THREE.SphereGeometry(1, 40, 24, 0, Math.PI * 2, 0, reach).scale(w * puff, HEAD * puff, HEAD * 0.9 * puff).rotateX(-lean), hair, 0, 0.005, -0.012);
  if (style === "short") {
    cap(1.5, 0.5, 1.05);
  } else if (style === "long") {
    cap(1.6, 0.6, 1.08);
    for (let i = 0; i < 15; i++) { // locks down the sides and the back
      const a = Math.PI * (0.02 + (i / 14) * 0.96);
      const lock = add(new THREE.CapsuleGeometry(0.052, 0.3, 4, 10), hair, Math.cos(a) * w * 1.02, -0.13, -Math.sin(a) * HEAD * 0.86 - 0.01);
      lock.rotation.set(-0.08 * Math.sin(a), 0, 0.12 * Math.cos(a));
    }
  } else {
    const curl = new THREE.IcosahedronGeometry(1, 2);
    const count = 90;
    const curls = new THREE.InstancedMesh(curl, new THREE.MeshStandardMaterial({ roughness: 0.45 }), count);
    const o = new THREE.Object3D();
    let n = 0;
    for (let i = 0; n < count && i < 400; i++) { // evenly spread over a ball, leaving the face free
      const y = 1 - (i * 2) / 170;
      if (y < -0.75) break;
      const r = Math.sqrt(1 - y * y);
      const a = i * 2.39996;
      const [x, z] = [Math.cos(a) * r, Math.sin(a) * r];
      if (z > 0.12 && y < 0.72) continue;
      o.position.set(x * w * 1.22, y * HEAD * 1.14 + HEAD + 0.02, z * HEAD - 0.02);
      o.scale.setScalar(0.068 + 0.018 * Math.sin(i * 5.3));
      o.updateMatrix();
      curls.setMatrixAt(n, o.matrix);
      curls.setColorAt(n++, new THREE.Color().setHSL((x * 0.42 + 0.58 + y * 0.12 + 1) % 1, 0.85, 0.48));
    }
    curls.count = n;
    curls.castShadow = true;
    head.add(curls);
  }
  if (def.nose) { // a round red nose, exactly over the one in the photo
    const [u, v, r] = def.nose as [number, number, number];
    const [x, y] = [u * w, v * HEAD];
    add(new THREE.SphereGeometry(r, 20, 16), new THREE.MeshStandardMaterial({ color: "#d3161c", roughness: 0.18 }), x, y, HEAD * 0.86 * Math.sqrt(Math.max(0, 1 - u * u - v * v)) + r * 0.35);
  }
  return head;
}

/** The last boss has no photo: its head is the exam paper itself, and it is angry. */
function makePaper(): THREE.Group {
  const canvas = document.createElement("canvas");
  [canvas.width, canvas.height] = [512, 700];
  const g = canvas.getContext("2d")!;
  g.fillStyle = "#fbf8ee";
  g.fillRect(0, 0, 512, 700);
  g.fillStyle = "#1a1c22";
  g.textAlign = "center";
  g.font = "700 58px 'Barlow Condensed', sans-serif";
  g.fillText("FINAL EXAM", 256, 70);
  g.font = "600 26px 'Barlow Condensed', sans-serif";
  g.fillText("Time: 3 minutes      Marks: 100      Mercy: 0", 256, 108);
  g.fillRect(40, 124, 432, 4);
  g.globalAlpha = 0.35;
  for (let y = 150; y < 670; y += 22) g.fillRect(44, y, 300 + ((y * 37) % 120), 7);
  g.globalAlpha = 1;
  g.strokeStyle = g.fillStyle = "#d3161c";
  g.lineWidth = 12;
  g.beginPath();
  g.ellipse(410, 610, 58, 52, 0, 0, 7);
  g.stroke();
  g.font = "700 92px 'Barlow Condensed', sans-serif";
  g.fillText("F", 410, 642);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const head = new THREE.Group();
  const add = (geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number, turn = 0) => {
    const mesh = new THREE.Mesh(geo, m);
    mesh.position.set(x, y, z);
    mesh.rotation.z = turn;
    mesh.castShadow = true;
    head.add(mesh);
  };
  const paper = cloth("#f3efe2");
  const front = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
  for (let i = 3; i > 0; i--) add(new THREE.BoxGeometry(0.62, 0.84, 0.02), paper, i * 0.012, 0.4 - i * 0.008, -i * 0.03, i * 0.05);
  add(new THREE.BoxGeometry(0.62, 0.84, 0.03), [paper, paper, paper, paper, front, paper] as unknown as THREE.Material, 0, 0.4, 0);
  const hot = new THREE.MeshBasicMaterial({ color: new THREE.Color(4, 0.5, 0.2) });
  const dark = cloth("#14151a");
  for (const s of [-1, 1]) {
    add(new THREE.SphereGeometry(0.075, 20, 14).scale(1, 0.8, 0.5), dark, s * 0.13, 0.44, 0.02);
    add(new THREE.SphereGeometry(0.03, 12, 10), hot, s * 0.12, 0.435, 0.055);
    add(new THREE.BoxGeometry(0.2, 0.04, 0.05), dark, s * 0.13, 0.53, 0.035, s * 0.42);
  }
  add(new THREE.BoxGeometry(0.36, 0.11, 0.03), dark, 0, 0.24, 0.015);
  for (let i = 0; i < 6; i++) for (const s of [-1, 1]) add(new THREE.ConeGeometry(0.028, 0.05, 4), paper, (i - 2.5) * 0.06, 0.24 + s * 0.032, 0.035, s > 0 ? Math.PI : 0);
  return head;
}

const OUTFIT: Record<string, (skin: THREE.Material) => { body: "casual" | "beach"; paint: Record<string, THREE.Material>; extras: (torso: THREE.Object3D) => void }> = {
  shehryar: () => ({ body: "casual", paint: { LightBrown: cloth("#5d5a3a"), LightBlue: cloth("#23262e"), Red_Dark: cloth("#2b1d14") }, extras: () => {} }),
  amir: () => ({
    body: "beach", paint: { LightBrown: cloth("#ee6fae"), Red_Dark: cloth("#f07a1c"), White: cloth("#f07a1c") },
    extras: (back) => { // the purple backpack
      const purple = cloth("#8a5fb8");
      const pack = new THREE.Mesh(new THREE.CapsuleGeometry(0.15, 0.2, 6, 14).scale(1.15, 1, 0.62), purple);
      pack.position.set(0, 0, -0.21);
      const pocket = new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.08, 6, 12).scale(1.2, 1, 0.5), cloth("#b79adb"));
      pocket.position.set(0, -0.07, -0.31);
      back.add(pack, pocket);
      for (const s of [-1, 1]) {
        const strap = new THREE.Mesh(new THREE.TorusGeometry(0.17, 0.02, 8, 20, Math.PI * 1.1).rotateY(Math.PI / 2).rotateX(0.2), cloth("#b79adb"));
        strap.position.set(s * 0.13, 0.03, -0.02);
        back.add(strap);
      }
    },
  }),
  siraiki: () => ({
    body: "casual", paint: { LightBrown: cloth("#5b6a72"), LightBlue: cloth("#e8b32c"), Red_Dark: cloth("#d3161c"), White: cloth("#d3161c") },
    extras: (back) => { // a big circus collar
      for (let i = 0; i < 18; i++) {
        const a = (i / 18) * Math.PI * 2;
        const frill = new THREE.Mesh(new THREE.SphereGeometry(0.06, 10, 8).scale(1, 0.55, 1), cloth(["#e8b32c", "#2f9ad8", "#e0457a"][i % 3]!));
        frill.position.set(Math.cos(a) * 0.19, 0.2, Math.sin(a) * 0.17);
        back.add(frill);
      }
    },
  }),
  exam: () => ({
    body: "casual", paint: { LightBrown: cloth("#1b1d24"), LightBlue: cloth("#1b1d24"), Red_Dark: cloth("#0d0e12"), White: cloth("#0d0e12") },
    extras: (back) => { // a red pen across its back, as long as a sword
      const pen = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.1, 14), cloth("#d3161c", 0.3));
      const tip = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.12, 14).translate(0, 0.61, 0), cloth("#c9ced2", 0.3));
      pen.add(tip);
      pen.position.set(0, 0.05, -0.2);
      pen.rotation.z = 0.7;
      back.add(pen);
    },
  }),
  coder: () => ({ body: "casual", paint: { LightBrown: striped("#e0c98f", "#191614"), LightBlue: cloth("#2c3850"), Red_Dark: cloth("#191614") }, extras: () => {} }),
};

export class BossModel {
  root = new THREE.Group();
  private figure: Figure;
  private pivot = new THREE.Group();
  private bar: THREE.Mesh;
  private name: THREE.Sprite;
  private def: BossDef;
  private skull: THREE.Object3D | null = null;
  private flash = 0;
  private swing = 0;
  private fade = 0;
  private lastX = 0;
  private lastZ = 0;
  private pace = 0;
  private yaw = 0;
  /** What it is saying. Shown in place of its name, so it stays on screen when the boss is close. */
  private bubble: THREE.Sprite | null = null;
  private bubbleLeft = 0;
  private quietUntil = 0;
  private glow: THREE.MeshStandardMaterial[] = [];

  constructor(scene: THREE.Scene, def: BossDef) {
    this.def = def;
    const flesh = new THREE.MeshStandardMaterial({ color: "#b98360", roughness: 0.75 });
    const outfit = (OUTFIT[def.id] ?? OUTFIT.shehryar!)(flesh);
    this.figure = new Figure(outfit.body, (body) => {
      this.figure.paint({ ...outfit.paint, Skin: flesh, Skin_Darker: flesh, Eyebrows: null, Eye: null, Hair: null, Earrings: null });
      this.skull = body.getObjectByName("Head")!;
      for (const m of [...Object.values(outfit.paint), flesh]) this.glow.push(m as THREE.MeshStandardMaterial);
      const extras = new THREE.Group();
      outfit.extras(extras);
      extras.traverse((o) => { o.castShadow = true; });
      this.figure.attach(extras, "Torso", 0.12, 1);
    });
    if (def.final) {
      flesh.color.set("#e9e4d6"); // paper hands
      this.figure.attach(makePaper(), "Neck", 0.05, 0.55);
      this.fade = 9; // out of sight until it wakes up
    } else faceTexture(def).then(({ map, skin }) => {
      flesh.color.copy(skin);
      this.figure.attach(makeHead(def, map, skin), "Neck", 0.03, 0.55);
    }, () => console.warn(`Boss picture missing: ${def.image}`));

    const plane = (w: number, h: number, color: THREE.Color, z: number) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color, fog: false }));
      m.position.set(0, def.height + 0.35, z);
      return m;
    };
    this.bar = plane(1, 0.2, new THREE.Color(def.color).multiplyScalar(1.3), 0.02);
    this.name = label(def.name, 0.7);
    this.name.position.y = def.height + 0.9;
    const ring = new THREE.Mesh(new THREE.RingGeometry(def.radius * 0.9, def.radius * 1.05, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: new THREE.Color(def.color).multiplyScalar(1.6), transparent: true, opacity: 0.8, depthWrite: false }));
    ring.position.y = 0.14;
    this.figure.root.scale.set(1.12, 1, 1.12).multiplyScalar(def.height / 1.95); // the big head makes them a little taller than the body
    this.pivot.add(plane(3.1, 0.3, new THREE.Color("#0c0e14"), 0), this.bar);
    this.root.add(this.figure.root, this.pivot, this.name, ring);
    scene.add(this.root);
  }

  hit(): void {
    this.flash = 1;
  }

  /** Called when it attacks: it throws, and now and then says one of its lines. */
  attack(now: number): void {
    this.swing = 0.7;
    if (now < this.quietUntil) return;
    this.quietUntil = now + 5000 + Math.random() * 3000;
    this.hush();
    const { lines } = this.def;
    this.bubble = label(lines[Math.floor(Math.random() * lines.length)]!, 0.8);
    this.bubble.position.y = this.def.height + 0.9;
    this.bubbleLeft = 2.6;
    this.root.add(this.bubble);
    this.name.visible = false;
  }

  private hush(): void {
    if (this.bubble) disposeAll(this.bubble);
    this.bubble = null;
    this.name.visible = true;
  }

  update(x: number, z: number, hp: number, camera: THREE.Vector3, target: { x: number; z: number } | null, dt: number): void {
    this.flash = Math.max(0, this.flash - dt * 6);
    this.swing = Math.max(0, this.swing - dt);
    if ((this.bubbleLeft -= dt) < 0 || hp <= 0) this.hush();
    this.fade = hp > 0 ? 0 : this.fade + dt; // lies down, then goes
    this.root.visible = this.fade < 4;
    const [dx, dz] = [x - this.lastX, z - this.lastZ];
    this.lastX = x;
    this.lastZ = z;
    const speed = Math.min(8, Math.hypot(dx, dz) / Math.max(dt, 0.001));
    this.pace += (speed - this.pace) * Math.min(1, dt * 8);
    const want = this.swing > 0 && target ? Math.atan2(x - target.x, z - target.z) : speed > 0.3 ? Math.atan2(-dx, -dz) : target ? Math.atan2(x - target.x, z - target.z) : this.yaw;
    this.yaw += Math.atan2(Math.sin(want - this.yaw), Math.cos(want - this.yaw)) * Math.min(1, dt * 8);
    this.root.position.set(x, 0.05, z);
    const figure = this.figure.root;
    figure.rotation.y = this.yaw;
    this.pivot.rotation.y = Math.atan2(camera.x - x, camera.z - z);
    this.pivot.visible = hp > 0;
    this.name.visible = hp > 0 && !this.bubble;
    const size = this.def.height / 1.95;
    this.figure.play(hp <= 0 ? "Death" : this.swing > 0 ? "Punch_Right" : this.pace > 3.4 ? "Run" : this.pace > 0.4 ? "Walk" : "Idle", hp <= 0 ? 1 : this.swing > 0 ? 1.3 : this.pace > 0.4 ? Math.max(0.6, this.pace / (this.pace > 3.4 ? 5 : 1.6) / size) : 1, dt);
    if (this.skull) this.skull.scale.setScalar(0.001); // the body's own head is shrunk away
    this.figure.carry();
    for (const m of this.glow) {
      m.emissive.setScalar(1);
      m.emissiveIntensity = this.flash * 0.7;
    }
    const share = Math.max(0.0001, hp / this.def.hp);
    this.bar.scale.x = 2.96 * share;
    this.bar.position.x = -1.48 * (1 - share);
  }
}
