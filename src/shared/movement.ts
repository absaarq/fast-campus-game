// How a player runs, jumps, slides and climbs. Runs in the browser, and in the tests against the server's checks.
import { floorAt, headroomAt, pushOut } from "./collision.ts";
import type { Layout } from "./layout.ts";
import * as R from "./rules.ts";

export interface Mover {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  grounded: boolean;
  /** Seconds of slide left, and until the next one is allowed. */
  slide: number; rest: number;
}
/** x and z are where they want to go in the world, with a length of at most 1. */
export interface Wish { x: number; z: number; sprint: boolean; jump: boolean; slide: boolean; /** 1, or more after a chai */ boost: number }

export const mover = (): Mover => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, grounded: true, slide: 0, rest: 0 });

export function stepMover(map: Layout, m: Mover, w: Wish, dt: number): void {
  const len = Math.hypot(w.x, w.z);
  const pace = Math.hypot(m.vx, m.vz);
  m.rest = Math.max(0, m.rest - dt);
  if (w.slide && m.grounded && m.rest === 0 && len > 0.1 && pace > 4) {
    m.slide = R.SLIDE_MS / 1000;
    m.rest = (R.SLIDE_MS + R.SLIDE_REST_MS) / 1000;
    m.vx = (w.x / len) * R.SLIDE_SPEED * 0.97 * w.boost;
    m.vz = (w.z / len) * R.SLIDE_SPEED * 0.97 * w.boost;
  }
  if (w.jump && m.grounded) {
    m.vy = R.JUMP_SPEED;
    m.grounded = false;
    m.slide = 0; // jumping out of a slide keeps its speed
  }
  if (m.slide > 0) {
    m.slide = Math.max(0, m.slide - dt);
    const slow = Math.exp(-dt * 1.1);
    m.vx *= slow;
    m.vz *= slow;
  } else {
    // Quick to answer on the ground, a little steering in the air.
    const speed = (w.sprint ? R.SPRINT_SPEED : R.WALK_SPEED) * w.boost;
    const grip = 1 - Math.exp(-dt * (m.grounded ? 14 : len > 0.1 ? 2.2 : 0.4));
    m.vx += (w.x * speed - m.vx) * grip;
    m.vz += (w.z * speed - m.vz) * grip;
  }

  // Short steps, so that a slow frame cannot carry you through a thin wall or floor.
  const steps = Math.max(1, Math.ceil((Math.hypot(m.vx, m.vz, m.vy) * dt) / 0.2));
  const h = dt / steps;
  for (let i = 0; i < steps; i++) {
    const [x, z] = pushOut(map, m.x + m.vx * h, m.z + m.vz * h, R.PLAYER_RADIUS, m.y);
    m.x = x;
    m.z = z;
    const floor = floorAt(map, x, z, m.y);
    if (m.grounded) {
      if (m.y - floor <= R.STEP_UP) m.y = floor;
      else {
        m.grounded = false;
        m.vy = 0;
      }
      continue;
    }
    m.vy -= R.GRAVITY * h;
    m.y += m.vy * h;
    const roof = headroomAt(map, x, z, m.y);
    if (m.vy > 0 && m.y > roof) {
      m.y = Math.max(floor, roof);
      m.vy = 0;
    }
    if (m.y <= floor) {
      m.y = floor;
      if (m.vy <= 0) {
        m.grounded = true;
        m.vy = 0;
      }
    }
  }
}
