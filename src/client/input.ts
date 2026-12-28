// Keyboard + mouse, or thumbs. Both end up in the same few numbers.
import { WEAPONS } from "../shared/rules.ts";
import { isTouch } from "./quality.ts";

export type Tap = "slide" | "reload" | "torch" | "view" | "next" | "previous" | "mute" | `emote${0 | 1 | 2}` | `answer${0 | 1 | 2}` | `weapon${number}`;
const KEYS: Record<string, Tap> = {
  KeyC: "slide", KeyR: "reload", KeyF: "torch", KeyV: "view", KeyQ: "next", KeyM: "mute", KeyJ: "answer0", KeyK: "answer1", KeyL: "answer2", KeyB: "emote0", KeyN: "emote1", KeyZ: "emote2",
  ...Object.fromEntries(WEAPONS.map((_, i) => [`Digit${i + 1}`, `weapon${i}` as Tap])),
};

export class Input {
  yaw = Math.PI; // facing into campus from the gates
  pitch = -0.05;
  /** -1..1: right and forward */
  right = 0;
  forward = 0;
  sprint = false;
  fire = false;
  zoom = false;
  jump = false;
  /** Zooming in slows the aim down to match. */
  sensitivity = 1;
  /** Mouse speed, chosen in the pause menu. */
  speed = Number(localStorage.getItem("mouse")) || 1;
  /** Things pressed once, waiting for the game to act on them. */
  private taps = new Set<Tap>();
  /** False while the mouse is free: on the lobby, or after Esc. */
  active = false;
  private keys = new Set<string>();
  private canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    if (isTouch) this.touch();
    else this.desktop();
  }

  /** True once for every press. */
  took(tap: Tap): boolean {
    return this.taps.delete(tap);
  }

  start(): void {
    if (isTouch) this.setActive(true);
    else this.lock();
  }

  private lock(): void {
    // Browsers refuse a relock within a second of Esc. The "click to play" hint stays up, so ignore it.
    // Raw movement skips the pointer acceleration of the system, which makes aiming feel late. Not every browser has it.
    const lock = this.canvas.requestPointerLock as (o?: { unadjustedMovement: boolean }) => Promise<void> | undefined;
    Promise.resolve(lock.call(this.canvas, { unadjustedMovement: true }))
      .catch(() => lock.call(this.canvas))
      .catch(() => {});
  }

  /** Gives the mouse back. */
  pause(): void {
    if (document.pointerLockElement) document.exitPointerLock();
    else this.setActive(false);
  }

  private setActive(on: boolean): void {
    this.active = on;
    if (!on) {
      this.keys.clear();
      this.taps.clear();
      this.fire = this.zoom = false;
      this.readKeys();
    }
  }

  private look(dx: number, dy: number, speed: number): void {
    speed *= this.sensitivity;
    this.yaw -= dx * speed;
    this.pitch = Math.max(-1.5, Math.min(1.5, this.pitch - dy * speed));
  }

  private readKeys(): void {
    const on = (...codes: string[]) => (codes.some((c) => this.keys.has(c)) ? 1 : 0);
    this.right = on("KeyD", "ArrowRight") - on("KeyA", "ArrowLeft");
    this.forward = on("KeyW", "ArrowUp") - on("KeyS", "ArrowDown");
    this.sprint = on("ShiftLeft", "ShiftRight") === 1;
    this.jump = on("Space") === 1;
  }

  private desktop(): void {
    document.addEventListener("pointerlockchange", () => this.setActive(document.pointerLockElement === this.canvas));
    addEventListener("keydown", (e) => {
      if (!this.active) return;
      if (/^(Arrow|Space|Key[WASD])/.test(e.code)) e.preventDefault();
      this.keys.add(e.code);
      const tap = KEYS[e.code];
      if (tap && !e.repeat) this.taps.add(tap);
      this.readKeys();
    });
    addEventListener("keyup", (e) => {
      this.keys.delete(e.code);
      this.readKeys();
    });
    addEventListener("blur", () => { this.keys.clear(); this.fire = this.zoom = false; this.readKeys(); });
    addEventListener("mousemove", (e) => { if (this.active) this.look(e.movementX, e.movementY, 0.0022 * this.speed); });
    addEventListener("mousedown", (e) => { if (this.active && e.button === 0) this.fire = true; if (this.active && e.button === 2) this.zoom = true; });
    addEventListener("mouseup", (e) => { if (e.button === 0) this.fire = false; if (e.button === 2) this.zoom = false; });
    addEventListener("contextmenu", (e) => { if (e.target === this.canvas) e.preventDefault(); });
    addEventListener("wheel", (e) => { if (this.active && Math.abs(e.deltaY) > 3) this.taps.add(e.deltaY > 0 ? "next" : "previous"); }, { passive: true });
  }

  private touch(): void {
    const stick = document.querySelector<HTMLElement>("#stick")!;
    const knob = stick.querySelector<HTMLElement>("i")!;
    const fire = document.querySelector<HTMLElement>("#fire")!;
    const moveStick = (e: PointerEvent) => {
      const r = stick.getBoundingClientRect();
      let x = (e.clientX - r.left) / r.width * 2 - 1;
      let y = (e.clientY - r.top) / r.height * 2 - 1;
      const len = Math.hypot(x, y);
      if (len > 1) { x /= len; y /= len; }
      this.right = x;
      this.forward = -y;
      this.sprint = len > 0.95;
      knob.style.transform = `translate(${x * 40}px, ${y * 40}px)`;
    };
    stick.addEventListener("pointerdown", (e) => { stick.setPointerCapture(e.pointerId); moveStick(e); });
    stick.addEventListener("pointermove", (e) => { if (stick.hasPointerCapture(e.pointerId)) moveStick(e); });
    for (const end of ["pointerup", "pointercancel"] as const) {
      stick.addEventListener(end, () => { this.right = this.forward = 0; this.sprint = false; knob.style.transform = ""; });
      fire.addEventListener(end, () => { this.fire = false; });
    }
    // Dragging works from the fire button too, so you can aim while shooting.
    const last = new Map<number, [number, number]>();
    const drag = (el: HTMLElement) => {
      el.addEventListener("pointerdown", (e) => { el.setPointerCapture(e.pointerId); last.set(e.pointerId, [e.clientX, e.clientY]); });
      el.addEventListener("pointermove", (e) => {
        const p = last.get(e.pointerId);
        if (!p || !this.active) return;
        this.look(e.clientX - p[0], e.clientY - p[1], 0.0055);
        last.set(e.pointerId, [e.clientX, e.clientY]);
      });
      for (const end of ["pointerup", "pointercancel"] as const) el.addEventListener(end, (e) => last.delete(e.pointerId));
    };
    drag(this.canvas);
    drag(fire);
    fire.addEventListener("pointerdown", () => { this.fire = true; });
    for (const b of document.querySelectorAll<HTMLElement>("#pads button")) {
      b.addEventListener("pointerdown", () => {
        if (b.dataset.tap === "jump") this.jump = true;
        else this.taps.add(b.dataset.tap as Tap);
      });
      for (const end of ["pointerup", "pointercancel", "pointerleave"] as const) b.addEventListener(end, () => { this.jump = false; });
    }
  }
}
