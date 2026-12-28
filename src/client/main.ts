import "@fontsource/barlow-condensed/400.css";
import "@fontsource/barlow-condensed/600.css";
import "@fontsource/barlow-condensed/700.css";
import "./style.css";
import * as THREE from "three";
import { rayCylinder, rayHit } from "../shared/collision.ts";
import { buildLayout } from "../shared/layout.ts";
import { cleanLook, LOOKS, SLOTS, type Look } from "../shared/looks.ts";
import { mover, stepMover } from "../shared/movement.ts";
import { ROOM_CODE, type Mode } from "../shared/protocol.ts";
import * as R from "../shared/rules.ts";
import { bossDefs } from "../shared/sim.ts";
import { PlayerModel, Projectiles } from "./actors.ts";
import { QUIZ, QUIZ_MS } from "../shared/quiz.ts";
import { BossModel } from "./bosses.ts";
import { Cats } from "./cats.ts";
import { buildCampus } from "./campus.ts";
import { Effects } from "./effects.ts";
import { BAGUETTE, CHAPPAL, CHICKEN, TORCH, ViewModel } from "./guns.ts";
import { Input } from "./input.ts";
import { Net } from "./net.ts";
import { LEVELS, savedLevel, type Level } from "./quality.ts";
import { Snacks } from "./snacks.ts";
import { play as sound, startSound, toggleSound, type Sound } from "./sound.ts";
import { Torches, type Holder } from "./torches.ts";
import { $, Hud } from "./ui.ts";

// --- Scene -------------------------------------------------------------------------------------
await document.fonts.load("700 88px 'Barlow Condensed'").catch(() => {}); // signs are painted with this font
const map = buildLayout();
const renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>("view"), powerPreference: "high-performance" });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
const FOV = 74;
const camera = new THREE.PerspectiveCamera(FOV, 1, 0.08, 6000);
scene.add(camera); // so that what you hold can hang from it
let level: Level = savedLevel();
/** Shrinks the drawn resolution when the frame rate drops. 1 is full. */
let scale = 1;
const campus = buildCampus(scene, renderer, map, LEVELS.high.grass);
const effects = new Effects(renderer, scene, camera, campus.sun, LEVELS[level]);
const shots = new Projectiles(scene, map);
const bosses = bossDefs.map((d) => new BossModel(scene, d));
const others = new Map<string, PlayerModel>();
const glows = bossDefs.map((d) => new THREE.Color(d.color).multiplyScalar(4.5));
const input = new Input(renderer.domElement);
const hands = new ViewModel(camera);
const torches = new Torches(scene, map);
const snacks = new Snacks(scene, map.snacks);
const cats = new Cats(scene, map, [-47, 14]);
let night = false;
function setNight(on: boolean): void {
  if (on === night) return;
  night = on;
  campus.setNight(on);
  effects.setNight(on);
}

function resize(): void {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  effects.apply(LEVELS[level], scale);
}
// Changing the size wipes the canvas, so it only ever happens right before a new picture is drawn.
// Done anywhere else, the screen flashes black.
let resized = false;
addEventListener("resize", () => { resized = true; });

function setLevel(next: Level): void {
  level = next;
  scale = 1;
  campus.setGrass(LEVELS[level].grass);
  campus.setMirrors(level !== "low");
  resize();
}
setLevel(level);
// Draw one night frame now, behind the lobby, so that the first power cut does not make the game stutter.
setNight(true);
torches.update(true, camera, true, []);
effects.render(0);
setNight(false);
torches.update(false, camera, false, []);

// --- Lobby -------------------------------------------------------------------------------------
const nameBox = $<HTMLInputElement>("name");
const roomBox = $<HTMLInputElement>("room");
const quality = $<HTMLSelectElement>("quality");
const LETTERS = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
const invited = new URLSearchParams(location.search).get("room")?.toUpperCase() ?? "";
nameBox.value = localStorage.getItem("name") ?? "";
roomBox.value = ROOM_CODE.test(invited) ? invited : Array.from({ length: 5 }, () => LETTERS[Math.floor(Math.random() * LETTERS.length)]).join("");
quality.value = level;
quality.onchange = () => {
  localStorage.setItem("quality", quality.value);
  setLevel(quality.value as Level);
};

const modes = [...document.querySelectorAll<HTMLInputElement>("input[name=mode]")];
const chosen = () => modes.find((m) => m.checked)!.value as Mode;
for (const m of modes) m.onchange = () => setNight(chosen() === "hide");

// Your character: one row of arrows for each thing you can change.
let look: Look = cleanLook(JSON.parse(localStorage.getItem("look") ?? "null") ?? LOOKS_RANDOM());
let preview: PlayerModel | null = null;
function LOOKS_RANDOM(): Look {
  return SLOTS.map((s) => Math.floor(Math.random() * LOOKS[s].length));
}
const LABELS = { body: "Outfit", color: "Colour", hat: "Hat", face: "Face", back: "Back" };
const rows = SLOTS.map((slot, i) => {
  const row = document.createElement("div");
  const name = document.createElement("span");
  name.textContent = LABELS[slot];
  const value = document.createElement("output");
  const arrow = (text: string, by: number, what: string) => {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = text;
    b.ariaLabel = `${what} ${LABELS[slot].toLowerCase()}`;
    b.onclick = () => wear(look.map((v, k) => (k === i ? (v + by + LOOKS[slot].length) % LOOKS[slot].length : v)));
    return b;
  };
  row.append(name, arrow("‹", -1, "Previous"), value, arrow("›", 1, "Next"));
  $("wardrobe").append(row);
  return value;
});
function wear(next: Look): void {
  look = next;
  localStorage.setItem("look", JSON.stringify(look));
  SLOTS.forEach((slot, i) => {
    rows[i]!.textContent = slot === "color" ? "" : LOOKS[slot][look[i]!]!;
    if (slot === "color") rows[i]!.style.background = LOOKS.color[look[i]!]!;
  });
  preview?.dispose();
  preview = new PlayerModel(scene, look, null);
}
$("shuffle").onclick = () => wear(LOOKS_RANDOM());
wear(look);

let net: Net | null = null;
let hud: Hud | null = null;

$("card").addEventListener("submit", (e) => {
  e.preventDefault();
  const room = roomBox.value.trim().toUpperCase();
  localStorage.setItem("name", nameBox.value.trim());
  history.replaceState(null, "", `/?room=${room}`);
  join(room, nameBox.value.trim(), chosen());
  startSound();
  input.start(); // must happen inside the click, or the browser refuses to capture the mouse
});

/** Back to the lobby, with everything from the match cleared away. */
function toLobby(): void {
  net?.leave();
  net = hud = null;
  offline = false;
  input.pause();
  for (const model of others.values()) model.dispose();
  others.clear();
  me.model?.dispose();
  me.model = null;
  me.quizEnds = 0;
  shots.clear();
  snacks.update(0, 0, camera.position);
  document.body.classList.remove("won", "rage");
  for (const id of ["hud", "menu", "quiz", "victory", "dark"]) $(id).hidden = true;
  $("lobby").hidden = false;
  $<HTMLButtonElement>("play").disabled = false;
  $("note").textContent = "";
  if (night) setNight(false);
  wear(look);
}
$("leave").onclick = toLobby;
$("resume").onclick = () => input.start();
$("pause").onclick = () => input.pause();
const speed = $("speed").querySelector("input")!;
speed.value = String(input.speed);
speed.oninput = () => {
  input.speed = Number(speed.value);
  localStorage.setItem("mouse", speed.value);
};

function join(room: string, name: string, mode: Mode): void {
  const note = (text: string, bad = false) => {
    $("note").textContent = text;
    $("note").classList.toggle("bad", bad);
    $<HTMLButtonElement>("play").disabled = !bad;
  };
  const n = new Net(room, name, mode, look);
  net = n;
  n.onStatus = (s) => {
    if (s === "connecting") note("Connecting");
    else if (s === "playing") {
      $("lobby").hidden = true;
      hud ??= new Hud(bossDefs, room);
      hud.mode(n.mode);
      setNight(n.mode === "hide");
      preview?.dispose();
      preview = null;
    } else if (s === "full" || s === "failed") {
      toLobby();
      note(s === "full" ? `Room ${room} already has ${R.MAX_PLAYERS} players. Pick another code.` : "Could not reach the room. Check your internet and try again.", true);
    }
    offline = s === "reconnecting";
  };
  n.onPlace = (x, y, z, first) => {
    const far = Math.hypot(x - me.x, z - me.z) > 6;
    Object.assign(me, mover(), { x, y, z });
    if (first || far) {
      me.eye = y;
      me.ammo = R.WEAPONS.map((w) => w.mag);
      me.readyAt = 0;
    }
    if (first) {
      me.weapon = 0; // a new seat on the server starts with the first weapon
      me.model?.dispose();
      me.model = null;
    }
  };
  n.onEvents = (events) => {
    const far = (x: number, y: number, z: number) => Math.hypot(x - me.x, y - me.y, z - me.z);
    const at = (id: string) => where(n, id) ?? me;
    for (const e of events) {
      if (e.k === "shot") {
        const boss = e.boss ? bossDefs.findIndex((b) => b.id === e.from) : -1;
        if (e.from !== n.id) {
          const color = boss >= 0 ? glows[boss]! : new THREE.Color(LOOKS.color[n.roster.get(e.from)?.look[1] ?? 0]).multiplyScalar(4);
          shots.fire(e.id, e.o, e.d, e.s, color, e.w, e.from);
          if (e.w < 0 || !e.id.includes(".") || e.id.endsWith(".0")) sound(`shot${Math.max(0, e.w)}` as Sound, far(...e.o));
        }
        if (boss >= 0) bosses[boss]!.attack(performance.now());
      } else if (e.k === "hit") {
        if (e.target === "caught") {
          shots.remove(e.id);
          if (e.id.startsWith(`${n.id}:`)) caught();
          continue;
        }
        shots.hit(e.id, ...e.at);
        const boss = bossDefs.findIndex((b) => b.id === e.target);
        if (boss >= 0) bosses[boss]!.hit();
        if ((boss >= 0 || (n.players.has(e.target) && e.target !== n.id)) && e.id.startsWith(`${n.id}:`)) {
          hud?.hitMarker();
          sound("hit");
        }
        if (e.id === "swing" || e.id.endsWith(":swing")) sound("slap", far(...e.at));
        if (e.target === n.id) {
          hurt = 1;
          sound("hurt");
        }
      } else if (e.k === "swing") {
        if (e.from === n.id) continue;
        others.get(e.from)?.swing();
        const p = at(e.from);
        sound("shot3", far(p.x, p.y, p.z));
      } else if (e.k === "boom") {
        shots.boom(e.id, e.w, ...e.at);
        sound(e.w === CHICKEN ? "cluck" : "boom", far(...e.at));
      } else if (e.k === "fling") {
        if (e.id === n.id) Object.assign(me, { vx: e.v[0], vy: e.v[1], vz: e.v[2], grounded: false, slide: 0 });
      } else if (e.k === "snack") {
        const s = map.snacks[e.i]!;
        sound("snack", far(s.x, s.y, s.z));
        if (e.id === n.id) hud?.feed({ chai: "Chai: you are fast", samosa: "Samosa: health restored", biryani: "Biryani: double damage" }[s.kind], true);
      } else if (e.k === "emote") {
        (e.id === n.id ? me.model : others.get(e.id))?.playEmote(e.e);
        const p = at(e.id);
        sound((["dance", "cry", "snore"] as const)[e.e]!, far(p.x, p.y, p.z));
      } else if (e.k === "kill") hud?.feed(`${e.victim} ${e.w < 0 ? "was failed by" : R.WEAPONS[e.w]!.verb} ${e.killer}`, e.boss);
      else if (e.k === "final") {
        hud?.feed("The Final Exam has started on the main lawn", true);
        sound("doom");
      } else if (e.k === "quiz") {
        const { q, a } = QUIZ[e.q]!;
        me.quizEnds = performance.now() + QUIZ_MS;
        hud?.quiz(q, a.map((_, i) => a[(i + e.turn) % 3]!), (i) => n.send({ t: "answer", a: i }));
        sound("bell");
      } else if (e.k === "marked") {
        if (e.id !== n.id) continue;
        me.quizEnds = performance.now() + 1500;
        hud?.quiz(e.right ? "Correct. GPA up 0.1" : "Wrong. GPA down 0.1");
        sound(e.right ? "right" : "wrong");
      } else if (e.k === "found") hud?.feed(`${e.by} found ${e.who}`, true);
      else if (e.k === "round") hud?.feed(`Searching this round: ${e.seekers.join(", ")}`, true);
      else shots.clear();
    }
  };
  n.connect();
}

// Esc frees the mouse; a click on the game takes it back.
renderer.domElement.addEventListener("click", () => { if (net && !input.active) input.start(); });

// --- You ---------------------------------------------------------------------------------------
const me = {
  ...mover(), model: null as PlayerModel | null, sentAt: 0, sent: "", shotAt: 0, shots: 0,
  /** Smoothed height of the feet, so stairs feel like a ramp. */
  eye: 0, crouch: 0, tilt: 0, fov: FOV, firstPerson: true,
  weapon: 0, ammo: R.WEAPONS.map((w) => w.mag) as number[], readyAt: 0, swappedAt: 0, reloading: false, torch: true, party: false, confettiAt: 0, meowAt: 0, quizEnds: 0, excuse: "",
};
let hurt = 0;
let offline = false;
/** Where someone is drawn right now. */
function where(n: Net, id: string): { x: number; y: number; z: number } | null {
  return id === n.id ? me : n.players.get(id)?.track.at(n.renderTime()) ?? null;
}
function caught(): void {
  if (me.weapon !== CHAPPAL) return;
  me.readyAt = Math.min(me.readyAt, performance.now());
  me.reloading = false;
}
const forward = new THREE.Vector3();
const side = new THREE.Vector3();
const pivot = new THREE.Vector3();

function walk(dt: number, boost: number): void {
  const before = { slide: me.slide, vy: me.vy };
  const len = Math.max(1, Math.hypot(input.right, input.forward));
  const [sin, cos] = [Math.sin(input.yaw), Math.cos(input.yaw)];
  stepMover(map, me, {
    x: (input.right * cos - input.forward * sin) / len, z: (-input.right * sin - input.forward * cos) / len,
    sprint: input.sprint, jump: input.jump, slide: input.took("slide"), boost,
  }, dt);
  if (me.slide > before.slide) sound("slide");
  if (input.jump && me.vy > before.vy + 5) sound("jump");
}

/** Through your own eyes, or over the shoulder and pulled in when a wall is behind you. */
function follow(dt: number, zoom: number, outside: boolean): void {
  const ease = (rate: number) => 1 - Math.exp(-dt * rate);
  const pace = Math.hypot(me.vx, me.vz);
  me.eye = Math.abs(me.y - me.eye) > 2.5 || !me.grounded ? me.y : me.eye + (me.y - me.eye) * ease(16);
  me.crouch += ((me.slide > 0 ? 0.75 : 0) - me.crouch) * ease(14);
  me.tilt += ((me.slide > 0 ? 0.05 : -input.right * 0.008) - me.tilt) * ease(10);
  const wide = FOV + Math.max(0, pace - R.WALK_SPEED) * 1.4;
  const want = zoom > 1 ? (Math.atan(Math.tan((FOV * Math.PI) / 360) / zoom) * 360) / Math.PI : wide;
  me.fov += (want - me.fov) * ease(14);
  if (Math.abs(camera.fov - me.fov) > 0.02) {
    camera.fov = me.fov;
    camera.updateProjectionMatrix();
  }
  input.sensitivity = me.fov / FOV;
  camera.rotation.set(input.pitch, input.yaw, me.tilt, "YXZ");
  camera.getWorldDirection(forward);
  if (!outside) {
    pivot.set(me.x, me.eye + R.EYE_HEIGHT - me.crouch, me.z);
    camera.position.copy(pivot);
  } else {
    side.set(Math.cos(input.yaw), 0, -Math.sin(input.yaw));
    const reach = (from: THREE.Vector3, dir: THREE.Vector3, far: number) =>
      Math.max(0, Math.min(far, rayHit(map, from.x, from.y, from.z, dir.x, dir.y, dir.z, far + 0.3) - 0.3));
    pivot.set(me.x, me.eye + 1.75 - me.crouch, me.z);
    pivot.addScaledVector(side, reach(pivot, side, 0.75));
    forward.negate();
    camera.position.copy(pivot).addScaledVector(forward, reach(pivot, forward, 3.9));
    forward.negate();
  }
  camera.updateMatrixWorld();
}

function reload(n: Net, now: number): void {
  const w = R.WEAPONS[me.weapon]!;
  if (!w.reload || now < me.readyAt || me.ammo[me.weapon] === w.mag) return;
  me.ammo[me.weapon] = w.mag;
  me.readyAt = now + w.reload;
  me.reloading = true;
  n.send({ t: "reload" });
  sound("reload");
}

function weapons(n: Net, now: number): void {
  if (now >= me.readyAt) me.reloading = false;
  const count = R.WEAPONS.length;
  let pick = me.weapon;
  for (let i = 0; i < count; i++) if (input.took(`weapon${i}` as "weapon0")) pick = i;
  if (input.took("next")) pick = (pick + 1) % count;
  if (input.took("previous")) pick = (pick + count - 1) % count;
  // One turn of a mouse wheel arrives as many small ones.
  if (pick !== me.weapon && now - me.swappedAt > 160) {
    me.weapon = pick;
    me.swappedAt = now;
    me.readyAt = Math.max(me.readyAt, now + 200);
    n.send({ t: "weapon", w: pick });
  }
  if (input.took("reload")) reload(n, now);
  if (input.fire) shoot(n, now);
}

function shoot(n: Net, now: number): void {
  const w = R.WEAPONS[me.weapon]!;
  if (now - me.shotAt < w.every || now < me.readyAt || me.ammo[me.weapon]! <= 0) return;
  me.shotAt = now;
  // Find what the crosshair covers, then fire from the hand towards that point.
  const c = camera.position;
  let dist = Math.min(200, rayHit(map, c.x, c.y, c.z, forward.x, forward.y, forward.z, 200));
  if (n.mode === "boss") n.bosses.forEach((b, i) => {
    const at = b.track.at(n.renderTime());
    const d = bossDefs[i]!;
    if (at && b.hp > 0) dist = Math.min(dist, rayCylinder(c.x, c.y, c.z, forward.x, forward.y, forward.z, 200, at.x, 0, at.z, d.radius, d.height));
  });
  if (n.mode === "brawl") for (const [id, p] of n.players) {
    const at = id !== n.id && p.hp > 0 && p.track.at(n.renderTime());
    if (at) dist = Math.min(dist, rayCylinder(c.x, c.y, c.z, forward.x, forward.y, forward.z, 200, at.x, at.y, at.z, 0.6, R.PLAYER_HEIGHT));
  }
  const aim = c.clone().addScaledVector(forward, Math.max(dist, me.firstPerson ? 1.5 : 5));
  const from = [me.x, me.y + R.MUZZLE_HEIGHT, me.z] as const;
  const d = aim.clone().sub(new THREE.Vector3(...from)).normalize();
  const id = ++me.shots;
  // Draw it now, let the server decide what it hits.
  if (!w.melee) R.pellets(me.weapon, [d.x, d.y, d.z]).forEach((p, i) => shots.fire(`${n.id}:${id}.${i}`, from, p, w.speed, null, me.weapon, n.id));
  sound(`shot${me.weapon}` as Sound);
  me.model?.swing(me.weapon === BAGUETTE);
  hands.fire(me.weapon);
  input.pitch = Math.min(1.5, input.pitch + [0.002, 0.02, 0.028, 0, 0, 0.008, 0.015][me.weapon]!);
  n.send({ t: "shoot", n: id, at: [aim.x, aim.y, aim.z] });
  if (!w.melee && --me.ammo[me.weapon]! === 0) { // the server reloads by itself too
    me.ammo[me.weapon] = w.mag;
    me.readyAt = now + w.reload;
    me.reloading = true;
  }
}

function report(n: Net, now: number): void {
  if (now - me.sentAt < R.SEND_MS) return;
  const msg = {
    t: "move", x: +me.x.toFixed(2), y: +me.y.toFixed(2), z: +me.z.toFixed(2), yaw: +input.yaw.toFixed(2), pitch: +input.pitch.toFixed(2),
    slide: me.slide > 0 ? 1 : 0, torch: night && me.torch ? 1 : 0,
  } as const;
  const text = JSON.stringify(msg);
  if (text === me.sent) return; // standing still costs nothing
  me.sent = text;
  me.sentAt = now;
  n.send(msg);
}

// For looking around from the browser console on your own machine: game.view = { from: [0,50,0], to: [0,0,10] }
const debug: { view: { from: [number, number, number]; to: [number, number, number] } | null } = { view: null };
if (location.hostname === "localhost") {
  Object.assign(window, { game: Object.assign(debug, { me, input, renderer, scene, effects, camera, campus, bosses, setNight, map, net: () => net }) });
}

// --- Every frame -------------------------------------------------------------------------------
let last = performance.now();
let slowFor = 0;

const EXCUSES = [
  "Short attendance", "Segmentation fault", "Withdrawn from the course", "See you in summer semester", "Your code did not compile",
  "Plagiarism detected", "The deadline was yesterday", "Grade: F", "Absent on quiz day", "Your group did nothing",
];

function play(n: Net, now: number, dt: number): void {
  const mine = n.players.get(n.id);
  const alive = !!mine && mine.hp > 0;
  /** The seeker stands still in the dark while the others hide. */
  const blind = n.round?.phase === "hide" && !!mine?.seeker;
  const zoom = input.zoom && n.mode !== "hide" && alive ? R.WEAPONS[me.weapon]!.zoom : 1;
  if (input.took("view")) me.firstPerson = !me.firstPerson;
  if (input.took("torch")) me.torch = !me.torch;
  if (input.took("mute")) hud?.feed(toggleSound() ? "Sound off" : "Sound on", false);
  R.EMOTES.forEach((_, i) => {
    if (input.took(`emote${i as 0 | 1 | 2}`) && alive) n.send({ t: "emote", e: i });
  });
  if (me.quizEnds) {
    for (const i of [0, 1, 2] as const) if (input.took(`answer${i}`)) n.send({ t: "answer", a: i });
    if (now > me.quizEnds) {
      me.quizEnds = 0;
      hud?.quiz("");
    }
  }
  const seeking = n.mode === "hide";
  const wantNight = seeking || n.dark > 0;
  if (wantNight !== night) {
    setNight(wantNight);
    if (!seeking) sound(wantNight ? "powerOff" : "powerOn");
  }
  const free = alive && !n.wonFor && !blind;
  if (free) walk(dt, mine.chai ? R.CHAI_SPEED : 1);
  // Your own emote is worth seeing, so step outside for it.
  const outside = !me.firstPerson || !!me.model?.emoting || n.wonFor > 0 || !alive;
  follow(dt, zoom, outside);
  if (free && !seeking) weapons(n, now);
  if (alive && !n.wonFor) report(n, now);

  const time = n.renderTime();
  const info = n.roster.get(n.id);
  const pace = me.grounded ? Math.hypot(me.vx, me.vz) : 0;
  const item = seeking ? TORCH : me.weapon;
  if (info) me.model ??= new PlayerModel(scene, info.look, null);
  if (me.model) {
    me.model.root.visible = outside || !alive;
    me.model.update({ x: me.x, y: me.eye, z: me.z, yaw: input.yaw }, item, !alive, me.slide > 0, false, (info?.gpa ?? 4) < R.GPA_PROBATION, dt);
  }
  hands.root.visible = !outside && alive && zoom < 3;
  hands.update(item, me.slide > 0 ? 0 : pace, zoom > 1, me.reloading, me.slide > 0, dt);

  const holders: Holder[] = [];
  for (const [id, r] of n.players) {
    const who = n.roster.get(id);
    if (id === n.id || !who) continue;
    let model = others.get(id);
    if (!model) others.set(id, (model = new PlayerModel(scene, who.look, who.name)));
    const at = r.track.at(time);
    if (!at) continue;
    // At night a name tag would give the hiding place away.
    model.update(at, seeking ? TORCH : r.weapon, r.hp <= 0, r.sliding, !seeking || r.seeker, who.gpa < R.GPA_PROBATION, dt);
    holders.push({ id, x: at.x, y: at.y, z: at.z, yaw: at.yaw, pitch: at.pitch, on: r.torch && !(r.seeker && n.round?.phase === "hide") });
  }
  for (const [id, model] of others) {
    if (n.players.has(id)) continue;
    model.dispose();
    others.delete(id);
  }
  torches.update(night, camera, me.torch && alive, holders);
  n.bosses.forEach((b, i) => {
    const at = b.track.at(time);
    bosses[i]!.root.visible = n.mode === "boss";
    if (at && n.mode === "boss") bosses[i]!.update(at.x, at.z, b.hp, camera.position, Math.hypot(at.x - me.x, at.z - me.z) < bossDefs[i]!.aggro ? me : null, dt);
    hud?.bossHp(i, b.hp / bossDefs[i]!.hp, !!bossDefs[i]!.final && b.hp <= 0);
  });

  snacks.update(n.snacks, now / 1000, camera.position);
  // The degree ceremony: everyone watches the best student dance in cap and gown.
  const class_ = [...n.roster.values()].sort((a, b) => b.gpa - a.gpa || b.damage - a.damage);
  const top = n.wonFor && class_[0] && where(n, class_[0].id);
  me.model?.ceremony(!!top && class_[0]!.id === n.id);
  for (const [id, model] of others) model.ceremony(!!top && class_[0]!.id === id);
  if (top) {
    if (!me.party) sound("win");
    if (now > me.confettiAt) {
      me.confettiAt = now + 450;
      shots.confetti(top.x + Math.random() * 4 - 2, top.y + 3.5, top.z + Math.random() * 4 - 2);
    }
    const a = now / 2600;
    const [cx, cz] = [Math.cos(a), Math.sin(a)];
    const room = Math.min(4.2, rayHit(map, top.x, top.y + 1.6, top.z, cx, 0, cz, 4.5) - 0.3); // stay on this side of walls
    camera.position.set(top.x + cx * room, top.y + 1.9, top.z + cz * room);
    camera.lookAt(top.x, top.y + (innerWidth > 760 ? 1.5 : 0.9), top.z);
    if (innerWidth > 760) camera.rotateY(0.3); // the results are on the left
    camera.updateMatrixWorld();
  }
  document.body.classList.toggle("won", !!top);
  me.party = !!top;

  // Cats feel sorry for whoever is doing worst. Never at hide and seek: they would give people away.
  const worst = class_.length > 1 && class_.at(-1)!.gpa < class_[0]!.gpa ? class_.at(-1)! : null;
  cats.update(!seeking, worst && where(n, worst.id), now / 1000, dt);
  if (worst?.id === n.id && now > me.meowAt) {
    if (me.meowAt) sound("meow", 6);
    me.meowAt = now + 15000 + Math.random() * 25000;
  }

  if (!hud) return;
  hud.health(mine?.hp ?? 0);
  hud.weapon(me.weapon, me.ammo[me.weapon]!, me.reloading);
  hud.scope(zoom >= 3);
  hud.gpa(info?.gpa ?? R.GPA_START);
  hud.ranking(n.mode === "brawl" ? [...n.roster.values()] : [], n.id);
  hud.buffs({ chai: !!mine?.chai, rage: !!mine?.rage, safe: !!mine?.safe && n.mode === "brawl", dark: seeking ? 0 : Math.ceil(n.dark / 1000), full: alive && mine.hp >= R.PLAYER_HP && map.snacks.some((s, i) => s.kind === "samosa" && n.snacks & (1 << i) && Math.hypot(s.x - me.x, s.z - me.z) < 1.6 && Math.abs(s.y - me.y) < 1.5) });
  hud.victory(n.wonFor, [...n.roster.values()], n.mode);
  $("dark").hidden = !blind;
  const secs = Math.ceil((n.round?.left ?? 0) / 1000);
  hud.round(n.round, !!mine?.seeker, [...n.players.values()].filter((p) => !p.seeker).length);
  $("menu").hidden = input.active || offline || n.wonFor > 0;
  if (alive) me.excuse = "";
  if (offline) hud.center("Connection lost", "Reconnecting");
  else if (n.wonFor) hud.center("");
  else if (mine && !alive) hud.center((me.excuse ||= EXCUSES[Math.floor(Math.random() * EXCUSES.length)]!), `Resit in ${Math.ceil(mine.respawnIn / 1000)}`);
  else if (!input.active) hud.center("");
  else if (n.round?.phase === "wait") hud.center("Waiting for friends", "Hide and seek needs two players. Share the room link.");
  else if (blind) hud.center("You are searching", `No peeking. Everyone is hiding for ${secs} more seconds.`);
  else if (n.round?.phase === "over") hud.center(n.round.seekersWon ? "Everyone was found" : "The hiders win", `Next round in ${secs}`);
  else hud.center("");
}

function idle(now: number, dt: number): void {
  const wide = innerWidth > 760;
  camera.position.set(-44, 1.75, 1);
  // Keep the character between the two cards, or above them on a phone.
  camera.lookAt(wide ? -46.9 : -47, wide ? 1.15 : 0.2, 14);
  if (camera.fov !== 50) {
    camera.fov = 50;
    camera.updateProjectionMatrix();
  }
  preview?.update({ x: -46.4, y: 0, z: 6, yaw: Math.sin(now / 1800) * 0.9 - 0.3 }, night ? TORCH : Math.floor(now / 4000) % R.WEAPONS.length, false, false, false, false, dt);
  hands.root.visible = false;
  camera.updateMatrixWorld();
  cats.update(!night, null, now / 1000, dt);
  torches.update(night, camera, false, []);
  bosses.forEach((b, i) => {
    const [x, z] = bossDefs[i]!.patrol[0] as [number, number];
    b.root.visible = !night;
    if (!night) b.update(x, z, bossDefs[i]!.final ? 0 : bossDefs[i]!.hp, camera.position, null, dt);
  });
}

/**
 * Smoothness first: whenever a second goes by below about 50 frames, draw fewer pixels.
 * Only when that is used up does the graphics level itself go down.
 */
function watchSpeed(dt: number): void {
  if (document.hidden || !input.active || dt > 0.5) return; // a hidden tab is slow on purpose
  slowFor = dt > 1 / 50 ? slowFor + dt : Math.max(0, slowFor - dt * 0.5);
  if (slowFor < 1) return;
  slowFor = 0;
  if (scale > 0.65) {
    scale *= 0.88;
    resized = true;
  } else if (level !== "low") {
    setLevel(level === "high" ? "medium" : "low");
    quality.value = level;
    hud?.feed(`Graphics lowered to ${level} to stay smooth`, false);
  }
}

renderer.setAnimationLoop((now) => {
  // Nobody is playing: draw a third as often and leave the battery alone.
  if (!input.active && !document.body.classList.contains("won") && now - last < 45 && !resized) return;
  const gap = (now - last) / 1000;
  const dt = Math.max(0, Math.min(0.1, gap)); // the first frame can be stamped before "last"
  last = now;
  if (debug.view) {
    camera.position.set(...debug.view.from);
    camera.lookAt(...debug.view.to);
    hands.root.visible = false;
  } else if (net?.id) play(net, now, dt);
  else idle(now, dt);
  hurt = Math.max(0, hurt - dt * 2.5);
  shots.update(dt, (id) => (net ? where(net, id) : null));
  campus.update(now / 1000, net?.id ? pivot : camera.position);
  watchSpeed(gap);
  if (resized) resize();
  resized = false;
  effects.render(hurt * 0.6);
});
