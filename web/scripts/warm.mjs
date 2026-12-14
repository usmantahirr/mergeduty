// `make dev-warm` (dev only, performance pass 8 Dec): once the dashboard answers, request every route once so the
// first click in the browser isn't a compile. Production is a static export and needs none of this.
const BASE = process.env.WARM_BASE ?? "http://localhost:3000";
const ROUTES = ["/", "/my-duty", "/rotation", "/mrs", "/insights", "/manage/people", "/manage/managers", "/manage/repositories", "/manage/owners", "/manage/templates", "/manage/delivery", "/manage/chat", "/manage/fields", "/manage/areas", "/manage/protected", "/manage/teams", "/manage/connections", "/manage/hours", "/manage/audit", "/manage/setup", "/profile", "/mr", "/demo"];

for (let i = 0; i < 120; i++) {
  try {
    await fetch(BASE + "/");
    break;
  } catch {
    await new Promise((r) => setTimeout(r, 1000));
  }
}
const t0 = Date.now();
for (const r of ROUTES) {
  const t = Date.now();
  try {
    await fetch(BASE + r);
  } catch {
    // a route that fails to compile shows its error when opened
  }
  console.log(`dev-warm ${r.padEnd(13)} ${Date.now() - t} ms`);
}
console.log(`dev-warm: ${ROUTES.length} routes ready in ${Math.round((Date.now() - t0) / 100) / 10} s`);
