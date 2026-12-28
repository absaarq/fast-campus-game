import assert from "node:assert/strict";
import { test } from "node:test";
import { floorAt, insidePoly, pushOut, rayHit } from "../src/shared/collision.ts";
import { buildLayout, campus, seededRandom, type Pt } from "../src/shared/layout.ts";
import { parseClientMsg, type ClientMsg } from "../src/shared/protocol.ts";
import { mover, stepMover } from "../src/shared/movement.ts";
import { QUIZ_EVERY_MS, QUIZ_GPA } from "../src/shared/quiz.ts";
import * as R from "../src/shared/rules.ts";
import { bossDefs, GameSim, isOpen } from "../src/shared/sim.ts";

const map = buildLayout();
const fresh = () => new GameSim(map);
const at = (x: number, z: number, y = 0, more = {}): Extract<ClientMsg, { t: "move" }> => ({ t: "move", x, y, z, yaw: 0, pitch: 0, slide: 0, torch: 0, ...more });

test("spawns and boss patrol points are not inside anything solid", () => {
  for (const [x, z] of map.spawns) assert.ok(isOpen(map, x, z), `spawn ${x},${z}`);
  for (const b of bossDefs) for (const p of b.patrol) assert.ok(isOpen(map, p[0]!, p[1]!), `${b.id} ${p}`);
});

test("walls push players out, the boundary keeps them in", () => {
  const [, z] = pushOut(map, -40, 43.9, R.PLAYER_RADIUS); // brushing the School of Computing from outside
  assert.ok(z < 43.6);
  const [bx] = pushOut(map, 500, 0, R.PLAYER_RADIUS);
  assert.ok(bx < 171);
});

test("a ray stops at a wall and passes over a low one", () => {
  // From the CS lawn towards the School of Computing, whose near wall is at z = 44.
  assert.ok(Math.abs(rayHit(map, -39, 1, 36, 0, 0, 1, 50) - 8) < 0.01);
  assert.equal(rayHit(map, -39, 40, 36, 0, 0, 1, 50), Infinity);
});

test("normal running is accepted, teleporting and wall-walking are sent back", () => {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  p.x = -40; p.z = 26;
  let now = 0;
  for (let i = 0; i < 20; i++) sim.move("a", at(p.x + R.SPRINT_SPEED * 0.05, 26), (now += 50));
  assert.ok(Math.abs(p.x - -30.5) < 0.01);
  assert.equal(sim.takeMoved().length, 0);
  sim.move("a", at(100, 26), (now += 50));
  assert.equal(sim.takeMoved().length, 1);
  p.reach = 10; p.x = -40; p.z = 43;
  sim.move("a", at(p.x, 48), (now += 50));
  assert.equal(sim.takeMoved().length, 1);
  assert.equal(p.z, 43);
});

test("only shots that really reach a boss hurt it, and fire rate is limited", () => {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  const b = sim.bosses[0]!;
  p.x = b.x; p.z = b.z - 15; p.hp = 1e6;
  sim.shoot("a", 1, [b.x, 2, b.z], 1000);
  sim.shoot("a", 2, [b.x, 2, b.z], 1010); // too soon, ignored
  for (let t = 1000; t <= 1500; t += 50) sim.tick(t);
  assert.equal(b.hp, bossDefs[0]!.hp - R.WEAPONS[0]!.damage);
  sim.shoot("a", 3, [p.x, 2, p.z - 50], 2000); // aimed away
  for (let t = 2000; t <= 2500; t += 50) sim.tick(t);
  assert.equal(b.hp, bossDefs[0]!.hp - R.WEAPONS[0]!.damage);
});

test("a boss kills a player who stands still, who then respawns", () => {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  p.x = sim.bosses[0]!.x + 8; p.z = sim.bosses[0]!.z;
  let now = 1000;
  while (p.hp > 0 && now < 60000) sim.tick((now += 50));
  assert.equal(p.hp, 0);
  assert.ok(sim.takeEvents().some((e) => e.k === "kill" && e.victim === "A"));
  const diedAt = now;
  while (p.hp === 0) sim.tick((now += 50));
  assert.equal(now - diedAt, R.RESPAWN_MS);
  assert.equal(p.hp, R.PLAYER_HP);
});

test("every boss can walk its whole patrol", () => {
  const sim = fresh();
  sim.bosses.forEach((b) => { b.hp = 5; });
  const seen = bossDefs.map(() => new Set<number>());
  for (let now = 50; now < 200000; now += 50) {
    sim.tick(now);
    sim.bosses.forEach((b, i) => seen[i]!.add(b.waypoint));
  }
  bossDefs.forEach((d, i) => assert.equal(seen[i]!.size, d.patrol.length, d.id));
});

test("killing every boss wins, then a new match starts", () => {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  p.hp = 1e6;
  let now = 1000;
  assert.equal(sim.bosses.at(-1)!.hp, 0, "the final exam starts asleep");
  sim.bosses.forEach((b) => { if (b.hp) b.hp = 5; });
  for (let i = 0; i < bossDefs.length; i++) {
    const b = sim.bosses[i]!;
    if (bossDefs[i]!.final) {
      assert.equal(sim.wonFor(now), 0);
      assert.equal(b.hp, bossDefs[i]!.hp, "the final exam wakes up last");
      b.hp = 5;
    }
    p.x = b.x + 3; p.z = b.z;
    sim.shoot("a", i, [b.x, 2, b.z], (now += 1000));
    sim.tick(now + 50);
  }
  assert.ok(sim.wonFor(now) > 0);
  assert.equal(p.kills, bossDefs.length);
  sim.tick(now + R.VICTORY_MS + 100);
  assert.equal(sim.wonAt, 0);
  assert.equal(sim.bosses[0]!.hp, bossDefs[0]!.hp);
});

test("a saved match loads back the same", () => {
  const sim = fresh();
  sim.addPlayer("a", "A", 0);
  sim.bosses[1]!.hp = 5;
  const copy = new GameSim(map, structuredClone(sim.save()));
  assert.equal(copy.bosses[1]!.hp, 5);
  assert.equal(copy.players.get("a")!.name, "A");
});

test("malformed messages are dropped", () => {
  for (const bad of ["", "{", "null", '{"t":"move","x":"1","y":0,"z":0,"yaw":0,"pitch":0}', '{"t":"move","x":1e999,"y":0,"z":0,"yaw":0,"pitch":0}', '{"t":"weapon","w":9}',
    '{"t":"shoot","n":1,"at":[1,2]}', '{"t":"join","name":"   "}', "x".repeat(600)]) {
    assert.equal(parseClientMsg(bad), null, bad);
  }
  assert.deepEqual(parseClientMsg('{"t":"join","name":" Ali\\u0000  Khan "}'), { t: "join", name: "Ali Khan", mode: "boss", look: [0, 0, 0, 0, 0] });
});

test("players do not spawn on top of each other", () => {
  const sim = fresh();
  const spots = new Set(map.spawns.map((_, i) => sim.addPlayer(`p${i}`, "P", 0)).map((p) => `${p.x},${p.z}`));
  assert.equal(spots.size, map.spawns.length);
});

test("a door lets shots and people through, its top does not, and there is a ceiling", () => {
  assert.ok(rayHit(map, -35, 1, 36, 0, 0, 1, 15) === Infinity);
  assert.ok(Math.abs(rayHit(map, -35, 3, 36, 0, 0, 1, 15) - 8) < 0.01);
  const computing = map.buildings[0]!;
  assert.ok(Math.abs(rayHit(map, -35, 1, 52, 0, 1, 0, 50) - (computing.storey - 1.3)) < 0.01);
});

test("you can walk from the gate to every room on every floor, every balcony and every roof", () => {
  const step = 0.5;
  const key = (i: number, j: number, y: number) => ((i + 400) * 1000 + j + 400) * 200 + Math.round(y * 4);
  const [sx, sz] = map.spawns[0]!;
  const queue: Array<[number, number, number]> = [[Math.round(sx / step), Math.round(sz / step), 0]];
  const seen = new Set([key(...queue[0]!)]);
  for (let n = 0; n < queue.length; n++) {
    const [i, j, y] = queue[n]!;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const [x, z] = [(i + di) * step, (j + dj) * step];
      const [px, pz] = pushOut(map, x, z, R.PLAYER_RADIUS, y);
      if (Math.hypot(px - x, pz - z) > 0.01) continue;
      const floor = floorAt(map, x, z, y);
      const k = key(i + di, j + dj, floor);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push([i + di, j + dj, floor]);
    }
  }
  const spots = ([x0, z0, x1, z1]: number[], y: number) => {
    let open = 0;
    for (let i = Math.ceil(x0! / step); i <= x1! / step; i++) for (let j = Math.ceil(z0! / step); j <= z1! / step; j++) if (seen.has(key(i, j, y))) open++;
    return open;
  };
  const missing: string[] = [];
  let rooms = 0;
  for (const b of map.buildings) {
    b.plans.forEach((p, f) => p.rooms.forEach((r) => {
      rooms++;
      if (spots(r.rect, f * b.storey) <= 20) missing.push(`${b.id} floor ${f} ${r.type} ${r.rect}`);
    }));
    if (b.open && spots([b.poly[0]![0], b.poly[0]![1], b.poly[0]![0] + 28, b.poly[0]![1] + 24], b.height) < 100) missing.push(`${b.id} roof`);
  }
  for (const d of map.blocks) if (d.kind === "deck" && spots([d.x - d.w / 2, d.z - d.d / 2, d.x + d.w / 2, d.z + d.d / 2], d.y1) < 3) missing.push(`deck ${d.x},${d.z} at ${d.y1}`);
  assert.deepEqual(missing, []);
  assert.ok(rooms > 150);
});

test("jumping is accepted, flying and climbing walls are not", () => {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  p.x = -40; p.z = 26;
  let now = 0;
  for (let t = 0.05, y = 0; y >= 0; t += 0.05) {
    y = R.JUMP_SPEED * t - (R.GRAVITY * t * t) / 2;
    sim.move("a", at(-40 + t, 26, Math.max(0, y)), (now += 50));
  }
  assert.equal(sim.takeMoved().length, 0);
  assert.equal(p.y, 0);
  sim.move("a", at(p.x, 26, 3), (now += 50));
  assert.equal(sim.takeMoved().length, 1);
  sim.move("a", at(p.x, 26, 1), (now += 50));
  for (let i = 0; i < 20; i++) sim.move("a", at(p.x + 0.1, 26, 1), (now += 50)); // floating along
  assert.ok(sim.takeMoved().length > 0);
});

test("weapons run dry, reload, and the scattergun fires its pellets", () => {
  const sim = fresh();
  sim.addPlayer("a", "A", 0);
  let now = 1000;
  const fire = (n: number) => { sim.shoot("a", n, [0, 20, 0], now); return sim.takeEvents().filter((e) => e.k === "shot").length; };
  let shots = 0;
  for (let i = 0; i < 40; i++) { shots += fire(i); now += R.WEAPONS[0]!.every; }
  assert.ok(shots >= 30 && shots < 40);
  now += 3000;
  sim.setWeapon("a", 1, now);
  assert.equal(fire(100), 0); // still raising it
  now += 300;
  assert.equal(fire(101), R.WEAPONS[1]!.pellets);
});

test("night hide and seek: the torch finds people, and they join the search", () => {
  const sim = fresh();
  sim.addPlayer("a", "A", 0, "hide");
  sim.addPlayer("b", "B", 0, "boss"); // the room already has a mode
  assert.equal(sim.mode, "hide");
  let now = 1000;
  sim.tick(now);
  const [s, h] = [...sim.players.values()].sort((x, y) => Number(y.seeker) - Number(x.seeker)) as [ReturnType<GameSim["addPlayer"]>, ReturnType<GameSim["addPlayer"]>];
  assert.ok(s.seeker && !h.seeker);
  sim.takeMoved();
  sim.move(s.id, at(s.x + 0.2, s.z), (now += 50));
  assert.equal(sim.takeMoved().length, 1, "the seeker waits");
  const until = (t: number) => { while (now < t) sim.tick((now += 50)); };
  until(now + R.HIDE_MS);
  assert.equal(sim.round(now)!.phase, "seek");
  s.x = -40; s.z = 10; h.x = -40; h.z = 0; s.y = h.y = 0;
  s.torch = 1; s.yaw = Math.PI; // looking the other way
  until(now + 2000);
  assert.ok(!h.seeker);
  s.yaw = 0; s.torch = 0;
  until(now + 2000);
  assert.ok(!h.seeker);
  s.torch = 1;
  until(now + R.FIND_MS + 200);
  assert.ok(h.seeker);
  assert.equal(sim.round(now)!.phase, "over");
  assert.ok(sim.round(now)!.seekersWon);
  until(now + R.RESULT_MS + 200);
  assert.equal(sim.round(now)!.phase, "hide");
  assert.equal([...sim.players.values()].find((p) => p.seeker)!.id, h.id, "turns are shared");
});

test("everything a browser can do while running, jumping and sliding is accepted by the server", () => {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  const m = { ...mover(), x: p.x, z: p.z };
  const rnd = seededRandom(5);
  let now = 0;
  let heading = 0;
  let climbed = 0;
  for (let i = 0; i < 60 * 60 * 6; i++) {
    if (i % 1200 === 0) { // a fresh place every 20 seconds: the foot of a spiral, a roof, or the open
      const spot = [[-35, 0, 48], [-110, 12, -20], [-40, 0, 26], [-112.5, 4, 25], [48, 32, 60], [-9, 4, 57.5], [-125, 12, 50]][(i / 1200) % 7]!;
      [m.x, m.y, m.z] = spot as [number, number, number];
      [m.x, m.z] = pushOut(map, m.x, m.z, R.PLAYER_RADIUS, m.y);
      m.y = floorAt(map, m.x, m.z, m.y);
      m.vx = m.vy = m.vz = 0;
      m.grounded = true;
      Object.assign(p, { x: m.x, y: m.y, z: m.z, groundY: m.y, groundAt: now, reach: R.SLIDE_SPEED });
    }
    if (rnd() < 0.02) heading = rnd() * Math.PI * 2;
    const go = { x: Math.sin(heading), z: Math.cos(heading), sprint: rnd() < 0.9, jump: rnd() < 0.05, slide: rnd() < 0.05, boost: 1 };
    stepMover(map, m, go, 1 / 60);
    climbed = Math.max(climbed, m.y);
    now += 1000 / 60;
    if (i % 4 === 3) sim.move("a", at(+m.x.toFixed(2), +m.z.toFixed(2), +m.y.toFixed(2)), now);
    const [back] = sim.takeMoved();
    assert.ok(!back, `sent back at step ${i}: ${JSON.stringify(m)} to ${JSON.stringify(back)}`);
  }
  assert.ok(climbed >= 32);
});

/** Runs the browser's movement through some points while the server checks every third of a tenth of a second. */
function walk(from: [number, number, number], points: Pt[], jump = false) {
  const sim = fresh();
  const p = sim.addPlayer("a", "A", 0);
  const m = { ...mover(), x: from[0], y: from[1], z: from[2] };
  Object.assign(p, { x: m.x, y: m.y, z: m.z, groundY: m.y });
  let jumped = !jump;
  let now = 0;
  for (const [x, z] of points) {
    for (let i = 0; i < 240; i++) {
      const d = Math.hypot(x - m.x, z - m.z);
      if (d < 0.25 && m.grounded) break;
      const away = Math.hypot(m.x - from[0], m.z - from[2]);
      const go = d < 0.25 ? 0 : 1 / Math.max(d, 1);
      const leap = !jumped && away > 0.7;
      stepMover(map, m, { x: (x - m.x) * go, z: (z - m.z) * go, sprint: false, jump: leap, slide: false, boost: 1 }, 1 / 60);
      jumped ||= leap;
      now += 1000 / 60;
      if (i % 2 === 0) {
        sim.move("a", at(+m.x.toFixed(2), +m.z.toFixed(2), +m.y.toFixed(2)), now);
        assert.equal(sim.takeMoved().length, 0, `sent back at ${m.x.toFixed(2)} ${m.y.toFixed(2)} ${m.z.toFixed(2)}`);
      }
    }
  }
  return m;
}

test("you can jump out of every open window and land outside, but not walk out", () => {
  let tried = 0;
  for (const b of map.buildings) for (const w of b.windows) for (const f of w.floors) {
    const [a, c] = [b.poly[w.edge]!, b.poly[(w.edge + 1) % b.poly.length]!];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const [ux, uz] = [(c[0] - a[0]) / len, (c[1] - a[1]) / len];
    const spot = (out: number): Pt => [a[0] + ux * w.at + uz * out, a[1] + uz * w.at - ux * out];
    const [x, z] = spot(-2.4);
    const name = `${b.id} edge ${w.edge} at ${w.at} floor ${f}`;
    const out = walk([x, f * b.storey, z], [spot(3)], true);
    assert.ok(out.y < 0.3 && !insidePoly(out.x, out.z, b.poly), `${name}: ended at ${out.x} ${out.y} ${out.z}`);
    assert.equal(walk([x, f * b.storey, z], [spot(3)]).y, f * b.storey, `${name}: walked out`);
    tried++;
  }
  assert.ok(tried >= 30);
});

test("the spiral stairs can be entered from every balcony, going up and going down", () => {
  for (const s of campus.spirals) {
    const spot = (a: number, r: number): Pt => [s.at[0]! + Math.cos(a) * r, s.at[1]! + Math.sin(a) * r];
    const balcony = spot(s.exit, s.radius + 1);
    const round = Array.from({ length: 17 }, (_, i) => spot(s.exit + (i * Math.PI) / 8, 1.5));
    for (let f = 1; f <= s.floors; f++) for (const side of [-0.75, 0, 0.75]) for (const out of [-0.6, 0, 0.6]) {
      const [x, z] = spot(s.exit, s.radius + out);
      const p: Pt = [x - Math.sin(s.exit) * side, z + Math.cos(s.exit) * side];
      const [cx, cz] = pushOut(map, ...p, R.PLAYER_RADIUS, f * s.storey);
      assert.ok(Math.hypot(cx - p[0], cz - p[1]) < 0.01 && Math.abs(floorAt(map, ...p, f * s.storey) - f * s.storey) < 0.01, `entrance blocked at ${p} floor ${f}`);
    }
    for (let f = 0; f < s.floors; f++) {
      const y = f * s.storey;
      const up = walk([balcony[0], y, balcony[1]], [...round, balcony]);
      assert.ok(Math.abs(up.y - y - s.storey) < 0.01, `up from ${f}: ${up.y}`);
      const down = walk([balcony[0], y + s.storey, balcony[1]], [...round.toReversed(), balcony]);
      assert.ok(Math.abs(down.y - y) < 0.01, `down to ${f}: ${down.y}`);
    }
  }
});

/** Two players 3 m apart on the lawn, A looking at B. */
function duel() {
  const sim = fresh();
  const a = sim.addPlayer("a", "A", 0, "brawl");
  const b = sim.addPlayer("b", "B", 0, "brawl");
  Object.assign(a, { x: -40, y: 0, z: 26 });
  Object.assign(b, { x: -37, y: 0, z: 26 });
  sim.tick(5000);
  const run = (from: number, to: number) => {
    const all = [];
    for (let t = from; t <= to; t += 50) { sim.tick(t); all.push(...sim.takeEvents()); }
    return all;
  };
  return { sim, a, b, run };
}

test("in a brawl players hurt each other, but not right after appearing", () => {
  const { sim, a, b, run } = duel();
  sim.shoot("a", 1, [b.x, 1.2, b.z], 6000);
  run(6000, 6300);
  assert.equal(b.hp, R.PLAYER_HP - R.WEAPONS[0]!.damage);
  b.safeUntil = 9000;
  sim.shoot("a", 2, [b.x, 1.2, b.z], 6400);
  run(6400, 6700);
  assert.equal(b.hp, R.PLAYER_HP - R.WEAPONS[0]!.damage);
  assert.equal(a.hp, R.PLAYER_HP);
});

test("friends cannot hurt each other in Boss Week", () => {
  const { sim, b, run } = duel();
  sim.mode = "boss";
  for (const w of [0, 3, 5]) {
    sim.setWeapon("a", w, 6000 + w * 3000);
    sim.shoot("a", w, [b.x, 1.2, b.z], 6500 + w * 3000);
    run(6500 + w * 3000, 8900 + w * 3000);
  }
  assert.equal(b.hp, R.PLAYER_HP);
});

test("the baguette slaps people across the courtyard and the server lets them fly", () => {
  const { sim, b, run } = duel();
  sim.setWeapon("a", 3, 5500);
  sim.shoot("a", 1, [b.x, 1.2, b.z], 6000);
  const fling = run(6000, 6000).find((e) => e.k === "fling");
  assert.ok(fling?.k === "fling" && fling.id === "b" && fling.v[0] > 10);
  const m = { ...mover(), x: b.x, z: b.z, vx: fling.v[0], vy: fling.v[1], vz: fling.v[2], grounded: false };
  for (let i = 1; i <= 90; i++) {
    stepMover(map, m, { x: 0, z: 0, sprint: false, jump: false, slide: false, boost: 1 }, 1 / 60);
    if (i % 4 === 0) sim.move("b", at(m.x, m.z, m.y), 6000 + (i * 1000) / 60);
  }
  assert.deepEqual(sim.takeMoved(), []);
  assert.ok(b.x > -37 + 7, `only flew to ${b.x}`);
});

test("the chappal comes back, and hits on the way", () => {
  const { sim, a, b, run } = duel();
  sim.setWeapon("a", 4, 5500);
  sim.shoot("a", 1, [b.x + 20, 1.35, b.z], 6000);
  const seen = run(6000, 8200);
  assert.equal(b.hp, R.PLAYER_HP - 2 * R.WEAPONS[4]!.damage, "once going, once coming back");
  assert.ok(seen.some((e) => e.k === "hit" && e.target === "caught"));
  assert.ok(a.readyAt <= 8200);
});

test("the chicken waits, then bursts, and throws its owner without hurting them", () => {
  const { sim, a, b, run } = duel();
  sim.setWeapon("a", 5, 5500);
  sim.shoot("a", 1, [a.x + 1, 0, b.z], 6000);
  const seen = run(6000, 6000 + R.WEAPONS[5]!.fuse! + 100);
  assert.equal(seen.filter((e) => e.k === "boom").length, 1);
  assert.ok(b.hp < R.PLAYER_HP);
  assert.equal(a.hp, R.PLAYER_HP);
  assert.ok(seen.some((e) => e.k === "fling" && e.id === "a"));
});

test("kills raise the GPA, deaths lower it, and 4.0 graduates", () => {
  const { sim, a, b, run } = duel();
  b.hp = 1;
  a.gpa = R.GPA_TOP - R.GPA_KILL;
  sim.shoot("a", 1, [b.x, 1.2, b.z], 6000);
  const seen = run(6000, 6200);
  assert.ok(seen.some((e) => e.k === "kill" && e.w === 0));
  assert.equal(b.gpa, R.GPA_START - R.GPA_DEATH);
  assert.ok(sim.wonFor(6200) > 0);
  sim.tick(6200 + R.VICTORY_MS);
  assert.equal(a.gpa, R.GPA_START);
});

test("snacks work once and come back, and the power goes out and returns", () => {
  const { sim, a, run } = duel();
  const i = map.snacks.findIndex((s) => s.kind === "samosa");
  const s = map.snacks[i]!;
  Object.assign(a, { x: s.x, y: s.y, z: s.z, hp: 20 });
  run(6000, 6100);
  assert.equal(a.hp, 20 + R.SAMOSA_HP);
  assert.equal(sim.snacks(6100) & (1 << i), 0);
  assert.ok(sim.snacks(6100 + R.SNACK_BACK_MS) & (1 << i));
  assert.equal(sim.dark(6100), 0);
  run(6150, 5000 + R.POWER_ON_MS + 100);
  assert.ok(sim.dark(5000 + R.POWER_ON_MS + 100) > 0);
  run(5000 + R.POWER_ON_MS + 150, 5000 + R.POWER_ON_MS + R.POWER_CUT_MS + 100);
  assert.equal(sim.dark(5000 + R.POWER_ON_MS + R.POWER_CUT_MS + 100), 0);
});

test("everything you can appear next to or pick up is somewhere you can stand", () => {
  for (const s of map.snacks) {
    const [x, z] = pushOut(map, s.x, s.z, R.PLAYER_RADIUS, s.y);
    assert.ok(Math.hypot(x - s.x, z - s.z) < 1, `${s.kind} at ${s.x},${s.z} is inside something`);
    assert.ok(Math.abs(floorAt(map, x, z, s.y) - s.y) < 0.1, `${s.kind} at ${s.x},${s.z} floats`);
  }
  const sim = fresh();
  for (let i = 0; i < 60; i++) {
    const p = sim.addPlayer(`p${i}`, "P", 0, "brawl");
    assert.ok(Math.abs(floorAt(map, p.x, p.z, p.y) - p.y) < 0.1);
  }
});

test("a surprise quiz counts one answer from each player", () => {
  const { sim, a, b, run } = duel();
  const quiz = run(5050, 5100 + QUIZ_EVERY_MS).find((e) => e.k === "quiz");
  assert.ok(quiz?.k === "quiz");
  const now = 5100 + QUIZ_EVERY_MS;
  const right = (3 - quiz.turn) % 3;
  sim.answer("a", right, now);
  sim.answer("a", right, now);
  sim.answer("b", (right + 1) % 3, now);
  assert.ok(Math.abs(a.gpa - R.GPA_START - QUIZ_GPA) < 1e-9);
  assert.ok(Math.abs(b.gpa - R.GPA_START + QUIZ_GPA) < 1e-9);
  run(now, now + 11000);
  sim.answer("b", right, now + 11000);
  assert.ok(Math.abs(b.gpa - R.GPA_START + QUIZ_GPA) < 1e-9, "too late");
});
