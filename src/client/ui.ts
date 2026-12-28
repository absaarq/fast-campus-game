// Everything flat on the screen. Player names only ever go through textContent, never innerHTML.
import type { Mode, RosterEntry, Round } from "../shared/protocol.ts";
import { GPA_PROBATION, PLAYER_HP, WEAPONS } from "../shared/rules.ts";
import { isTouch } from "./quality.ts";
import type { BossDef } from "../shared/sim.ts";

export const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const el = (tag: string, text = "", cls = "") => {
  const e = document.createElement(tag);
  e.textContent = text;
  if (cls) e.className = cls;
  return e;
};

export class Hud {
  private bars: Array<{ row: HTMLElement; bar: HTMLElement }>;

  constructor(bosses: BossDef[], room: string) {
    $("guns").replaceChildren(...WEAPONS.map((w, i) => el("li", `${i + 1} ${w.name}`)));
    this.bars = bosses.map((b) => {
      const row = el("div", b.name);
      const bar = el("i");
      bar.style.setProperty("--c", b.color);
      row.append(bar);
      return { row, bar };
    });
    $("bosses").replaceChildren(...this.bars.map((b) => b.row));
    const share = $("share");
    const text = `Room ${room}: copy link`;
    share.textContent = text;
    share.onclick = async () => {
      const link = `${location.origin}/?room=${room}`;
      share.textContent = await navigator.clipboard.writeText(link).then(() => "Link copied", () => link);
      setTimeout(() => { share.textContent = text; }, 2500);
    };
    $("hud").hidden = false;
  }

  bossHp(i: number, share: number, hidden: boolean): void {
    const { row, bar } = this.bars[i]!;
    row.hidden = hidden;
    bar.style.setProperty("--hp", `${share * 100}%`);
    row.classList.toggle("dead", share <= 0);
  }

  health(hp: number): void {
    $("hp").style.width = `${(hp / PLAYER_HP) * 100}%`;
    $("hp").classList.toggle("low", hp <= 30);
    $("hpText").textContent = String(hp);
  }

  mode(mode: Mode): void {
    document.body.dataset.mode = mode;
  }

  weapon(i: number, ammo: number, reloading: boolean): void {
    const w = WEAPONS[i]!;
    $("ammo").textContent = w.melee ? w.name : reloading ? (w.returns ? "Flying" : "Reloading") : `${ammo} / ${w.mag}`;
    $("guns").querySelectorAll("li").forEach((li, k) => li.classList.toggle("on", k === i));
  }

  gpa(gpa: number): void {
    $("gpa").textContent = `GPA ${gpa.toFixed(2)}${gpa < GPA_PROBATION ? "  Probation" : ""}`;
    $("gpa").classList.toggle("low", gpa < GPA_PROBATION);
  }

  /** Who is closest to graduating. */
  ranking(all: RosterEntry[], me: string): void {
    const list = $("ranking");
    list.hidden = !all.length;
    const top = [...all].sort((a, b) => b.gpa - a.gpa).slice(0, 5);
    const text = top.map((p) => `${p.id}${p.gpa}`).join();
    if (list.dataset.now === text) return;
    list.dataset.now = text;
    list.replaceChildren(...top.map((p) => {
      const li = el("li", "", p.id === me ? "me" : "");
      li.append(el("span", p.name), el("b", p.gpa.toFixed(2)));
      return li;
    }));
  }

  buffs(b: { chai: boolean; rage: boolean; safe: boolean; dark: number; full: boolean }): void {
    const text = [b.dark && `Load shedding: ${b.dark} s. F for your torch.`, b.chai && "Chai speed", b.rage && "Biryani rage", b.safe && "Safe for a moment", b.full && "Your health is full. Come back for this samosa when you are hurt."].filter(Boolean).join("  |  ");
    if ($("buffs").textContent !== text) $("buffs").textContent = text;
    document.body.classList.toggle("rage", b.rage);
  }

  scope(on: boolean): void {
    $("scope").hidden = !on;
    $("cross").hidden = on;
  }

  round(r: Round | null, seeker: boolean, hiding: number): void {
    $("round").hidden = !r || (r.phase !== "hide" && r.phase !== "seek");
    if (!r) return;
    const s = Math.ceil(r.left / 1000);
    $("clock").textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
    $("task").textContent = r.phase === "hide" ? "Hide! Torch off with F." : seeker ? `Find them. ${hiding} still hiding.` : `Stay hidden. ${hiding} still hiding.`;
  }

  feed(text: string, boss: boolean): void {
    const li = el("li", text, boss ? "boss" : "");
    li.onanimationend = () => li.remove();
    $("feed").append(li);
    while ($("feed").childElementCount > 6) $("feed").firstElementChild!.remove();
  }

  /** Shows a question with its three answers, or the result, or nothing. */
  quiz(q: string, answers: string[] = [], pick?: (i: number) => void): void {
    $("quiz").hidden = !q;
    $("quiz").querySelector("b")!.textContent = q;
    $("quiz").querySelector("div")!.replaceChildren(...answers.map((text, i) => {
      const b = el("button", isTouch ? text : `${"JKL"[i]}   ${text}`) as HTMLButtonElement;
      b.type = "button";
      b.onclick = () => pick?.(i);
      return b;
    }));
  }

  hitMarker(): void {
    $("cross").classList.add("hit");
    setTimeout(() => $("cross").classList.remove("hit"), 90);
  }

  /** Big text in the middle, or nothing. */
  center(title: string, detail = ""): void {
    $("center").hidden = !title;
    $("center").querySelector("h2")!.textContent = title;
    $("center").querySelector("p")!.textContent = detail;
  }

  victory(wonForMs: number, roster: RosterEntry[], mode: Mode): void {
    const box = $("victory");
    if (wonForMs && box.hidden) {
      const rows = [...roster].sort((a, b) => b.gpa - a.gpa || b.damage - a.damage).map((p) => {
        const tr = el("tr");
        tr.append(...[p.name, p.gpa.toFixed(2), p.damage, p.kills, p.deaths].map((v) => el("td", String(v))));
        return tr;
      });
      const best = [...roster].sort((a, b) => b.gpa - a.gpa)[0];
      box.querySelector("h2")!.textContent = mode === "brawl" ? `${best?.name ?? "Someone"} graduated` : `Campus cleared. ${best?.name ?? "Someone"} tops the class`;
      box.querySelector("tbody")!.replaceChildren(...rows);
    }
    box.hidden = !wonForMs;
    box.querySelector("p")!.textContent = `Next match in ${Math.ceil(wonForMs / 1000)} s`;
  }
}
