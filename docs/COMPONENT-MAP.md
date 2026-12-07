# Component map for the polish pass (draft, 7 Dec 2026)

The founder's libraries: React Bits, Animate UI, BoardUI, Bencho. Goal: use as many of their pieces as genuinely
work, so the dashboard has character, without breaking the rule that motion is tied to a real event and frequent
actions stay instant. Sources: docs/POLISH-RESEARCH.md, knowledge-base notes 2026-12-07-react-bits,
-animate-ui, -board-ui, -bencho, and a component catalogue of all four sites.

## How each library fits our stack (shadcn on Radix, Tailwind, `motion`, Recharts)

| Library | Fit | How we use it |
|---|---|---|
| **Animate UI** (MIT + Commons Clause, free) | Best: animates the shadcn/Radix parts we already have, with `motion` | Install its versions of our primitives (`npx @animate-ui/cli@latest animate <name>`) |
| **React Bits** (MIT + Commons Clause, free) | Good for moments, copied in by the shadcn CLI | Animated Content (the founder's pick), Animated List, Count Up, Spotlight Card, Stepper, a background for sign-in, selected Micro pieces |
| **BoardUI** (free tier MIT, Pro paid; React Aria + Tailwind v4) | Second primitive system; its charts are Pro | Visual reference only: stat card, chart card and notification layouts, rebuilt in our components and Recharts. Its count-up hook lacks a reduced-motion check |
| **Bencho** (free + Pro €99/yr; licence page empty; framer-motion) | Licence unclear | Interaction ideas only (hold to confirm, inline confirm, rolling counter, reorder feel), rebuilt with `motion`; no code copied until a licence exists |

Licence note: "Commons Clause" allows use inside our product and an open-source repo, but not reselling the
components as a library. Record each copied piece in THIRD_PARTY.md.

## Map: element → component

| Screen / element | Component | Library | Settings and rule |
|---|---|---|---|
| Every route, first load | **Animated Content** wrapping each main section, `stagger` 0.05 | React Bits | distance 16 (not 100), duration 0.35, ease power3.out, trigger on mount (not scroll), once; skipped on refresh, data updates and reduced motion |
| Empty states, quiet week, setup done | Animated Content (fade + 8 px rise) | React Bits | once per visit |
| Today: duty card | **Spotlight Card**, very low intensity | React Bits | hover only; off on touch and reduced motion |
| Today: 08:45 handover | Badge moves from yesterday's holder to today's (shared-layout animation) | `motion` (built by us) | once a day, the signature moment |
| Today: ranked figures, counts in tabs, Insights figures | **Sliding Number** | Animate UI | animates only when the value changes; Count Up (React Bits) only on first load if preferred |
| Today: Latest activity; notifications; demo chat messages | **Animated List** | React Bits | new item slides in; existing items don't move |
| Queue table re-sort, row removal | layout animation | `motion` | 200 ms; new row gets a one-off yellow wash |
| Status pills (flag cleared, escalation resolved) | cross-fade between states | `motion` (pattern from React Bits Status Mark) | the change is seen once |
| Tabs (People and repos, Owners, Settings, MR drawer plan toggle, segmented controls) | **Tabs** with sliding indicator | Animate UI | reduced motion documented |
| Switches (Settings, Monday digest, shadow mode) | **Switch** | Animate UI | |
| Checkboxes (setup checklist, required fields) | **Checkbox** with animated tick | Animate UI | |
| MR timeline, Settings sections, accordions | **Accordion / Collapsible** | Animate UI | height animation on real expand only |
| MR drawer, Add person/repo drawers | **Sheet** (verify it exists) or Vaul | Animate UI | 250 ms ease-out, drag to dismiss, focus trapped |
| Escalate dialog, confirm dialogs | **Dialog** (verify) | Animate UI | |
| Tooltips | **Tooltip** (verify) | Animate UI | second tooltip in a row appears instantly |
| Toasts with Undo | Sonner + **Progress** bar for the 30 s undo | Sonner, Animate UI Progress | |
| Icons on actions (refresh, check all now, send test) | **Animated icons** on press | Animate UI | play once on the action, never on hover alone |
| First-run setup | **Stepper** | React Bits | steps reveal as each is done |
| Sign in | **Noise** or **Dot Grid** background on the navy side, card via Animated Content | React Bits | the only animated background in the product |
| Remove person from pool, reset demo data | Hold-to-confirm button | idea from Bencho / React Bits Hold Button, built with `motion` | for destructive actions only |
| Inline confirms (remove owner rule, cancel swap) | Inline confirm pattern | idea from Bencho | |
| Calendar drag and drop | dnd-kit drag overlay: lifted chip, target highlight, spring settle | dnd-kit + `motion` | keyboard alternative kept |
| Charts (combo, stage bars, field bars, heatmap, sankey, risk bars) | Recharts styled after BoardUI's chart cards: rounded bars, hover focus, period switcher, headline that follows hover | Recharts (BoardUI as reference) | draw in on first mount only; tooltip 125 ms |
| Stat tiles, notification center layout | Layout copied from BoardUI Stat Cards / Notification Center | rebuilt in shadcn | |
| Command palette | keep cmdk; add a scale-from-0.96 open | cmdk + Animate UI patterns | opening stays instant from the keyboard |

## Not used (and why)

- React Bits Decrypted Text, Magnet, Dock, Scroll Reveal, Click Spark, WebGL backgrounds inside the app: gimmicks in a data tool.
- BoardUI as a component kit: a second primitive system; its charts are Pro.
- Bencho code: licence not published.
- GSAP beyond Animated Content: if GSAP's size or licence is a problem, rebuild Animated Content's behaviour with `motion` using the same props.

## Rules that stay

1. Motion only when something happened; frequent and keyboard actions instant.
2. Durations from web/src/styles/motion.css; nothing hard-coded.
3. Every piece works with reduced motion (checked in code, not trusted from the library).
4. One primitive system (shadcn/Radix); the libraries decorate it, they don't replace it.
