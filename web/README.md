# MergeDuty dashboard

Next.js (App Router, static export), TypeScript strict, Tailwind v4, shadcn/ui, TanStack Query, Recharts, dnd-kit,
cmdk. Screens follow `docs/DASHBOARD.md`; colours live only in `src/styles/theme.css`.

- `make dev` (repo root) runs the API on :8000 and this app on :3000.
- `make api` regenerates `src/lib/api-types.ts` from FastAPI's OpenAPI. Never edit that file by hand.
- No auth or business logic here: the API checks roles and computes every fact. The role switcher in the top bar
  sets the dev sign-in headers (Okta later).
- `pnpm build` writes `out/`, which FastAPI serves at http://localhost:8000.
