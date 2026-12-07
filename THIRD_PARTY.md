# Third-party code copied into this repo

Dependencies installed from npm or PyPI are listed in `web/package.json` and `backend/pyproject.toml` with their
own licences (polish pass adds `motion` and `@number-flow/react`, both MIT). This file lists code **copied in** (not installed), and libraries we checked and chose not to copy.

| What | From | Licence | Where | Notes |
|---|---|---|---|---|
| Animate UI components: switch, checkbox, tabs, tooltip, progress, with the primitives and helpers they import | `shadcn add https://animate-ui.com/r/<name>.json` (animate-ui.com, github.com/imskyleen/animate-ui) | **MIT + Commons Clause**, Copyright (c) 2025 Elliot Sutton; full text in `web/src/components/animate-ui/LICENSE.md` | `web/src/components/animate-ui/` only (helpers moved into `lib/` and `hooks/` there) | May be used and redistributed as part of MergeDuty, **not sold on their own** (founder decision, 8 Dec). Restyled to our tokens (tooltip ink on ground). Local fix in `primitives/radix/switch.tsx`: Radix-only props no longer reach the DOM button. `ui/switch`, `ui/checkbox`, `ui/tabs`, `ui/tooltip` re-export them. |
| Chart card pattern (headline figure, comparison line, hover swaps the figure) | BoardUI `revenue-chart-card.tsx`, `orders-chart-card.tsx` | MIT (as above) | `web/src/components/charts/` | Pattern only, rewritten on our tokens; no BoardUI design-system imports. |
| shadcn/ui components | `npx shadcn add` (ui.shadcn.com) | MIT | `web/src/components/ui/` | Generated into the repo by the shadcn CLI, then restyled (8 px controls, our colours). |

## Checked and not copied

| Library | Licence (read 7 Dec 2026) | Decision |
|---|---|---|
| React Bits (github.com/DavidHDev/react-bits) | MIT + Commons Clause: no selling or redistributing "the components themselves" | Not copied. Animated Content (mount trigger, distance 16, duration 0.35, once), Animated List, Spotlight Card and hold-to-confirm are rebuilt with `motion` on our tokens in `web/src/components/md/motion-bits.tsx` (no GSAP), with their behaviour, not their code. Stepper and Dot Grid are plain CSS/motion in `setup/page.tsx` and `globals.css`. |
| BoardUI `useCountUp` | MIT | Removed in the polish pass: live figures use `@number-flow/react` (MIT, installed). |
| Animate UI Sliding Number, animated icons | MIT + Commons Clause | Not kept: NumberFlow covers live figures; the animated icons need a different icon set from our lucide icons. |
| BoardUI, Bencho | — | Visual reference only for the polish pass; no code copied. |
| BoardUI chart cards: combo, stage bars, sankey, stacked area, speedometer | Not in the public MIT repo (only two chart cards are public; the rest look like the paid tier) | Built with Recharts directly. |

## Images

| File | Source | Notes |
|---|---|---|
| `web/public/icon.svg`, `web/src/app/icon.svg` | `design/icon/mix-3-pass-the-day.svg` (generated for this project) | App icon. |
| `design/illustrations/*.svg` | Generated for this project, see `design/illustrations/README.md` | Sign-in, setup and no-destroys only. |
