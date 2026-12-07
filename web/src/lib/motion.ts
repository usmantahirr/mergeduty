"use client";

/** Motion tokens for JS animations, read from web/src/styles/motion.css so CSS stays the single source. */

const cache = new Map<string, number>();

function read(name: string, fallbackMs: number): number {
  if (typeof window === "undefined") return fallbackMs;
  if (cache.has(name)) return cache.get(name)!;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const ms = raw.endsWith("ms") ? parseFloat(raw) : raw.endsWith("s") ? parseFloat(raw) * 1000 : parseFloat(raw);
  const v = Number.isFinite(ms) ? ms : fallbackMs;
  cache.set(name, v);
  return v;
}

export const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** Seconds, for motion's `transition.duration`. */
export const dur = {
  fast: () => read("--md-dur-fast", 120) / 1000,
  base: () => read("--md-dur-base", 200) / 1000,
  panel: () => read("--md-dur-panel", 250) / 1000,
  enter: () => read("--md-dur-enter", 350) / 1000,
  chart: () => read("--md-dur-chart", 600) / 1000,
  hold: () => read("--md-hold", 900) / 1000,
};

export function enterDistance(): number {
  return read("--md-enter-distance", 16);
}

export function reducedMotion(): boolean {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
