import { DurableObject } from "cloudflare:workers";
import { buildLayout } from "../src/shared/layout.ts";
import type { Look } from "../src/shared/looks.ts";
import { parseClientMsg, type ServerMsg } from "../src/shared/protocol.ts";
import { IDLE_MS, KEEP_EMPTY_ROOM_MS, MAX_PLAYERS, TICK_MS } from "../src/shared/rules.ts";
import { GameSim, type Saved } from "../src/shared/sim.ts";

const layout = buildLayout();

/** Survives hibernation because Cloudflare keeps it attached to the socket. */
interface Seat { id: string; name: string; look: Look }

/** One match. Cloudflare runs exactly one of these per room code. */
export class GameRoom extends DurableObject<Env> {
  private sim: GameSim;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastInput = 0;
  private traffic = new WeakMap<WebSocket, { second: number; count: number }>();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    // Runs on first use and again after every hibernation, so rebuild from the save.
    this.sim = new GameSim(layout, ctx.storage.kv.get<Saved>("match"));
    const seats = new Map(this.sockets().map((ws) => [seatOf(ws)!.id, seatOf(ws)!]));
    for (const id of [...this.sim.players.keys()]) if (!seats.has(id)) this.sim.removePlayer(id);
    for (const s of seats.values()) if (!this.sim.players.has(s.id)) this.sim.addPlayer(s.id, s.name, Date.now(), this.sim.mode, s.look);
  }

  override async fetch(): Promise<Response> {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    if (this.flooding(ws)) {
      ws.close(1008, "Too many messages");
      this.leave(ws);
      return;
    }
    const msg = parseClientMsg(raw);
    if (!msg) return;
    const now = Date.now();
    const seat = seatOf(ws);

    if (msg.t === "join") {
      if (seat) return;
      if (this.sim.players.size >= MAX_PLAYERS) {
        this.send(ws, { t: "full" });
        ws.close(4001, "Room is full");
        return;
      }
      const id = crypto.randomUUID().slice(0, 8);
      ws.serializeAttachment({ id, name: msg.name, look: msg.look } satisfies Seat);
      const p = this.sim.addPlayer(id, msg.name, now, msg.mode, msg.look);
      this.send(ws, { t: "welcome", id, x: p.x, y: p.y, z: p.z, mode: this.sim.mode });
      await this.ctx.storage.deleteAlarm();
    } else if (!seat) return;
    else if (msg.t === "move") this.sim.move(seat.id, msg, now);
    else if (msg.t === "weapon") this.sim.setWeapon(seat.id, msg.w, now);
    else if (msg.t === "emote") this.sim.emote(seat.id, msg.e, now);
    else if (msg.t === "answer") this.sim.answer(seat.id, msg.a, now);
    else if (msg.t === "reload") this.sim.reload(seat.id, now);
    else this.sim.shoot(seat.id, msg.n, msg.at, now);

    this.lastInput = now;
    this.timer ??= setInterval(() => this.tick(), TICK_MS);
  }

  override async webSocketClose(ws: WebSocket): Promise<void> {
    ws.close();
    this.leave(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.leave(ws);
  }

  /** The room stayed empty: forget the match. */
  override async alarm(): Promise<void> {
    if (this.sockets().length > 0) return;
    await this.ctx.storage.deleteAll();
    this.sim = new GameSim(layout);
  }

  private tick(): void {
    const now = Date.now();
    this.sim.tick(now);

    const events = this.sim.takeEvents();
    if (events.some((e) => e.k === "kill" || e.k === "reset" || e.k === "found" || e.k === "round")) this.save();
    if (this.sim.rosterChanged) {
      this.sim.rosterChanged = false;
      this.broadcast({ t: "roster", players: this.sim.roster() });
    }
    const moved = this.sim.takeMoved();
    if (moved.length) {
      for (const ws of this.sockets()) {
        const m = moved.findLast((x) => x.id === seatOf(ws)!.id);
        if (m) this.send(ws, { t: "place", x: m.x, y: m.y, z: m.z });
      }
    }
    this.broadcast({
      t: "state", time: now, p: this.sim.playerRows(now), b: this.sim.bossRows(), e: events, won: this.sim.wonFor(now), round: this.sim.round(now),
      dark: this.sim.dark(now), snacks: this.sim.snacks(now),
    });

    if (now - this.lastInput > IDLE_MS) this.sleep();
  }

  /** With the timer stopped, Cloudflare can hibernate the room and stop charging for it. */
  private sleep(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.save();
  }

  private leave(ws: WebSocket): void {
    const seat = seatOf(ws);
    if (!seat) return;
    ws.serializeAttachment(null);
    this.sim.removePlayer(seat.id);
    if (this.sim.players.size > 0) return;
    this.sleep();
    this.ctx.waitUntil(this.ctx.storage.setAlarm(Date.now() + KEEP_EMPTY_ROOM_MS));
  }

  private save(): void {
    this.ctx.storage.kv.put("match", this.sim.save());
  }

  private sockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter((ws) => seatOf(ws) !== null);
  }

  private broadcast(msg: ServerMsg): void {
    const text = JSON.stringify(msg);
    for (const ws of this.sockets()) this.sendText(ws, text);
  }

  private send(ws: WebSocket, msg: ServerMsg): void {
    this.sendText(ws, JSON.stringify(msg));
  }

  private sendText(ws: WebSocket, text: string): void {
    try {
      ws.send(text);
    } catch {
      // Already closing: webSocketClose will remove the player.
    }
  }

  /** A real browser sends about 25 messages a second. */
  private flooding(ws: WebSocket): boolean {
    const second = Math.floor(Date.now() / 1000);
    const t = this.traffic.get(ws);
    if (!t || t.second !== second) {
      this.traffic.set(ws, { second, count: 1 });
      return false;
    }
    return ++t.count > 100;
  }
}

function seatOf(ws: WebSocket): Seat | null {
  return ws.deserializeAttachment() as Seat | null;
}
