export type Level = "low" | "medium" | "high";

export interface Quality {
  pixelRatio: number; shadowSize: number;
  bloom: boolean; lightSteps: number; grass: number;
}

export const LEVELS: Record<Level, Quality> = {
  low: { pixelRatio: 1.3, shadowSize: 1024, bloom: false, lightSteps: 0, grass: 0 },
  medium: { pixelRatio: 1.25, shadowSize: 2048, bloom: true, lightSteps: 12, grass: 12000 },
  high: { pixelRatio: 1.6, shadowSize: 3072, bloom: true, lightSteps: 20, grass: 40000 },
};

export const isTouch = matchMedia("(pointer: coarse)").matches;

export function savedLevel(): Level {
  const v = localStorage.getItem("quality");
  return v === "low" || v === "medium" || v === "high" ? v : isTouch ? "low" : "medium";
}
