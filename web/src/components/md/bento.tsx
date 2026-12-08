"use client";

/**
 * BentoGrid (Research 8 Dec, Profile): a self-packing grid of cards with no library. Columns are
 * `repeat(auto-fill, minmax(360px, 1fr))` with a 16 px gap and `grid-auto-flow: dense`. Each card is measured with a
 * ResizeObserver and spans `ceil((height + 16) / 4)` rows of 4 px (the 16 px vertical gap is padding inside the item), so cards pack with no holes and
 * re-pack when their content changes. Under 760 px it is a single column in normal flow. With motion on, re-packing
 * animates (200 ms layout animation); with reduced motion it jumps.
 */
import { motion, useReducedMotion } from "motion/react";
import { createContext, useContext, useEffect, useRef, useState } from "react";

const ROW = 4; // rows of 4 px with no row gap: rounding wastes at most 3 px under a card
const GAP = 16;
const MIN = 360;

const Cols = createContext(1);

export function BentoGrid({ children }: { children: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const masonry = width >= 760;
  const cols = masonry ? Math.max(1, Math.floor((width + GAP) / (MIN + GAP))) : 1;
  return (
    <Cols.Provider value={masonry ? cols : 0}>
      <div
        ref={ref}
        className={masonry ? "grid" : "flex flex-col"}
        style={
          masonry
            ? { gridTemplateColumns: `repeat(auto-fill, minmax(${MIN}px, 1fr))`, columnGap: GAP, rowGap: 0, gridAutoRows: ROW, gridAutoFlow: "dense" }
            : { gap: GAP }
        }
      >
        {children}
      </div>
    </Cols.Provider>
  );
}

/** One card. `span={2}` makes it wide once the grid has at least `spanAt` columns; `priority` moves it to the front. */
export function BentoItem({ children, span = 1, spanAt = 2, priority }: { children: React.ReactNode; span?: number; spanAt?: number; priority?: boolean }) {
  const cols = useContext(Cols);
  const inner = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState(0);
  const reduced = useReducedMotion();
  useEffect(() => {
    const el = inner.current;
    if (!el || !cols) return;
    const measure = () => setRows(Math.ceil((el.offsetHeight + GAP) / ROW));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [cols]);
  const wide = cols >= spanAt && span > 1 ? Math.min(span, cols) : 1;
  return (
    <motion.div
      layout={reduced || !cols ? false : "position"}
      transition={{ duration: 0.2 }}
      className="min-w-0"
      style={cols ? { gridRowEnd: rows ? `span ${rows}` : undefined, gridColumnEnd: `span ${wide}`, order: priority ? -1 : 0 } : undefined}
    >
      <div ref={inner}>{children}</div>
      {cols ? <div aria-hidden style={{ height: GAP }} /> : null}
    </motion.div>
  );
}
