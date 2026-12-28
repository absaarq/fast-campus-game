// The connection to the game room, and smoothing for everyone who is not you.
import type { Look } from "../shared/looks.ts";
import type { ClientMsg, GameEvent, Mode, RosterEntry, Round, ServerMsg } from "../shared/protocol.ts";

/** Others are drawn this far in the past, so there is always a next position to glide towards. */
const DELAY_MS = 120;

interface Sample { time: number; x: number; y: number; z: number; yaw: number; pitch: number }

export class Track {
  private samples: Sample[] = [];

  push(s: Sample): void {
    const last = this.samples.at(-1);
    // A respawn is a jump, not a very fast walk.
    if (last && Math.hypot(s.x - last.x, s.y - last.y, s.z - last.z) > 4) this.samples = [];
    this.samples.push(s);
    if (this.samples.length > 30) this.samples.shift();
  }

  at(time: number): Sample | null {
    const s = this.samples;
    const i = s.findIndex((x) => x.time > time);
    if (i === -1) return s.at(-1) ?? null;
    if (i === 0) return s[0]!;
    const a = s[i - 1]!;
    const b = s[i]!;
    const t = (time - a.time) / (b.time - a.time);
    const turn = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw));
    return { time, x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, pitch: a.pitch + (b.pitch - a.pitch) * t, z: a.z + (b.z - a.z) * t, yaw: a.yaw + turn * t };
  }
}

export interface Remote { track: Track; hp: number; respawnIn: number; weapon: number; sliding: boolean; torch: boolean; seeker: boolean; chai: boolean; rage: boolean; safe: boolean }
type Status = "connecting" | "playing" | "reconnecting" | "full" | "failed";

export class Net {
  id = "";
  players = new Map<string, Remote>();
  bosses: Array<{ track: Track; hp: number }> = [];
  roster = new Map<string, RosterEntry>();
  wonFor = 0;
  mode: Mode;
  dark = 0;
  snacks = 0;
  private look: Look;
  round: Round | null = null;
  onEvents: (e: GameEvent[]) => void = () => {};
  onPlace: (x: number, y: number, z: number, first: boolean) => void = () => {};
  onStatus: (s: Status) => void = () => {};
  onRoster: () => void = () => {};
  private ws: WebSocket | null = null;
  private url: string;
  private name: string;
  private offset = -Infinity;
  private retries = 0;
  private left = false;

  constructor(room: string, name: string, mode: Mode, look: Look) {
    this.mode = mode;
    this.look = look;
    this.url = `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/ws/${room}`;
    this.name = name;
  }

  /** Out of the room for good. */
  leave(): void {
    this.left = true;
    this.ws?.close();
  }

  connect(): void {
    if (this.left) return;
    this.onStatus(this.retries ? "reconnecting" : "connecting");
    const ws = new WebSocket(this.url);
    this.ws = ws;
    ws.onopen = () => this.send({ t: "join", name: this.name, mode: this.mode, look: this.look });
    ws.onmessage = (e) => this.receive(JSON.parse(e.data as string) as ServerMsg);
    ws.onclose = (e) => {
      if (this.left) return;
      if (e.code === 4001) return this.onStatus("full");
      if (this.retries >= 40) return this.onStatus("failed");
      // Some networks cut most of Chrome's encrypted (ECH) handshakes to workers.dev at once, so try again quickly, then slow down.
      setTimeout(() => this.connect(), (this.retries++ < 25 ? 80 : 2000) + Math.random() * 100);
    };
  }

  send(m: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(m));
  }

  /** The moment to draw, on the server's clock. */
  renderTime(): number {
    return performance.now() + this.offset - DELAY_MS;
  }

  private receive(m: ServerMsg): void {
    if (this.left) return;
    if (m.t === "welcome") {
      this.id = m.id;
      this.retries = 0;
      this.offset = -Infinity;
      this.players.clear();
      this.bosses = [];
      this.mode = m.mode; // whoever opened the room chose
      this.onPlace(m.x, m.y, m.z, true);
      this.onStatus("playing");
    } else if (m.t === "place") this.onPlace(m.x, m.y, m.z, false);
    else if (m.t === "roster") {
      this.roster = new Map(m.players.map((p) => [p.id, p]));
      this.onRoster();
    } else if (m.t === "state") {
      // The quickest packet is the best clue to the server's clock; drift the rest of the way.
      const seen = m.time - performance.now();
      this.offset = seen > this.offset ? seen : this.offset + (seen - this.offset) * 0.02;
      const here = new Set<string>();
      for (const [id, x, y, z, yaw, pitch, hp, respawnIn, weapon, flags] of m.p) {
        here.add(id);
        let r = this.players.get(id);
        if (!r) this.players.set(id, (r = { track: new Track(), hp, respawnIn, weapon, sliding: false, torch: false, seeker: false, chai: false, rage: false, safe: false }));
        r.track.push({ time: m.time, x, y, z, yaw, pitch });
        r.hp = hp;
        r.respawnIn = respawnIn;
        r.weapon = weapon;
        r.sliding = (flags & 1) > 0;
        r.torch = (flags & 2) > 0;
        r.seeker = (flags & 4) > 0;
        r.chai = (flags & 8) > 0;
        r.rage = (flags & 16) > 0;
        r.safe = (flags & 32) > 0;
      }
      for (const id of this.players.keys()) if (!here.has(id)) this.players.delete(id);
      m.b.forEach(([x, z, hp], i) => {
        const b = (this.bosses[i] ??= { track: new Track(), hp });
        b.track.push({ time: m.time, x, y: 0, z, yaw: 0, pitch: 0 });
        b.hp = hp;
      });
      this.wonFor = m.won;
      this.round = m.round;
      this.dark = m.dark;
      this.snacks = m.snacks;
      if (m.e.length) this.onEvents(m.e);
    }
  }
}
