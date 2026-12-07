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

const drawn = new Set<string>();

/**
 * Charts draw in left to right over the chart token (600 ms), once per chart per session. Started from JS on the
 * first frame after mount and timed by the clock, so a busy main thread can't stretch it (the CSS version stalled
 * for seconds while the dev server was busy). Skipped under reduced motion.
 */
export function drawIn(id: string) {
  return (el: HTMLElement | null) => {
    if (!el || drawn.has(id) || reducedMotion()) return;
    drawn.add(id);
    requestAnimationFrame(() => {
      el.animate([{ clipPath: "inset(0 100% 0 0)" }, { clipPath: "inset(0 0 0 0)" }], {
        duration: dur.chart() * 1000,
        easing: "cubic-bezier(0.23, 1, 0.32, 1)",
      });
    });
  };
}
