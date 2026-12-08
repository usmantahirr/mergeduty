# Performance: navigation (8 Dec 2026)

**Question:** clicking a sidebar item takes a moment to load. Is the delay the product, or only dev mode?

**Answer:** dev mode. In production (static export served by FastAPI), every first click shows content in 47–77 ms,
under the 300 ms target. A warm click takes 48–64 ms, under the 150 ms target. The slow first clicks in dev were the
dev server compiling each route on its first request. With Turbopack and `make dev-warm` they now take 86–159 ms.
The API was never the problem: every call takes 2–15 ms.

## How it is measured

- Playwright with the installed Chrome at 1440×900, signed in as Max (manager).
- Start on Today, then click each sidebar link in turn, twice round.
- Each time is from the click until the URL has changed, `main h1` is shown and no skeleton is left.
- Production: `pnpm build` (static export) served by `uvicorn` with `MERGEDUTY_WEB_DIR` pointing at `web/out`.
- Dev: `make dev`.

## Production, time to content (ms)

| Route | First visit, before | First visit, after | Warm, before | Warm, after |
|---|---|---|---|---|
| /my-duty | 60 | 68 | 51 | 49 |
| /rotation | 67 | 60 | 50 | 51 |
| /insights | 87 | 55 | 49 | 55 |
| /team | 75 | 77 | 66 | 64 |
| /people | 68 | 65 | 49 | 49 |
| /connections | 48 | 47 | 49 | 48 |
| /templates | 82 | 50 | 49 | 48 |
| /settings | 64 | 63 | 58 | 56 |
| /audit | 49 | 48 | 49 | 49 |
| / (Today) | 50 | 48 | 49 | 50 |

## Dev (`make dev`), time to content (ms)

| Route | First visit, before (webpack, cold) | First visit, after (Turbopack + dev-warm) | Warm, before | Warm, after |
|---|---|---|---|---|
| /my-duty | 10,126 | 86 | 64 | 65 |
| /rotation | 635 | 159 | 153 | 154 |
| /insights | 317 | 129 | 67 | 151 |
| /team | 296 | 112 | 157 | 89 |
| /people | 423 | 104 | 80 | 95 |
| /connections | 372 | 88 | 74 | 70 |
| /templates | 193 | 156 | 103 | 144 |
| /settings | 4,720 | 122 | 159 | 93 |
| /audit | 2,099 | 92 | 48 | 85 |
| / (Today) | 150 | 151 | 122 | 134 |

The dev "warm" times vary by about ±50 ms between runs; the dev server is not minified.

## First-load JS per route (from `next build`)

| Route | Before | After |
|---|---|---|
| / | 243 kB | 244 kB |
| /insights | 394 kB | 256 kB |
| /team | 406 kB | 259 kB |
| /rotation | 413 kB | 274 kB |
| /settings | 400 kB | 260 kB |
| /templates | 278 kB | 279 kB (CodeMirror loads only when "Edit as code" opens) |
| /people | 289 kB | 290 kB |
| /my-duty | 254 kB | 254 kB |
| /connections | 229 kB | 229 kB |
| /audit | 240 kB | 240 kB |
| /profile | 234 kB | 234 kB |
| Shared by all | 103 kB | 103 kB |

## What changed

- **Recharts only where charts render.** The Insights waits chart and Team's risk and outcomes charts live in
  `components/charts/recharts-charts.tsx`. They load with `next/dynamic` behind a placeholder of the same height, so
  nothing jumps. The fair-share bars and the arrival chart are plain HTML and moved out of the recharts module.
  Rotation and Settings pulled in recharts through them before.
- **Prefetch on intent.** Hovering or focusing a sidebar link, or highlighting a page in ⌘K, calls
  `router.prefetch(href)` and prefetches that page's API calls (`lib/prefetch.ts`). Today and My duty are prefetched
  right after sign-in.
- **Cache.** `staleTime` went from 2 s to 30 s, so returning to a page shows cached data at once and stale data
  refetches quietly. Insights, Team overview and the audit log keep the previous answer while new filters load
  (`keepPreviousData`).
- **No blank flash.** The shell stays mounted. The skeleton (`Loading`) shows only if data takes over 150 ms.
  There is no spinner.
- **Dev:** `next dev --turbopack`, and `make dev` runs `web/scripts/warm.mjs`, which requests every route once
  after start (`make dev-warm` runs it alone).

## Checked and left

- `motion` is in a chunk every page loads, because the shell's providers use `MotionConfig` so every animation
  respects reduced motion. Moving it out would mean wrapping each page; not worth it at these timings. No Animate UI
  component is imported by the shell.
