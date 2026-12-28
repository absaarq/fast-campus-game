// Every number that decides how the game feels, shared by browser and server.
export const TICK_MS = 50; // 20 updates a second
export const SEND_MS = 66; // how often a browser reports its position
export const MAX_PLAYERS = 12;

export const PLAYER_RADIUS = 0.45;
export const PLAYER_HEIGHT = 1.75;
export const PLAYER_HP = 100;
export const EYE_HEIGHT = 1.62;
export const RESPAWN_MS = 5000;

export const WALK_SPEED = 6;
export const SPRINT_SPEED = 9.5;
export const SLIDE_SPEED = 14; // at the start of a slide, then it slows down
export const SLIDE_MS = 750;
export const SLIDE_REST_MS = 500;
export const JUMP_SPEED = 8.2;
export const GRAVITY = 23;
export const JUMP_HEIGHT = (JUMP_SPEED * JUMP_SPEED) / (2 * GRAVITY); // about 1.45 m
export const STEP_UP = 0.6; // stairs and low edges you walk straight onto

export const MUZZLE_HEIGHT = 1.35;
export const SHOT_LIFE_MS = 2200;

export interface Weapon {
  name: string; damage: number; every: number; speed: number; mag: number; reload: number; zoom: number;
  /** Several bits per shot, spread over this many radians. */
  pellets?: number; spread?: number;
  /** Swung, not fired: how far it reaches in metres. */
  melee?: number;
  /** How hard it throws people, in m/s. */
  shove?: number;
  /** Flies out for this long (ms), then comes back to whoever threw it. */
  returns?: number;
  /** How fast it falls, how wide it bursts (m), and how long until it does (ms). */
  drop?: number; splash?: number; fuse?: number;
  /** What it does to people, for the feed: "Ali got baguetted by Sara". */
  verb: string;
}
export const WEAPONS: Weapon[] = [
  { name: "Blaster", damage: 9, every: 140, speed: 90, mag: 30, reload: 1300, zoom: 1.4, verb: "got debugged by" },
  { name: "Scattergun", damage: 8, every: 800, speed: 80, pellets: 8, spread: 0.055, mag: 6, reload: 1700, zoom: 1.2, verb: "got scattered by" },
  { name: "Longshot", damage: 75, every: 1300, speed: 220, mag: 5, reload: 2100, zoom: 4, verb: "failed from a distance, thanks to" },
  { name: "Baguette", damage: 40, every: 650, speed: 0, mag: 1, reload: 0, zoom: 1, melee: 4.2, shove: 15, verb: "got baguetted by" },
  { name: "Chappal", damage: 45, every: 500, speed: 27, mag: 1, reload: 2600, zoom: 1.2, returns: 850, verb: "met the flying chappal of" },
  { name: "Rubber chicken", damage: 70, every: 1100, speed: 19, mag: 3, reload: 1800, zoom: 1, drop: 16, splash: 4.5, shove: 11, fuse: 1700, verb: "was clucked by" },
  { name: "Samosa launcher", damage: 55, every: 750, speed: 36, mag: 4, reload: 2000, zoom: 1.2, drop: 5, splash: 3.2, shove: 10, fuse: 3000, verb: "got samosa'd by" },
];

// GPA instead of points
export const GPA_START = 2.5;
export const GPA_KILL = 0.2;
export const GPA_BOSS = 0.3;
export const GPA_DAMAGE = 0.0005; // for every point of damage to a boss
export const GPA_DEATH = 0.1;
export const GPA_PROBATION = 2;
export const GPA_TOP = 4; // the first one here graduates and wins the brawl
export const SAFE_MS = 1500; // nobody can hurt you just after you appear

// The power goes out every now and then
export const POWER_ON_MS = 120000;
export const POWER_CUT_MS = 30000;

export const SNACK_BACK_MS = 25000;
export const CHAI_MS = 10000;
export const CHAI_SPEED = 1.35;
export const SAMOSA_HP = 50;
export const BIRYANI_MS = 8000; // double damage
export const EMOTES = ["Victory dance", "Fake crying", "Asleep in class"];
export const EMOTE_MS = 2800;

export const BOSS_SHOT_SPEED = 21;
export const BOSS_SHOT_LIFE_MS = 3000;
export const BOSS_MELEE_DAMAGE = 20;
export const BOSS_MELEE_EVERY_MS = 1000;
export const VICTORY_MS = 20000; // victory screen, then a new match

// Night hide and seek
export const HIDE_MS = 30000; // time to hide while the seeker waits
export const SEEK_MS = 240000;
export const RESULT_MS = 10000;
export const TORCH_RANGE = 15;
export const TORCH_ANGLE = 0.3; // half the width of the beam that finds people, in radians
export const FIND_MS = 600; // how long the beam must stay on someone
export const PLAYERS_PER_SEEKER = 5;

export const IDLE_MS = 60000; // nobody touched anything: let the room sleep
export const KEEP_EMPTY_ROOM_MS = 120000; // time to refresh the page without losing progress

type Vec = [number, number, number];
/** Where each pellet of a shot goes. Browser and server run the same sum, so both see the same pattern. */
export function pellets(weapon: number, [dx, dy, dz]: Vec): Vec[] {
  const w = WEAPONS[weapon]!;
  if (!w.pellets) return [[dx, dy, dz]];
  const flat = Math.hypot(dx, dz) || 1e-6;
  const [rx, rz] = [-dz / flat, dx / flat]; // sideways
  const up: Vec = [-dy * (dx / flat), flat, -dy * (dz / flat)];
  return Array.from({ length: w.pellets }, (_, i) => {
    const r = i === 0 ? 0 : w.spread! * (i % 2 ? 1 : 0.55);
    const a = i * 2.4;
    const [s, u] = [Math.cos(a) * r, Math.sin(a) * r];
    const v: Vec = [dx + rx * s + up[0] * u, dy + up[1] * u, dz + rz * s + up[2] * u];
    const len = Math.hypot(...v);
    return [v[0] / len, v[1] / len, v[2] / len];
  });
}
