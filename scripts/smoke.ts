// Plays a real room over the network. Start the game first (npm run dev), then: npm run smoke
// Against the live site: npm run smoke -- wss://fast-campus-game.<you>.workers.dev
import assert from "node:assert/strict";
import { floorAt, pushOut } from "../src/shared/collision.ts";
import { buildLayout } from "../src/shared/layout.ts";
import type { ClientMsg, GameEvent, Mode, ServerMsg } from "../src/shared/protocol.ts";
import { MAX_PLAYERS, PLAYER_RADIUS, SEND_MS, SPRINT_SPEED } from "../src/shared/rules.ts";
import { bossDefs } from "../src/shared/sim.ts";

const base = process.argv[2] ?? "ws://localhost:8787";
const room = "T" + Math.random().toString(36).slice(2, 8).toUpperCase();
const map = buildLayout();
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class Bot {
  id = ""; x = 0; y = 0; z = 0; places = 0; ticks = 0; closed = 0; full = false;
  state: Extract<ServerMsg, { t: "state" }> | null = null;
  names: string[] = [];
  events: GameEvent[] = [];
  ws: WebSocket;
  constructor(name: string, mode: Mode = "boss", code = room) {
    this.ws = new WebSocket(`${base}/ws/${code}`);
    this.ws.onopen = () => this.send({ t: "join", name, mode, look: [0, 0, 0, 0, 0] });
    this.ws.onclose = (e) => { this.closed = e.code; };
    this.ws.onmessage = (e) => {
      const m = JSON.parse(e.data as string) as ServerMsg;
      if (m.t === "welcome") { this.id = m.id; this.x = m.x; this.y = m.y; this.z = m.z; }
      if (m.t === "place") { this.places++; this.x = m.x; this.y = m.y; this.z = m.z; }
      if (m.t === "roster") this.names = m.players.map((p) => p.name);
      if (m.t === "full") this.full = true;
      if (m.t === "state") { this.state = m; this.ticks++; this.events.push(...m.e); }
    };
  }
  send(m: ClientMsg): void { this.ws.send(JSON.stringify(m)); }
  at(more = {}): ClientMsg { return { t: "move", x: this.x, y: this.y, z: this.z, yaw: 0, pitch: 0, slide: 0, torch: 0, ...more } as ClientMsg; }
  async ready(): Promise<this> { await until(() => this.id && this.state, "join"); return this; }
  async walk(tx: number, tz: number): Promise<void> {
    const step = (SPRINT_SPEED * SEND_MS) / 1000;
    for (let i = 0; i < 200 && Math.hypot(tx - this.x, tz - this.z) > 1; i++) {
      const d = Math.hypot(tx - this.x, tz - this.z);
      // Small steps, like the game itself, or it would jump through thin walls.
      for (let k = 0; k < 5; k++) [this.x, this.z] = pushOut(map, this.x + ((tx - this.x) / d) * step * 0.2, this.z + ((tz - this.z) / d) * step * 0.2, PLAYER_RADIUS, this.y);
      this.y = floorAt(map, this.x, this.z, this.y);
      this.send(this.at());
      await sleep(SEND_MS);
    }
  }
}
async function until(check: () => unknown, what: string): Promise<void> {
  for (let i = 0; i < 100; i++) { if (check()) return; await sleep(100); }
  throw new Error(`Timed out: ${what}`);
}

const a = await new Bot("Ayesha").ready();
const b = await new Bot("Bilal").ready();
await until(() => a.names.length === 2 && b.names.length === 2, "both on the scoreboard");
console.log("ok  two players share a room");

await a.walk(-40, -95); // in front of the gap in the wall
await a.walk(-40, -72);
await until(() => { const p = b.state!.p.find((r) => r[0] === a.id)!; return Math.hypot(p[1] - a.x, p[3] - a.z) < 1; }, "B sees A move");
assert.equal(a.places, 0, "honest running was corrected");
console.log("ok  movement is shared");

const t0 = b.ticks;
await sleep(2000);
const rate = (b.ticks - t0) / 2;
assert.ok(rate > 16 && rate < 23, `tick rate ${rate}`);
console.log(`ok  ${rate} updates a second`);

a.send(a.at({ x: 150, z: 60 }));
await until(() => a.places === 1, "teleport refused");
a.ws.send("not json");
console.log("ok  teleporting is refused");

for (let n = 1; n <= 12; n++) {
  const [x, z] = a.state!.b[0]!;
  a.send({ t: "shoot", n, at: [x, 2, z] });
  await sleep(220);
}
const full = bossDefs[0]!.hp;
await until(() => b.state!.b[0]![2] < full, "boss loses HP for everyone");
assert.ok(b.events.some((e) => e.k === "hit" && e.target === bossDefs[0]!.id));
const hp = b.state!.b[0]![2];
console.log(`ok  boss hit, HP ${hp}/${full} seen by the other player`);

const crowd = await Promise.all(Array.from({ length: MAX_PLAYERS - 2 }, (_, i) => new Bot(`P${i}`).ready()));
const extra = new Bot("Late");
await until(() => extra.full && extra.closed === 4001, "full room turns people away");
console.log(`ok  room is full at ${MAX_PLAYERS}`);

const damaged = Math.min(hp, a.state!.b[0]![2]);
for (const p of [a, b, ...crowd]) p.ws.close();
await sleep(1000);
const back = await new Bot("Ayesha").ready();
assert.ok(back.state!.b[0]![2] <= damaged && back.names.length <= 1, "progress lost after a refresh");
console.log("ok  progress survives everyone refreshing");
back.ws.close();

const night = `N${room.slice(1)}`;
const [s1, s2] = [await new Bot("Sana", "hide", night).ready(), await new Bot("Hamza", "boss", night).ready()];
await until(() => s1.state!.round?.phase === "hide" && s2.state!.round?.phase === "hide", "the round starts");
assert.equal(s1.state!.p.filter((p) => p[9] & 4).length, 1);
console.log("ok  night hide and seek starts with one seeker");
s1.ws.close();
s2.ws.close();

const brawl = `B${room.slice(1)}`;
const [f1, f2] = [await new Bot("Usman", "brawl", brawl).ready(), await new Bot("Zara", "boss", brawl).ready()];
f1.send({ t: "weapon", w: 5 });
await sleep(400);
f1.send({ t: "shoot", n: 1, at: [f1.x + 2, f1.y, f1.z] });
await until(() => f2.events.some((e) => e.k === "boom" && e.w === 5), "everyone sees the chicken go off");
assert.ok(f2.state!.snacks > 0 && f2.state!.dark === 0);
console.log("ok  relative grading runs, and the rubber chicken goes off for everyone");
f1.ws.close();
f2.ws.close();
process.exit(0);
