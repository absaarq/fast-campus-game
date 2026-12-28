// What a player can wear. Order matters: a look is sent as positions in these lists.
export const LOOKS = {
  body: ["Hoodie", "Casual", "Formal", "Beach"],
  color: ["#2f7de1", "#e2563b", "#33a06f", "#e0a526", "#8b5bd6", "#d94f8c", "#2aa7b8", "#8a9a2e", "#b0653a", "#5b6b86", "#c23b3b", "#4d8f3c"],
  hat: ["Nothing", "Degree cap", "Traffic cone", "Propeller cap", "Chef hat", "Pressure cooker", "Crown of assignments"],
  face: ["Nothing", "Nerd glasses", "Lab goggles", "Pixel shades", "Googly eyes", "Clown nose"],
  back: ["Nothing", "Backpack", "Paper wings", "Giant calculator", "Chai flask jetpack", "Rubber duck ring"],
} as const;
export type Slot = keyof typeof LOOKS;
export const SLOTS = Object.keys(LOOKS) as Slot[];
/** One number for each slot, in the order of SLOTS. */
export type Look = number[];

export function cleanLook(raw: unknown): Look {
  return SLOTS.map((slot, i) => {
    const v = Array.isArray(raw) ? raw[i] : 0;
    return Number.isInteger(v) && v >= 0 && v < LOOKS[slot].length ? v : 0;
  });
}
