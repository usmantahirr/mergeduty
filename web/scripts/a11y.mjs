// `make a11y`: axe-core colour-contrast check of the running dashboard (design round 8 Dec, rule 7).
// Pages: Manage › Templates (also with Edit as code open), /, /mr, Manage › People and Delivery, /rotation, /mrs and Insights (both tabs), in light and dark. Needs `make dev` running. Uses an installed Chrome
// (CHROME_PATH, default the macOS location) through playwright-core, so no browser download is needed.
// Fails with the list of failing elements; prints counts only otherwise.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const BASE = process.env.A11Y_BASE ?? "http://localhost:3000";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// "#code" opens Templates' "Edit as code" (CodeMirror) before the check, so its theme is covered too.
const PAGES = ["/manage/templates", "/manage/templates#code", "/", "/mr?id=messaging-919", "/manage/people", "/manage/delivery", "/rotation", "/mrs", "/insights", "/insights?tab=team"];

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
let failures = 0;
for (const theme of ["light", "dark"]) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
  await ctx.addInitScript((t) => {
    localStorage.setItem("theme", t);
    localStorage.setItem("mergeduty.session", JSON.stringify({ role: "manager", person: "max" }));
  }, theme);
  const page = await ctx.newPage();
  for (const path of PAGES) {
    // Wait for the page, not for network silence: the Turbopack dev server can hold the favicon request open.
    await page.goto(BASE + path.replace("#code", ""), { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main h1", { timeout: 20000 });
    await page.waitForTimeout(800);
    if (path.endsWith("#code")) {
      await page.getByRole("button", { name: "Edit as code" }).click();
      await page.waitForSelector(".cm-content", { timeout: 20000 });
      await page.waitForTimeout(500);
    }
    await page.addScriptTag({ content: AXE });
    const result = await page.evaluate(async () => {
      const r = await axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } });
      return r.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")}: ${n.any[0]?.message ?? v.help}`));
    });
    failures += result.length;
    console.log(`${theme.padEnd(5)} ${path.padEnd(22)} ${result.length ? `${result.length} contrast problems` : "ok"}`);
    for (const line of result.slice(0, 12)) console.log(`      ${line}`);
  }
  await ctx.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
