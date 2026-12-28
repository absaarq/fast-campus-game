// Every sound is made here from tones and noise, so there is nothing to download.
type Tone = { from: number; to: number; time: number; type?: OscillatorType; volume?: number; wait?: number; wobble?: number };

let ctx: AudioContext | null = null;
let out: GainNode;
let hiss: AudioBuffer;
let muted = localStorage.getItem("muted") === "1";

/** Browsers only allow sound after a click, so this is called from the Enter button. */
export function startSound(): void {
  if (ctx) return void ctx.resume();
  ctx = new AudioContext();
  const squash = ctx.createDynamicsCompressor();
  out = ctx.createGain();
  out.gain.value = muted ? 0 : 0.5;
  out.connect(squash).connect(ctx.destination);
  hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}

export function toggleSound(): boolean {
  muted = !muted;
  localStorage.setItem("muted", muted ? "1" : "0");
  if (ctx) out.gain.value = muted ? 0 : 0.5;
  return muted;
}

function tone(level: number, { from, to, time, type = "sine", volume = 0.3, wait = 0, wobble = 0 }: Tone): void {
  const t = ctx!.currentTime + wait;
  const o = ctx!.createOscillator();
  const g = ctx!.createGain();
  o.type = type;
  o.frequency.setValueAtTime(from, t);
  o.frequency.exponentialRampToValueAtTime(to, t + time);
  if (wobble) {
    const l = ctx!.createOscillator();
    const depth = ctx!.createGain();
    l.frequency.value = wobble;
    depth.gain.value = from * 0.12;
    l.connect(depth).connect(o.frequency);
    l.start(t);
    l.stop(t + time);
  }
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(volume * level, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  o.connect(g).connect(out);
  o.start(t);
  o.stop(t + time + 0.02);
}

function noise(level: number, time: number, pitch: number, volume = 0.3, wait = 0): void {
  const t = ctx!.currentTime + wait;
  const s = ctx!.createBufferSource();
  const f = ctx!.createBiquadFilter();
  const g = ctx!.createGain();
  s.buffer = hiss;
  f.type = "bandpass";
  f.frequency.setValueAtTime(pitch, t);
  f.frequency.exponentialRampToValueAtTime(Math.max(60, pitch * 0.3), t + time);
  f.Q.value = 0.7;
  g.gain.setValueAtTime(volume * level, t);
  g.gain.exponentialRampToValueAtTime(0.0001, t + time);
  s.connect(f).connect(g).connect(out);
  s.start(t, Math.random() * 0.5, time + 0.05);
}

const SOUNDS = {
  shot0: (v: number) => { tone(v, { from: 900, to: 220, time: 0.09, type: "square", volume: 0.1 }); noise(v, 0.05, 3000, 0.12); },
  shot1: (v: number) => { noise(v, 0.25, 1200, 0.6); tone(v, { from: 160, to: 50, time: 0.2, volume: 0.4 }); },
  shot2: (v: number) => { noise(v, 0.35, 2400, 0.4); tone(v, { from: 1500, to: 90, time: 0.28, type: "sawtooth", volume: 0.16 }); },
  shot3: (v: number) => noise(v, 0.18, 700, 0.3), // the baguette goes whoosh
  shot4: (v: number) => { for (let i = 0; i < 4; i++) noise(v, 0.07, 900, 0.22, i * 0.09); }, // flap flap flap
  shot5: (v: number) => squeak(v),
  shot6: (v: number) => { tone(v, { from: 300, to: 90, time: 0.16, type: "triangle", volume: 0.5 }); noise(v, 0.12, 600, 0.3); },
  slap: (v: number) => { noise(v, 0.09, 2600, 0.9); squeak(v, 0.04); },
  boom: (v: number) => { noise(v, 0.5, 500, 0.9); tone(v, { from: 130, to: 35, time: 0.4, volume: 0.6 }); },
  cluck: (v: number) => { squeak(v); squeak(v, 0.13); noise(v, 0.4, 900, 0.7, 0.1); },
  hit: (v: number) => tone(v, { from: 1300, to: 1700, time: 0.05, type: "square", volume: 0.09 }),
  hurt: (v: number) => { tone(v, { from: 240, to: 110, time: 0.18, type: "sawtooth", volume: 0.22 }); },
  jump: (v: number) => tone(v, { from: 260, to: 430, time: 0.09, volume: 0.1 }),
  slide: (v: number) => noise(v, 0.45, 1100, 0.18),
  reload: (v: number) => { noise(v, 0.04, 2500, 0.25); noise(v, 0.05, 1500, 0.3, 0.22); },
  snack: (v: number) => { for (const [i, f] of [660, 880, 1320].entries()) tone(v, { from: f, to: f, time: 0.12, wait: i * 0.07, volume: 0.18 }); },
  powerOff: (v: number) => tone(v, { from: 420, to: 40, time: 1.3, type: "sawtooth", volume: 0.2 }),
  powerOn: (v: number) => { tone(v, { from: 60, to: 380, time: 0.6, type: "sawtooth", volume: 0.12 }); noise(v, 0.08, 4000, 0.2, 0.5); },
  dance: (v: number) => { for (const [i, f] of [523, 659, 784, 659, 1047].entries()) tone(v, { from: f, to: f, time: 0.14, type: "square", wait: i * 0.13, volume: 0.09 }); },
  cry: (v: number) => { for (let i = 0; i < 3; i++) tone(v, { from: 720, to: 380, time: 0.5, wait: i * 0.6, wobble: 9, volume: 0.2 }); },
  snore: (v: number) => { for (let i = 0; i < 2; i++) { noise(v, 0.7, 240, 0.8, i * 1.3); tone(v, { from: 700, to: 1100, time: 0.35, wait: 0.75 + i * 1.3, volume: 0.07 }); } },
  bell: (v: number) => { for (let i = 0; i < 10; i++) tone(v, { from: 1900, to: 1700, time: 0.07, type: "square", wait: i * 0.075, volume: 0.08 }); },
  right: (v: number) => { for (const [i, f] of [784, 1175].entries()) tone(v, { from: f, to: f, time: 0.2, wait: i * 0.1, volume: 0.25 }); },
  wrong: (v: number) => tone(v, { from: 190, to: 120, time: 0.5, type: "sawtooth", volume: 0.25 }),
  doom: (v: number) => { for (const [i, f] of [196, 196, 196, 156].entries()) tone(v, { from: f, to: f * 0.98, time: i === 3 ? 1.2 : 0.25, type: "sawtooth", wait: i * 0.28, volume: 0.25 }); },
  meow: (v: number) => tone(v, { from: 620, to: 430, time: 0.45, type: "triangle", wobble: 6, volume: 0.2 }),
  win: (v: number) => { for (const [i, f] of [523, 523, 523, 698, 880, 1047].entries()) tone(v, { from: f, to: f, time: 0.28, type: "triangle", wait: i * 0.16, volume: 0.25 }); },
};
export type Sound = keyof typeof SOUNDS;

function squeak(v: number, wait = 0): void {
  tone(v, { from: 900, to: 1900, time: 0.08, type: "triangle", volume: 0.4, wait });
  tone(v, { from: 1800, to: 750, time: 0.12, type: "triangle", volume: 0.35, wait: wait + 0.08 });
}

/** distance is in metres: far sounds are quieter, and very far ones are skipped. */
export function play(sound: Sound, distance = 0): void {
  if (!ctx || muted || distance > 70 || ctx.state !== "running") return;
  SOUNDS[sound](1 / (1 + (distance / 9) ** 1.6));
}
