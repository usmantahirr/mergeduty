# Polish research (7 Dec 2026)

Input for the UI polish audit that runs once Phase 0 screens are done. Not yet decisions.

## Rule that ties it together

Every motion and detail is tied to something that just happened (a new MR, a reassignment, a number changing,
a drawer opening). Frequent and keyboard actions stay instant. Everything respects reduced motion.
Knowledge base: 2026-10-18-how-the-best-animations-are-built (moderate), 2026-10-16-five-premium-details (weak),
2026-10-16-why-apps-feel-expensive, 2026-10-16-ui-looks-ai-generated, Apple HIG motion and feedback (strong).

## Motion tokens (starting point)

| Token | Value | Use |
|---|---|---|
| `--dur-fast` | 120 ms | hover, tooltip, press |
| `--dur-base` | 200 ms | popovers, chips, toasts in |
| `--dur-panel` | 250 ms | drawer, dialog |
| `--dur-chart` | 600 ms | chart draw-in, first mount only |
| `--ease-out` | cubic-bezier(0.23, 1, 0.32, 1) | enter and exit |
| press | scale 0.97 | buttons, clickable rows' actions |
| enter scale | from 0.95, never 0 | popovers, menus (origin = trigger) |

Under 300 ms for UI motion; ease-out for enter and exit; repeated tooltips appear instantly
(emilkowal.ski/ui/7-practical-animation-tips, verified).

## Libraries

| Library | Use | Notes |
|---|---|---|
| `motion` (import from `motion/react`) | layout animations: queue reorder, row removal, calendar drop settle | `MotionConfig reducedMotion="user"` at the root |
| `@number-flow/react` | live numbers: figures, counts, waits | respects reduced motion by default; `NumberFlowGroup` for related numbers |
| Sonner | toasts with undo | stacked, swipe to dismiss |
| Vaul (or shadcn Sheet) | MR drawer | drag to dismiss, focus trapped |
| cmdk | command palette | already used |
| React Bits (MIT + Commons Clause; fine for internal use, not for reselling the library) | Fade Content / Animated Content (one stagger per route), Animated List (activity feed, notifications), Spotlight Card (duty card only, subtle), Noise or Dot Grid (sign-in background only), Count Up (first-load only, else NumberFlow) | avoid Decrypted Text, Magnet, Dock, Scroll Reveal, WebGL backgrounds in the app; add our own reduced-motion guard |
| BoardUI (MIT free tier, React Aria + Tailwind v4) | `useCountUp`; Stat Cards, Chart Cards, Notification Center, Auth Card as references to copy from | don't swap component systems; we stay on shadcn/Radix |
| View Transitions (Next, experimental) | list to MR detail shared element | behind a flag only |

## Top polish moves, by screen element

1. Duty card: subtle cursor spotlight; the 08:45 handover animates the yellow "Merge master" badge from yesterday's holder to today's (once a day, the product's signature moment).
2. Figures: NumberFlow; a rising wait turns amber with the number, not a separate badge.
3. Page load: one 200 ms fade-and-rise stagger per route, never on refresh.
4. Queue rows: no entrance animation; 100 ms hover; new rows get a one-off yellow wash that fades over 1.5 s; re-sorting uses layout animation.
5. Loading: skeletons matching the real layout; spinners only inside buttons.
6. MR drawer: 250 ms ease-out, drag to dismiss, keyboard close, focus trapped.
7. Charts: draw in on first mount only; 125 ms tooltip fade; hover highlights the series.
8. Calendar: lifted chip (shadow, scale 1.02) while dragging, drop-target highlight, spring settle; keyboard alternative.
9. Toasts: Sonner with Undo countdown bar.
10. Empty states: illustration only on sign-in, setup and quiet week; elsewhere one line plus one action.
11. Sign-in: low-opacity noise or dot grid on the navy panel; card fades in.
12. Optimistic UI (React 19 `useOptimistic`) for take, hand over, request info, with rollback toast on error.
13. Focus rings: 2 px action blue, offset 2 px, on every control.
14. Press states: 0.97 scale on buttons, cancelled on scroll or drag.
15. Status changes (flag cleared, escalation resolved): the pill cross-fades to its new state, so the change is seen.
