"use client";

/**
 * Motion pieces with React Bits' behaviour (Animated Content, Animated List, Spotlight Card, Hold Button),
 * rebuilt with `motion` on our tokens instead of copied: no GSAP, our own reduced-motion checks, and the
 * open-source repo stays free of Commons Clause code for these. See THIRD_PARTY.md.
 */
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useEffect, useRef, useState } from "react";

import { cn } from "@/lib/utils";
import { EASE_OUT, dur, enterDistance } from "@/lib/motion";

/** Fades and rises once when it mounts (distance 16, duration from tokens). Skipped under reduced motion. */
export function AnimatedContent({
  children,
  className,
  delay = 0,
  distance,
}: {
  children: React.ReactNode;
  className?: string;
  delay?: number;
  distance?: number;
}) {
  const reduce = useReducedMotion();
  if (reduce) return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: distance ?? enterDistance() }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: dur.enter(), ease: EASE_OUT, delay }}
    >
      {children}
    </motion.div>
  );
}

/**
 * A list where a new item slides in at the top and existing items don't move. The first render is static, so
 * loading the page or refetching the same data animates nothing.
 */
export function AnimatedList<T>({
  items,
  getKey,
  render,
  className,
  itemClassName,
}: {
  items: T[];
  getKey: (t: T) => string;
  render: (t: T) => React.ReactNode;
  className?: string;
  itemClassName?: string;
}) {
  return (
    <ol className={className}>
      <AnimatePresence initial={false}>
        {items.map((t) => (
          <motion.li
            key={getKey(t)}
            className={itemClassName}
            layout="position"
            initial={{ opacity: 0, y: -8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: dur.base(), ease: EASE_OUT }}
          >
            {render(t)}
          </motion.li>
        ))}
      </AnimatePresence>
    </ol>
  );
}

/** A very low-intensity light that follows the cursor on hover. Off on touch and under reduced motion. */
export function SpotlightCard({ children, className }: { children: React.ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const [on, setOn] = useState(false);
  return (
    <div
      ref={ref}
      className={cn("relative overflow-hidden", className)}
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== "mouse" || !ref.current) return;
        const r = ref.current.getBoundingClientRect();
        ref.current.style.setProperty("--spot-x", `${e.clientX - r.left}px`);
        ref.current.style.setProperty("--spot-y", `${e.clientY - r.top}px`);
        if (!on) setOn(true);
      }}
      onPointerLeave={() => setOn(false)}
    >
      <div
        aria-hidden
        className="pointer-events-none absolute inset-0 transition-opacity duration-[var(--md-dur-base)]"
        style={{
          opacity: on ? 1 : 0,
          background:
            "radial-gradient(360px circle at var(--spot-x, 50%) var(--spot-y, 50%), color-mix(in oklab, var(--md-blue) 7%, transparent), transparent 70%)",
        }}
      />
      {children}
    </div>
  );
}

/**
 * Hold to confirm, for destructive actions only (removing someone from the pool, resetting demo data).
 * Press and hold the pointer, Space or Enter; letting go early cancels.
 */
export function HoldButton({
  children,
  onConfirm,
  className,
  disabled,
  label = "Hold to confirm",
}: {
  children: React.ReactNode;
  onConfirm: () => void;
  className?: string;
  disabled?: boolean;
  label?: string;
}) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reduce = useReducedMotion();
  const ms = Math.max(400, dur.hold() * 1000 || 900);
  const start = () => {
    if (disabled || timer.current) return;
    setHolding(true);
    timer.current = setTimeout(() => {
      timer.current = null;
      setHolding(false);
      onConfirm();
    }, ms);
  };
  const stop = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  };
  useEffect(() => stop, [disabled]);
  return (
    <button
      type="button"
      disabled={disabled}
      title={label}
      aria-live="polite"
      onPointerCancel={stop}
      onBlur={stop}
      onContextMenu={e => e.preventDefault()}
      onPointerDown={e => { if (e.isPrimary && e.button === 0) start(); }}
      onPointerUp={stop}
      onPointerLeave={stop}
      onKeyDown={(e) => {
        if ((e.key === " " || e.key === "Enter") && !e.repeat) {
          e.preventDefault();
          start();
        }
      }}
      onKeyUp={(e) => (e.key === " " || e.key === "Enter") && stop()}
      className={cn(
        "relative inline-flex touch-none h-9 items-center justify-center overflow-hidden rounded-md border border-bad-line bg-bad-soft px-3.5 text-[13px] font-semibold text-bad select-none disabled:opacity-50",
        className,
      )}
    >
      <motion.span
        aria-hidden
        className="absolute inset-y-0 left-0 bg-bad/20"
        initial={false}
        animate={{ width: holding ? "100%" : "0%" }}
        transition={{ duration: holding ? (reduce ? 0 : ms / 1000) : dur.fast(), ease: "linear" }}
      />
      <span className="relative">{holding ? "Keep holding…" : children}</span>
    </button>
  );
}
