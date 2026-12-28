// The whole match as plain TypeScript: no network, no graphics, so tests can run it directly.
import bossDefs from "../map/bosses.json" with { type: "json" };
import { floorAt, insidePoly, pushOut, rayCylinder, rayHit } from "./collision.ts";
import type { Layout, Pt } from "./layout.ts";
import { cleanLook, type Look } from "./looks.ts";
import type { BossRow, ClientMsg, GameEvent, Mode, PlayerRow, RosterEntry, Round } from "./protocol.ts";
import { QUIZ, QUIZ_CAP, QUIZ_EVERY_MS, QUIZ_GPA, QUIZ_MS } from "./quiz.ts";
import * as R from "./rules.ts";

export { bossDefs };
export type BossDef = (typeof bossDefs)[number];

export interface Player {
  id: string; name: string; look: Look; gpa: number;
  x: number; y: number; z: number; yaw: number; pitch: number; slide: number; torch: number;
  hp: number; respawnAt: number;
  damage: number; kills: number; deaths: number;
  movedAt: number; reach: number; shotAt: number;
  /** Height of the last floor stood on, and when. */
  groundY: number; groundAt: number;
  weapon: number; ammo: number[]; readyAt: number;
  /** Hide and seek: is it their job to search, and how long a torch has been on them. */
  seeker: boolean; lit: number; sought: number;
  /** Until when: thrown through the air, on chai, on biryani, just appeared, next emote. */
  flungUntil: number; fastUntil: number; rageUntil: number; safeUntil: number; emoteAt: number;
}
type Move = Extract<ClientMsg, { t: "move" }>;
interface Boss { x: number; z: number; hp: number; waypoint: number; target: string | null; home: boolean; shotAt: number; meleeAt: number }
interface Shot {
  id: string; owner: string; boss: BossDef | null; weapon: number;
  x: number; y: number; z: number; dx: number; dy: number; dz: number;
  speed: number; damage: number; diesAt: number;
  /** Chappal: on its way back, and who it has hit on this leg. Chicken: lying on the ground. */
  turnAt?: number; home?: boolean; struck?: string[]; stuck?: boolean;
}
/** v goes up whenever this shape changes, so old saves are ignored. */
export interface Saved { v: 3; mode: Mode; players: Player[]; bosses: Boss[]; wonAt: number; phase: Round["phase"]; phaseEnds: number; seekersWon: boolean }

const round = (n: number) => Math.round(n * 100) / 100;

export class GameSim {
  players = new Map<string, Player>();
  bosses: Boss[] = [];
  wonAt = 0;
  mode: Mode = "boss";
  private phase: Round["phase"] = "wait";
  private phaseEnds = 0;
  private seekersWon = false;
  /** Set when names or scores change, so the room knows to resend the scoreboard. */
  rosterChanged = false;
  private map: Layout;
  private shots: Shot[] = [];
  private events: GameEvent[] = [];
  private moved: Array<{ id: string; x: number; y: number; z: number }> = [];
  private lastTick = 0;
  private bossShotCount = 0;
  /** When each snack is back on its table. */
  private snackAt: number[];
  private powerAt = 0;
  /** The quiz on screen, or when the next one comes. */
  private quiz: { turn: number; ends: number; answered: Set<string> } | null = null;
  private quizAt = 0;
  private arena: Array<[number, number, number]>;

  constructor(map: Layout, saved?: Saved) {
    this.map = map;
    this.snackAt = map.snacks.map(() => 0);
    this.arena = arenaSpots(map);
    this.resetBosses();
    // A save from before bosses.json changed no longer lines up, so ignore it.
    if (saved?.v === 3 && saved.bosses.length === bossDefs.length) {
      this.players = new Map(saved.players.map((p) => [p.id, p]));
      this.bosses = saved.bosses;
      this.wonAt = saved.wonAt;
      this.mode = saved.mode;
      this.phase = saved.phase;
      this.phaseEnds = saved.phaseEnds;
      this.seekersWon = saved.seekersWon;
    }
  }

  save(): Saved {
    return {
      v: 3, mode: this.mode, players: [...this.players.values()], bosses: this.bosses, wonAt: this.wonAt,
      phase: this.phase, phaseEnds: this.phaseEnds, seekersWon: this.seekersWon,
    };
  }

  private resetBosses(): void {
    this.bosses = bossDefs.map((d) => ({
      x: d.patrol[0]![0]!, z: d.patrol[0]![1]!, hp: d.final ? 0 : d.hp, // the final sleeps until the others are gone
      waypoint: 1,
      target: null, home: false, shotAt: 0, meleeAt: 0,
    }));
  }

  /** The gate, away from anyone standing there. In a brawl: anywhere on campus, as far from the others as possible. */
  private spawnPoint(): [number, number, number] {
    const others = [...this.players.values()].filter((p) => p.hp > 0);
    const room = ([x, y, z]: [number, number, number]) => Math.min(60, ...others.map((p) => Math.hypot(p.x - x, p.y - y, p.z - z)));
    if (this.mode === "brawl") {
      const some = Array.from({ length: 6 }, () => this.arena[Math.floor(Math.random() * this.arena.length)]!);
      return some.reduce((a, b) => (room(b) > room(a) ? b : a));
    }
    const all = this.map.spawns.map(([x, z]): [number, number, number] => [x, 0, z]);
    const free = all.filter((s) => room(s) >= 1.5);
    const from = free.length ? free : all;
    return from[Math.floor(Math.random() * from.length)]!;
  }

  addPlayer(id: string, name: string, now: number, mode: Mode = "boss", look: Look = cleanLook(null)): Player {
    if (this.players.size === 0 && mode !== this.mode) this.startMode(mode); // whoever opens the room chooses
    const [x, y, z] = this.spawnPoint();
    const p: Player = {
      id, name, look, gpa: R.GPA_START, x, y, z, yaw: 0, pitch: 0, slide: 0, torch: 0, hp: R.PLAYER_HP, respawnAt: 0,
      damage: 0, kills: 0, deaths: 0, movedAt: now, reach: 0, shotAt: 0, groundY: y, groundAt: now,
      flungUntil: 0, fastUntil: 0, rageUntil: 0, safeUntil: now + R.SAFE_MS, emoteAt: 0,
      weapon: 0, ammo: R.WEAPONS.map((w) => w.mag), readyAt: 0, seeker: this.mode === "hide" && this.phase === "seek", lit: 0, sought: 0,
    };
    this.players.set(id, p);
    this.rosterChanged = true;
    return p;
  }

  removePlayer(id: string): void {
    if (this.players.delete(id)) this.rosterChanged = true;
  }

  private startMode(mode: Mode): void {
    this.mode = mode;
    this.phase = "wait";
    this.wonAt = 0;
    this.shots = [];
    this.resetBosses();
  }

  /** The browser proposes a position. Too far, too high, or through a wall, and it is sent back. */
  move(id: string, m: Move, now: number): void {
    const p = this.players.get(id);
    if (!p || p.hp <= 0) return;
    p.yaw = m.yaw;
    p.pitch = m.pitch;
    p.torch = m.torch;
    p.slide = m.slide;
    // Unused distance builds up for a second, so a late packet is not mistaken for cheating.
    const perSecond = now < p.flungUntil ? FLUNG_SPEED : R.SLIDE_SPEED * (now < p.fastUntil + 300 ? R.CHAI_SPEED : 1);
    p.reach = Math.min(perSecond, p.reach + (perSecond * Math.max(0, now - p.movedAt)) / 1000);
    p.movedAt = now;
    const flat = Math.hypot(m.x - p.x, m.z - p.z);
    const dist = Math.hypot(flat, m.y - p.y);
    if (dist < 1e-4) return;
    const waiting = this.mode === "hide" && this.phase === "hide" && p.seeker;
    if (waiting || flat > p.reach + 0.05 || !this.canBeAt(p, m, dist, now)) {
      this.moved.push({ id, x: p.x, y: p.y, z: p.z });
      return;
    }
    p.reach -= flat;
    p.x = m.x;
    p.y = m.y;
    p.z = m.z;
  }

  private canBeAt(p: Player, { x, y, z }: Move, dist: number, now: number): boolean {
    const [cx, cz] = pushOut(this.map, x, z, R.PLAYER_RADIUS, y);
    if (Math.hypot(cx - x, cz - z) > 0.3) return false;
    if (rayHit(this.map, p.x, p.y + 1, p.z, (x - p.x) / dist, (y - p.y) / dist, (z - p.z) / dist, dist) < dist) return false;
    const floor = floorAt(this.map, x, z, y);
    if (y < floor - 0.3) return false; // positions are rounded, so on stairs it can be one step out
    // Someone who lands and jumps again may never be seen touching the floor, so close to it counts.
    if (y - floor < R.STEP_UP) {
      // Standing on something it could not have reached by jumping?
      if (floor > Math.max(p.groundY, p.y) + R.JUMP_HEIGHT + R.STEP_UP + 0.2) return false;
      p.groundY = floor;
      p.groundAt = now;
      return true;
    }
    if (now < p.flungUntil) return y < p.groundY + 14;
    if (y > Math.max(p.y, p.groundY + R.JUMP_HEIGHT + 0.3)) return false;
    // Past the top of a jump the only way is down, so nobody hovers.
    return now - p.groundAt < 700 || y < p.y - 0.01;
  }

  setWeapon(id: string, w: number, now: number): void {
    const p = this.players.get(id);
    if (!p || p.weapon === w) return;
    p.weapon = w;
    p.readyAt = Math.max(p.readyAt, now + 200); // swapping does not skip a reload
  }

  reload(id: string, now: number): void {
    const p = this.players.get(id);
    if (!p || p.readyAt > now) return;
    const w = R.WEAPONS[p.weapon]!;
    if (p.ammo[p.weapon] === w.mag) return;
    p.ammo[p.weapon] = w.mag;
    p.readyAt = now + w.reload;
  }

  shoot(id: string, n: number, at: [number, number, number], now: number): void {
    const p = this.players.get(id);
    if (!p || p.hp <= 0 || this.wonAt || this.mode === "hide") return;
    const w = R.WEAPONS[p.weapon]!;
    // Half a tick of slack: the browser's clock and ours drift slightly.
    const slack = R.TICK_MS / 2;
    if (now - p.shotAt < w.every - slack || now < p.readyAt - slack || p.ammo[p.weapon]! <= 0) return;
    const y = p.y + R.MUZZLE_HEIGHT;
    const dx = at[0] - p.x;
    const dy = at[1] - y;
    const dz = at[2] - p.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.1) return;
    p.shotAt = now;
    if (--p.ammo[p.weapon]! === 0) this.reload(id, now);
    p.safeUntil = 0; // no hiding behind it while shooting
    const damage = w.damage * (now < p.rageUntil ? 2 : 1);
    const dir: [number, number, number] = [dx / len, dy / len, dz / len];
    if (w.melee) return this.swing(p, w, dir, damage, now);
    R.pellets(p.weapon, dir).forEach(([dx, dy, dz], i) => this.fire({
      id: `${id}:${n}.${i}`, owner: id, boss: null, weapon: p.weapon, x: p.x, y, z: p.z, dx, dy, dz,
      speed: w.speed, damage, diesAt: now + (w.fuse ?? R.SHOT_LIFE_MS), turnAt: w.returns && now + w.returns, struck: [],
    }));
  }

  emote(id: string, e: number, now: number): void {
    const p = this.players.get(id);
    if (!p || p.hp <= 0 || now < p.emoteAt) return;
    p.emoteAt = now + 1000;
    this.events.push({ k: "emote", id, e });
  }

  /** Everyone in front and within reach gets it, and goes flying. */
  private swing(p: Player, w: R.Weapon, [dx, dy, dz]: [number, number, number], damage: number, now: number): void {
    this.events.push({ k: "swing", from: p.id });
    const y = p.y + R.MUZZLE_HEIGHT;
    const flat = Math.hypot(dx, dz) || 1;
    const reaches = (x: number, ty: number, z: number, size: number) => {
      const [ex, ey, ez] = [x - p.x, ty - y, z - p.z];
      const dist = Math.hypot(ex, ey, ez);
      if (dist > w.melee! + size) return false;
      if (dist < 0.3) return true;
      return (ex * dx + ey * dy + ez * dz) / dist > 0.45 && rayHit(this.map, p.x, y, p.z, ex / dist, ey / dist, ez / dist, dist) >= Math.min(dist, dist - size);
    };
    for (const t of this.targets(p.id, now)) {
      if (!reaches(t.x, t.y + 1, t.z, 0.4)) continue;
      this.hurt(t, damage, p.name, now, "swing", p);
      this.fling(t, [(dx / flat) * w.shove!, 7.5, (dz / flat) * w.shove!], now);
    }
    if (this.mode === "boss") this.bosses.forEach((b, i) => {
      const d = bossDefs[i]!;
      if (b.hp <= 0 || !reaches(b.x, Math.min(d.height - 0.5, y), b.z, d.radius)) return;
      this.events.push({ k: "hit", id: `${p.id}:swing`, target: d.id, dmg: Math.min(damage, b.hp), at: [round(b.x), round(y), round(b.z)] });
      this.hurtBoss(b, d, p.id, damage, now, p.weapon);
    });
  }

  /** The people someone can hurt. */
  private targets(owner: string, now: number): Player[] {
    return this.mode === "brawl" ? [...this.players.values()].filter((p) => p.id !== owner && p.hp > 0 && now >= p.safeUntil) : [];
  }

  private fling(p: Player, v: [number, number, number], now: number): void {
    p.flungUntil = now + 1600;
    p.reach = Math.max(p.reach, 8);
    this.events.push({ k: "fling", id: p.id, v: [round(v[0]), round(v[1]), round(v[2])] });
  }

  /** Feathers or crumbs everywhere. It never hurts whoever threw it, but it does throw them: useful for high jumps. */
  private explode(s: Shot, now: number): void {
    const w = R.WEAPONS[s.weapon]!;
    const [x, y, z] = [s.x, s.y, s.z];
    this.events.push({ k: "boom", id: s.id, w: s.weapon, at: [round(x), round(y), round(z)] });
    const owner = this.players.get(s.owner);
    const near = (tx: number, ty: number, tz: number, size: number) => {
      const [ex, ey, ez] = [tx - x, ty - y, tz - z];
      const dist = Math.hypot(ex, ey, ez);
      const gap = Math.max(0, dist - size);
      if (gap > w.splash! || (dist > 0.5 && rayHit(this.map, x, y + 0.15, z, ex / dist, ey / dist, ez / dist, dist) < gap - 0.2)) return null;
      return { share: 1 - 0.6 * (gap / w.splash!), ex: ex / (dist || 1), ez: ez / (dist || 1) };
    };
    for (const p of [...this.targets(s.owner, now), ...(owner && owner.hp > 0 ? [owner] : [])]) {
      const n = near(p.x, p.y + 1, p.z, 0.4);
      if (!n) continue;
      if (p !== owner) this.hurt(p, Math.round(s.damage * n.share), owner?.name ?? "Someone", now, s.id, owner, s.weapon);
      this.fling(p, [n.ex * w.shove! * n.share, w.shove! * n.share, n.ez * w.shove! * n.share], now);
    }
    if (this.mode === "boss") this.bosses.forEach((b, i) => {
      const d = bossDefs[i]!;
      const n = b.hp > 0 && near(b.x, Math.max(0.5, Math.min(d.height, y)), b.z, d.radius);
      if (!n) return;
      const dmg = Math.min(b.hp, Math.round(s.damage * n.share));
      this.events.push({ k: "hit", id: s.id, target: d.id, dmg, at: [round(x), round(y), round(z)] });
      this.hurtBoss(b, d, s.owner, dmg, now, s.weapon);
    });
  }

  private fire(s: Shot): void {
    this.shots.push(s);
    this.events.push({
      k: "shot", id: s.id, from: s.owner, boss: s.boss !== null, s: s.speed, w: s.weapon,
      o: [round(s.x), round(s.y), round(s.z)],
      d: [Math.round(s.dx * 1e4) / 1e4, Math.round(s.dy * 1e4) / 1e4, Math.round(s.dz * 1e4) / 1e4],
    });
  }

  tick(now: number): void {
    const dt = Math.min(0.25, this.lastTick ? (now - this.lastTick) / 1000 : R.TICK_MS / 1000);
    this.lastTick = now;
    for (const p of this.players.values()) {
      if (p.hp <= 0 && now >= p.respawnAt) this.respawn(p, now);
    }
    if (this.mode === "hide") return this.stepRound(now, dt * 1000);
    if (this.wonAt) {
      if (now - this.wonAt >= R.VICTORY_MS) this.newMatch(now);
      return;
    }
    this.stepPower(now);
    this.stepQuiz(now);
    this.stepSnacks(now);
    if (this.mode === "boss") this.bosses.forEach((b, i) => {
      if (b.hp > 0) this.stepBoss(b, bossDefs[i]!, now, dt);
    });
    this.shots = this.shots.filter((s) => {
      if (now < s.diesAt) return this.stepShot(s, dt, now);
      if (R.WEAPONS[s.weapon]?.splash) this.explode(s, now);
      return false;
    });
  }

  private stepQuiz(now: number): void {
    if (this.quiz && now >= this.quiz.ends) this.quiz = null;
    if (!this.quizAt || now > this.quizAt + 5000) this.quizAt = now + QUIZ_EVERY_MS; // new, or back from sleep
    if (now < this.quizAt) return;
    this.quizAt = now + QUIZ_EVERY_MS;
    this.quiz = { turn: Math.floor(Math.random() * 3), ends: now + QUIZ_MS, answered: new Set() };
    this.events.push({ k: "quiz", q: Math.floor(Math.random() * QUIZ.length), turn: this.quiz.turn });
  }

  answer(id: string, a: number, now: number): void {
    const p = this.players.get(id);
    if (!p || !this.quiz || now >= this.quiz.ends || this.quiz.answered.has(id)) return;
    this.quiz.answered.add(id);
    const right = (a + this.quiz.turn) % 3 === 0;
    p.gpa = right ? Math.max(p.gpa, Math.min(QUIZ_CAP, p.gpa + QUIZ_GPA)) : Math.max(0, p.gpa - QUIZ_GPA);
    this.rosterChanged = true;
    this.events.push({ k: "marked", id, right });
  }

  /** Load shedding. */
  private stepPower(now: number): void {
    if (!this.powerAt || now > this.powerAt + R.POWER_CUT_MS + 5000) this.powerAt = now + R.POWER_ON_MS; // new, or back from sleep
    else if (now >= this.powerAt + R.POWER_CUT_MS) this.powerAt = now + R.POWER_ON_MS;
  }

  dark(now: number): number {
    return this.mode !== "hide" && !this.wonAt && this.powerAt && now >= this.powerAt ? Math.max(0, this.powerAt + R.POWER_CUT_MS - now) : 0;
  }

  private stepSnacks(now: number): void {
    this.map.snacks.forEach((s, i) => {
      if (now < this.snackAt[i]!) return;
      for (const p of this.players.values()) {
        if (p.hp <= 0 || Math.hypot(p.x - s.x, p.z - s.z) > 1.3 || Math.abs(p.y - s.y) > 1.5) continue;
        if (s.kind === "samosa" && p.hp >= R.PLAYER_HP) continue; // leave it for someone who needs it
        if (s.kind === "samosa") p.hp = Math.min(R.PLAYER_HP, p.hp + R.SAMOSA_HP);
        else if (s.kind === "chai") p.fastUntil = now + R.CHAI_MS;
        else p.rageUntil = now + R.BIRYANI_MS;
        this.snackAt[i] = now + R.SNACK_BACK_MS;
        this.events.push({ k: "snack", id: p.id, i });
        return;
      }
    });
  }

  snacks(now: number): number {
    return this.mode === "hide" ? 0 : this.snackAt.reduce((bits, at, i) => (now >= at ? bits | (1 << i) : bits), 0);
  }

  private respawn(p: Player, now: number): void {
    [p.x, p.y, p.z] = this.spawnPoint();
    p.groundY = p.y;
    p.fastUntil = p.rageUntil = p.flungUntil = 0;
    p.safeUntil = now + R.SAFE_MS;
    p.hp = R.PLAYER_HP;
    p.movedAt = p.groundAt = now;
    p.reach = p.lit = 0;
    p.ammo = R.WEAPONS.map((w) => w.mag);
    this.moved.push({ id: p.id, x: p.x, y: p.y, z: p.z });
  }

  // --- Night hide and seek -----------------------------------------------------------------------

  private stepRound(now: number, ms: number): void {
    const all = [...this.players.values()];
    const seekers = all.filter((p) => p.seeker);
    const hiders = all.filter((p) => !p.seeker);
    if (this.phase !== "wait" && this.phase !== "over" && all.length < 2) this.phase = "wait";
    if (this.phase === "wait") {
      for (const p of all) p.seeker = false;
      if (all.length >= 2) this.startRound(all, now);
    } else if (this.phase === "over") {
      if (now >= this.phaseEnds) this.phase = "wait";
    } else if (!hiders.length || !seekers.length) {
      // Everyone was found, or the last seeker left.
      if (hiders.length) this.phase = "wait";
      else this.endRound(true, now);
    } else if (this.phase === "hide") {
      if (now >= this.phaseEnds) {
        this.phase = "seek";
        this.phaseEnds = now + R.SEEK_MS;
      }
    } else {
      for (const h of hiders) {
        const by = seekers.find((s) => this.shinesOn(s, h));
        h.lit = by ? h.lit + ms : Math.max(0, h.lit - ms);
        if (!by || h.lit < R.FIND_MS) continue;
        h.seeker = true; // the found join the search
        h.lit = 0;
        h.deaths++;
        by.kills++;
        this.rosterChanged = true;
        this.events.push({ k: "found", by: by.name, who: h.name });
      }
      if (now >= this.phaseEnds && all.some((p) => !p.seeker)) this.endRound(false, now);
    }
  }

  /** Whoever has searched least goes first. */
  private startRound(all: Player[], now: number): void {
    const order = all.map((p) => ({ p, k: p.sought + Math.random() * 0.5 })).sort((a, b) => a.k - b.k).map((x) => x.p);
    const count = Math.ceil(all.length / R.PLAYERS_PER_SEEKER);
    const seekers = order.slice(0, count);
    for (const p of all) this.respawn(p, now);
    for (const p of seekers) {
      p.seeker = true;
      p.sought++;
    }
    this.phase = "hide";
    this.phaseEnds = now + R.HIDE_MS;
    this.events.push({ k: "round", seekers: seekers.map((p) => p.name) });
  }

  private endRound(seekersWon: boolean, now: number): void {
    this.seekersWon = seekersWon;
    this.phase = "over";
    this.phaseEnds = now + R.RESULT_MS;
  }

  private shinesOn(s: Player, h: Player): boolean {
    if (!s.torch) return false;
    const y = s.y + R.EYE_HEIGHT;
    const [dx, dy, dz] = [h.x - s.x, h.y + 1 - y, h.z - s.z];
    const len = Math.hypot(dx, dy, dz);
    if (len > R.TORCH_RANGE) return false;
    if (len < 1.2) return true;
    const flat = Math.cos(s.pitch);
    const facing = (-Math.sin(s.yaw) * flat * dx + Math.sin(s.pitch) * dy - Math.cos(s.yaw) * flat * dz) / len;
    return facing > Math.cos(R.TORCH_ANGLE) && rayHit(this.map, s.x, y, s.z, dx / len, dy / len, dz / len, len) >= len;
  }

  round(now: number): Round | null {
    return this.mode === "hide" ? { phase: this.phase, left: Math.max(0, this.phaseEnds - now), seekersWon: this.seekersWon } : null;
  }

  // --- Boss week ---------------------------------------------------------------------------------

  private newMatch(now: number): void {
    this.wonAt = 0;
    this.shots = [];
    this.resetBosses();
    for (const p of this.players.values()) {
      p.damage = p.kills = p.deaths = 0;
      p.gpa = R.GPA_START;
      this.respawn(p, now);
    }
    this.rosterChanged = true;
    this.events.push({ k: "reset" });
  }

  private stepBoss(b: Boss, d: BossDef, now: number, dt: number): void {
    const [hx, hz] = d.patrol[0] as Pt;
    if (Math.hypot(b.x - hx, b.z - hz) > d.leash) {
      b.home = true;
      b.target = null;
    }
    let target = b.target ? this.players.get(b.target) : undefined;
    if (target && (target.hp <= 0 || Math.hypot(target.x - b.x, target.z - b.z) > d.aggro * 1.6)) target = undefined;
    if (!target && !b.home) {
      let near = d.aggro;
      for (const p of this.players.values()) {
        const dist = Math.hypot(p.x - b.x, p.z - b.z);
        if (p.hp > 0 && dist < near) {
          near = dist;
          target = p;
        }
      }
    }
    b.target = target?.id ?? null;

    if (!target) {
      const [wx, wz] = d.patrol[b.waypoint] as Pt;
      if (Math.hypot(wx - b.x, wz - b.z) < 1.5) {
        b.waypoint = (b.waypoint + 1) % d.patrol.length;
        b.home = false;
      } else this.walkBoss(b, d, wx, wz, d.speed * (b.home ? 1.3 : 0.6) * dt);
      return;
    }

    const dist = Math.hypot(target.x - b.x, target.z - b.z);
    if (dist > d.radius + 1.2) this.walkBoss(b, d, target.x, target.z, d.speed * dt);
    else if (target.y < d.height && now - b.meleeAt >= R.BOSS_MELEE_EVERY_MS) {
      b.meleeAt = now;
      this.hurt(target, R.BOSS_MELEE_DAMAGE, d.name, now, `melee:${d.id}`);
    }
    if (dist < d.aggro * 1.3 && now - b.shotAt >= d.shotEvery) this.bossFire(b, d, target, now);
  }

  private bossFire(b: Boss, d: BossDef, target: Player, now: number): void {
    const oy = d.height * 0.6;
    const dx = target.x - b.x;
    const dy = target.y + 1 - oy;
    const dz = target.z - b.z;
    const len = Math.hypot(dx, dy, dz);
    if (rayHit(this.map, b.x, oy, b.z, dx / len, dy / len, dz / len, len) < len) return;
    b.shotAt = now;
    for (let i = 0; i < d.shotCount; i++) {
      const a = (i - (d.shotCount - 1) / 2) * 0.16;
      this.fire({
        id: `b${this.bossShotCount++}`, owner: d.id, boss: d, weapon: -1, x: b.x, y: oy, z: b.z,
        dx: (dx * Math.cos(a) - dz * Math.sin(a)) / len, dy: dy / len, dz: (dx * Math.sin(a) + dz * Math.cos(a)) / len,
        speed: R.BOSS_SHOT_SPEED, damage: d.shotDamage, diesAt: now + R.BOSS_SHOT_LIFE_MS,
      });
    }
  }

  /** Heads for a point, trying wider angles when a wall is in the way. */
  private walkBoss(b: Boss, d: BossDef, tx: number, tz: number, step: number): void {
    const dist = Math.hypot(tx - b.x, tz - b.z);
    const aim = Math.atan2(tz - b.z, tx - b.x);
    const look = Math.min(dist, 4);
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
      const dx = Math.cos(aim + turn);
      const dz = Math.sin(aim + turn);
      if (rayHit(this.map, b.x, 1, b.z, dx, 0, dz, look) < look) continue;
      [b.x, b.z] = pushOut(this.map, b.x + dx * Math.min(step, dist), b.z + dz * Math.min(step, dist), d.radius * 0.6);
      return;
    }
  }

  /** Advances one projectile. False means it is gone. */
  private stepShot(s: Shot, dt: number, now: number): boolean {
    if (s.stuck) return true;
    const w = R.WEAPONS[s.weapon];
    if (w?.returns) {
      const owner = this.players.get(s.owner);
      if (!s.home && now >= s.turnAt!) [s.home, s.struck] = [true, []];
      if (s.home) {
        if (!owner || owner.hp <= 0) return false;
        const [ex, ey, ez] = [owner.x - s.x, owner.y + 1.2 - s.y, owner.z - s.z];
        const far = Math.hypot(ex, ey, ez);
        if (far < 1.2 + s.speed * dt) { // caught: it can be thrown again at once
          if (owner.weapon === s.weapon) owner.readyAt = Math.min(owner.readyAt, now);
          this.events.push({ k: "hit", id: s.id, target: "caught", dmg: 0, at: [round(owner.x), round(owner.y + 1.2), round(owner.z)] });
          return false;
        }
        [s.dx, s.dy, s.dz] = [ex / far, ey / far, ez / far];
      }
    }
    if (w?.drop) {
      const [vx, vy, vz] = [s.dx * s.speed, s.dy * s.speed - w.drop * dt, s.dz * s.speed];
      s.speed = Math.hypot(vx, vy, vz);
      [s.dx, s.dy, s.dz] = [vx / s.speed, vy / s.speed, vz / s.speed];
    }
    const dist = s.speed * dt;
    let hitAt = s.home ? Infinity : rayHit(this.map, s.x, s.y, s.z, s.dx, s.dy, s.dz, dist); // on its way home it passes through walls
    let strike: (() => string) | null = null;
    let damage = 0;
    if (s.boss) {
      for (const p of this.players.values()) {
        if (p.hp <= 0 || now < p.safeUntil) continue;
        const t = rayCylinder(s.x, s.y, s.z, s.dx, s.dy, s.dz, dist, p.x, p.y, p.z, PLAYER_HIT_RADIUS, R.PLAYER_HEIGHT);
        if (t < hitAt) {
          hitAt = t;
          damage = 0; // hurt() reports its own hit
          strike = () => (this.hurt(p, s.damage, s.boss!.name, now, s.id), "");
        }
      }
    } else {
      for (const p of this.targets(s.owner, now)) {
        if (s.struck?.includes(p.id)) continue;
        const t = rayCylinder(s.x, s.y, s.z, s.dx, s.dy, s.dz, dist, p.x, p.y, p.z, PLAYER_HIT_RADIUS, R.PLAYER_HEIGHT);
        if (t >= hitAt) continue;
        hitAt = t;
        damage = 0;
        strike = () => {
          s.struck?.push(p.id);
          const owner = this.players.get(s.owner);
          if (!w?.splash) this.hurt(p, s.damage, owner?.name ?? "Someone", now, s.id, owner, s.weapon);
          return "";
        };
      }
      if (this.mode === "boss") this.bosses.forEach((b, i) => {
        const d = bossDefs[i]!;
        if (b.hp <= 0 || s.struck?.includes(d.id)) return;
        const t = rayCylinder(s.x, s.y, s.z, s.dx, s.dy, s.dz, dist, b.x, 0, b.z, d.radius, d.height);
        if (t < hitAt) {
          hitAt = t;
          damage = Math.min(s.damage, b.hp);
          strike = () => {
            s.struck?.push(d.id);
            if (w?.splash) return "";
            this.hurtBoss(b, d, s.owner, s.damage, now, s.weapon);
            return d.id;
          };
        }
      });
    }
    if (hitAt === Infinity) {
      s.x += s.dx * dist;
      s.y += s.dy * dist;
      s.z += s.dz * dist;
      return true;
    }
    const target = strike ? strike() : "wall";
    if (w?.splash) {
      const back = Math.max(0, hitAt - 0.15);
      s.x += s.dx * back;
      s.y += s.dy * back;
      s.z += s.dz * back;
      if (target === "wall" && w.name === "Rubber chicken") return (s.stuck = true); // lies there squeaking until it goes off
      this.explode(s, now);
      return false;
    }
    if (target) {
      this.events.push({
        k: "hit", id: s.id, target, dmg: damage,
        at: [round(s.x + s.dx * hitAt), round(s.y + s.dy * hitAt), round(s.z + s.dz * hitAt)],
      });
    }
    if (!w?.returns) return false;
    if (target === "wall") [s.home, s.struck] = [true, []];
    else {
      s.x += s.dx * dist;
      s.y += s.dy * dist;
      s.z += s.dz * dist;
    }
    return true;
  }

  private hurt(p: Player, dmg: number, by: string, now: number, shotId: string, killer?: Player, weapon = killer?.weapon ?? -1): void {
    if (p.hp <= 0 || now < p.safeUntil) return;
    p.hp = Math.max(0, p.hp - dmg);
    this.events.push({ k: "hit", id: shotId, at: [round(p.x), round(p.y + 1.2), round(p.z)], target: p.id, dmg });
    if (p.hp > 0) return;
    p.respawnAt = now + R.RESPAWN_MS;
    p.deaths++;
    p.gpa = Math.max(0, p.gpa - R.GPA_DEATH);
    if (killer) {
      killer.kills++;
      killer.gpa = Math.min(R.GPA_TOP, killer.gpa + R.GPA_KILL);
    }
    this.rosterChanged = true;
    this.events.push({ k: "kill", killer: by, victim: p.name, boss: false, w: weapon });
    if (killer && this.mode === "brawl" && killer.gpa >= R.GPA_TOP - 1e-6) { // graduated
      this.wonAt = now;
      this.shots = [];
    }
  }

  private hurtBoss(b: Boss, d: BossDef, ownerId: string, dmg: number, now: number, weapon: number): void {
    const owner = this.players.get(ownerId);
    const dealt = Math.min(dmg, b.hp);
    b.hp -= dealt;
    if (owner) {
      owner.damage += dealt;
      owner.gpa = Math.min(R.GPA_TOP, owner.gpa + dealt * R.GPA_DAMAGE);
      if (!b.target && !b.home && owner.hp > 0) b.target = owner.id;
    }
    if (b.hp > 0) return;
    if (owner) {
      owner.kills++;
      owner.gpa = Math.min(R.GPA_TOP, owner.gpa + R.GPA_BOSS);
    }
    this.rosterChanged = true;
    this.events.push({ k: "kill", killer: owner?.name ?? "Someone", victim: d.name, boss: true, w: weapon });
    if (this.bosses.some((x) => x.hp > 0)) return;
    const last = bossDefs.findIndex((x) => x.final);
    if (last >= 0 && !d.final) {
      this.bosses[last]!.hp = bossDefs[last]!.hp;
      this.events.push({ k: "final" });
    } else {
      this.wonAt = now;
      this.shots = [];
    }
  }

  takeEvents(): GameEvent[] {
    return this.events.splice(0);
  }

  /** Players whose browser must be told where they really are. */
  takeMoved(): Array<{ id: string; x: number; y: number; z: number }> {
    return this.moved.splice(0);
  }

  playerRows(now: number): PlayerRow[] {
    return [...this.players.values()].map((p) => [
      p.id, round(p.x), round(p.y), round(p.z), round(p.yaw), round(p.pitch), p.hp, p.hp > 0 ? 0 : Math.max(0, p.respawnAt - now),
      p.weapon, p.slide + p.torch * 2 + (p.seeker ? 4 : 0) + (now < p.fastUntil ? 8 : 0) + (now < p.rageUntil ? 16 : 0) + (now < p.safeUntil ? 32 : 0),
    ]);
  }

  bossRows(): BossRow[] {
    return this.bosses.map((b) => [round(b.x), round(b.z), b.hp]);
  }

  roster(): RosterEntry[] {
    return [...this.players.values()].map(({ id, name, look, gpa, damage, kills, deaths }) => ({ id, name, look, gpa: round(gpa), damage, kills, deaths }));
  }

  wonFor(now: number): number {
    return this.wonAt ? Math.max(1, this.wonAt + R.VICTORY_MS - now) : 0;
  }
}

const PLAYER_HIT_RADIUS = 0.6;
const FLUNG_SPEED = 26;

/** Places to appear in a brawl: the gate, the middle of the bigger rooms on the lower floors, and by the snacks. */
function arenaSpots(map: Layout): Array<[number, number, number]> {
  const spots = map.spawns.map(([x, z]): [number, number, number] => [x, 0, z]);
  for (const b of map.buildings) b.plans.slice(0, 3).forEach((plan, f) => {
    for (const { type, rect } of plan.rooms) if (type === "lobby" || type === "hall") spots.push([(rect[0] + rect[2]) / 2, f * b.storey, (rect[1] + rect[3]) / 2]);
  });
  for (const s of map.snacks) spots.push([s.x + 2, s.y, s.z]);
  return spots.filter(([x, y, z]) => {
    const [px, pz] = pushOut(map, x, z, R.PLAYER_RADIUS, y);
    return Math.hypot(px - x, pz - z) < 0.01 && Math.abs(floorAt(map, x, z, y) - y) < 0.05;
  });
}

/** Used by the tests to prove that nothing in the map files starts inside a wall. */
export function isOpen(map: Layout, x: number, z: number): boolean {
  return insidePoly(x, z, map.boundary) && !map.solids.some((s) => s.base === 0 && insidePoly(x, z, s.poly));
}
