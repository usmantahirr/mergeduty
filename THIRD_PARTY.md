# Third-party code copied into this repo

Dependencies installed from npm or PyPI are listed in `web/package.json` and `backend/pyproject.toml` with their
own licences. This file lists code **copied in** (not installed), and libraries we checked and chose not to copy.

| What | From | Licence | Where | Notes |
|---|---|---|---|---|
| `useCountUp` hook | BoardUI, `hooks/use-count-up.ts` (github.com/BoardUI/boardui) | MIT, Copyright (c) 2026 Mertcan Dundar Esmergul (BoardUI) | `web/src/hooks/use-count-up.ts` | Changed: respects reduced motion. Used for numbers that change while you watch (never on first load). |
| Chart card pattern (headline figure, comparison line, hover swaps the figure) | BoardUI `revenue-chart-card.tsx`, `orders-chart-card.tsx` | MIT (as above) | `web/src/components/charts/` | Pattern only, rewritten on our tokens; no BoardUI design-system imports. |
| shadcn/ui components | `npx shadcn add` (ui.shadcn.com) | MIT | `web/src/components/ui/` | Generated into the repo by the shadcn CLI, then restyled (8 px controls, our colours). |

## Checked and not copied

| Library | Licence (read 7 Dec 2026) | Decision |
|---|---|---|
| React Bits (github.com/DavidHDev/react-bits) | MIT + Commons Clause: no selling or redistributing "the components themselves" | Not copied. The only fitting pieces were a count-up (BoardUI's MIT hook covers it) and AnimatedList, which is a framed, animated tile listbox that doesn't suit a calm activity feed. Keeps the open-source repo free of the Commons Clause. |
| BoardUI chart cards: combo, stage bars, sankey, stacked area, speedometer | Not in the public MIT repo (only two chart cards are public; the rest look like the paid tier) | Built with Recharts directly. |

## Images

| File | Source | Notes |
|---|---|---|
| `web/public/icon.svg`, `web/src/app/icon.svg` | `design/icon/mix-3-pass-the-day.svg` (generated for this project) | App icon. |
| `design/illustrations/*.svg` | Generated for this project, see `design/illustrations/README.md` | Sign-in, setup and no-destroys only. |
