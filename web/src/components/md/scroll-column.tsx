"use client";

/**
 * A column that scrolls on its own (Templates workspace, 8 Dec): `overflow-y: auto`, `overscroll-behavior: contain`,
 * and a thin shadow at the top or bottom edge while there is more to scroll. `active` turns it off (narrow screens
 * fall back to the normal page scroll).
 */
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";

export function ScrollColumn({ children, className, active = true, label }: { children: React.ReactNode; className?: string; active?: boolean; label?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [edge, setEdge] = useState({ top: false, bottom: false });
  useEffect(() => {
    const el = ref.current;
    if (!el || !active) return;
    const update = () => setEdge({ top: el.scrollTop > 1, bottom: el.scrollTop + el.clientHeight < el.scrollHeight - 1 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    if (el.firstElementChild) ro.observe(el.firstElementChild);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [active]);
  if (!active) return <div className={className}>{children}</div>;
  return (
    <div className="relative flex min-h-0 flex-1 flex-col">
      <div ref={ref} aria-label={label} className={cn("md-scroll min-h-0 flex-1", className)}>
        <div>{children}</div>
      </div>
      <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-0 h-3 bg-gradient-to-b from-black/10 to-transparent transition-opacity dark:from-black/40", edge.top ? "opacity-100" : "opacity-0")} />
      <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 bottom-0 h-3 bg-gradient-to-t from-black/10 to-transparent transition-opacity dark:from-black/40", edge.bottom ? "opacity-100" : "opacity-0")} />
    </div>
  );
}

/** True at 1360 px and up, where list-plus-detail screens become fixed-height workspaces. */
export function useWorkspace(): boolean {
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1360px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/** Height from an element's top to the bottom of the window, less `bottom` px; follows resizes. */
export function useFillHeight(ref: React.RefObject<HTMLElement | null>, on: boolean, bottom = 24): number | undefined {
  const [h, setH] = useState<number>();
  useEffect(() => {
    if (!on) return setH(undefined);
    const measure = () => {
      const el = ref.current;
      if (el) setH(Math.max(420, window.innerHeight - el.getBoundingClientRect().top - bottom));
    };
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [ref, on, bottom]);
  return h;
}
