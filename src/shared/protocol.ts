// The messages browser and server send each other, as JSON over one WebSocket.
import { cleanLook, type Look } from "./looks.ts";
import { EMOTES, WEAPONS } from "./rules.ts";

/** brawl: everyone against everyone */
export type Mode = "boss" | "hide" | "brawl";
type Vec = [number, number, number];

export type ClientMsg =
  | { t: "join"; name: string; mode: Mode; look: Look }
  /** y is the height of the feet, slide and torch are 0 or 1 */
  | { t: "move"; x: number; y: number; z: number; yaw: number; pitch: number; slide: number; torch: number }
  | { t: "weapon"; w: number }
  | { t: "reload" }
  | { t: "emote"; e: number }
  /** surprise quiz: which of the three answers on screen */
  | { t: "answer"; a: number }
  | { t: "shoot"; n: number; at: Vec };

/** id, x, y, z, yaw, pitch, hp, ms until respawn, weapon, flags (1 sliding, 2 torch on, 4 seeker, 8 chai, 16 biryani, 32 just appeared) */
export type PlayerRow = [string, number, number, number, number, number, number, number, number, number];
/** x, z, hp (same order as bosses.json) */
export type BossRow = [number, number, number];
/** Night hide and seek: what is happening and for how much longer (ms). seekers: did they win the last round? */
export interface Round { phase: "wait" | "hide" | "seek" | "over"; left: number; seekersWon: boolean }

export type GameEvent =
  | { k: "shot"; id: string; from: string; boss: boolean; o: Vec; d: Vec; s: number; w: number }
  /** a baguette, for everyone else to see */
  | { k: "swing"; from: string }
  | { k: "boom"; id: string; w: number; at: Vec }
  /** someone was thrown: their browser moves them */
  | { k: "fling"; id: string; v: Vec }
  | { k: "snack"; id: string; i: number }
  | { k: "emote"; id: string; e: number }
  /** the last boss has woken up */
  | { k: "final" }
  /** q: place in QUIZ. turn: by how much its answers are moved round */
  | { k: "quiz"; q: number; turn: number }
  | { k: "marked"; id: string; right: boolean }
  | { k: "hit"; id: string; at: Vec; target: string; dmg: number }
  | { k: "kill"; killer: string; victim: string; boss: boolean; w: number }
  | { k: "found"; by: string; who: string }
  | { k: "round"; seekers: string[] }
  | { k: "reset" };

export interface RosterEntry { id: string; name: string; look: Look; gpa: number; damage: number; kills: number; deaths: number }

export type ServerMsg =
  | { t: "welcome"; id: string; x: number; y: number; z: number; mode: Mode }
  | { t: "full" }
  | { t: "roster"; players: RosterEntry[] }
  | { t: "place"; x: number; y: number; z: number }
  | { t: "state"; time: number; p: PlayerRow[]; b: BossRow[]; e: GameEvent[]; won: number; round: Round | null; /** ms of darkness left */ dark: number; /** which snacks are out, one bit each */ snacks: number };

export const ROOM_CODE = /^[A-Z0-9]{3,8}$/;

const finite = (...v: unknown[]) => v.every((n) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) < 1e6);

/** Never trust the browser: anything malformed becomes null. */
export function parseClientMsg(raw: unknown): ClientMsg | null {
  if (typeof raw !== "string" || raw.length > 512) return null;
  let m: any;
  try {
    m = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof m !== "object" || m === null) return null;
  if (m.t === "join" && typeof m.name === "string") {
    const name = m.name.replace(/[\p{C}\s]+/gu, " ").trim().slice(0, 16);
    return name ? { t: "join", name, mode: m.mode === "hide" || m.mode === "brawl" ? m.mode : "boss", look: cleanLook(m.look) } : null;
  }
  if (m.t === "move" && finite(m.x, m.y, m.z, m.yaw, m.pitch)) {
    return { t: "move", x: m.x, y: m.y, z: m.z, yaw: m.yaw, pitch: m.pitch, slide: m.slide ? 1 : 0, torch: m.torch ? 1 : 0 };
  }
  if (m.t === "weapon" && Number.isInteger(m.w) && m.w >= 0 && m.w < WEAPONS.length) return { t: "weapon", w: m.w };
  if (m.t === "emote" && Number.isInteger(m.e) && m.e >= 0 && m.e < EMOTES.length) return { t: "emote", e: m.e };
  if (m.t === "answer" && Number.isInteger(m.a) && m.a >= 0 && m.a < 3) return { t: "answer", a: m.a };
  if (m.t === "reload") return { t: "reload" };
  if (m.t === "shoot" && Number.isSafeInteger(m.n) && Array.isArray(m.at) && m.at.length === 3 && finite(...m.at)) {
    return { t: "shoot", n: m.n, at: m.at };
  }
  return null;
}
