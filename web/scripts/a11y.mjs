// `make a11y`: axe-core colour-contrast check of the running dashboard (design round 8 Dec, rule 7).
// DW-19. Check each dashboard screen in both themes with an installed Chrome.
// Fails with the list of failing elements; prints counts only otherwise.
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { chromium } from "playwright-core";

const require = createRequire(import.meta.url);
const AXE = readFileSync(require.resolve("axe-core/axe.min.js"), "utf8");
const BASE = process.env.A11Y_BASE ?? "http://localhost:3000";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
// "#code" opens Templates' "Edit as code" (CodeMirror) before the check, so its theme is covered too.
const PAGES = [
  "/", "/sign-in", "/invite", "/rotation", "/mrs", "/mr?id=messaging-919",
  "/insights", "/insights?tab=team", "/insights?tab=bottlenecks", "/insights?tab=risk", "/demo",
  ...["setup", "templates", "templates#code", "people", "delivery", "areas", "audit", "chat",
    "connections", "fields", "hours", "managers", "owners", "protected", "repositories", "teams"]
    .map(path => "/manage/" + path),
];

const scenarios = [
  { role: "manager", person: "max", paths: [...PAGES, "/insights?period=1w#weekly", "/mrs?mr=network-624", "/rotation?date=2026-12-09&period=week", "/#ownership", "/#availability", "/rotation?period=quarter", "/rotation#exchange", "/mrs?mr=messaging-919#request", "/manage/people#person", "/rotation#absence"] },
  { role: "engineer", person: "dee", paths: ["/", "/insights", "/insights?tab=risk", "/my-duty", "/profile", "/slack", "/mr?id=storage-301", "/mr?id=messaging-918", "/?action=handover"] },
  { role: "engineer", person: "pia", paths: ["/"] },
  { role: "engineer", person: "eli", paths: ["/?mr=messaging-918&action=escalate"] },
  { role: "admin", person: "max", paths: ["/manage/managers"] },
];
const browser = await chromium.launch({ executablePath: CHROME, headless: true });
let failures = 0;
const windows = [[1440,900], [1280,720], [1120,650], [1024,640], [960,620], [800,600], [768,540], [640,480], [390,900], [320,900]];
for (const theme of ["light", "dark"]) for (const [width, height] of windows) for (const { role, person, paths } of scenarios) {
  const ctx = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  await ctx.addInitScript(({ theme, session }) => {
    localStorage.setItem("theme", theme);
    localStorage.setItem("mergeduty.session", JSON.stringify(session));
  }, { theme, session: { role, person } });
  const page = await ctx.newPage();
  for (const path of paths) {
    // Wait for the page, not for network silence: the Turbopack dev server can hold the favicon request open.
    if (path.endsWith("#person")) {
      await page.route("**/api/people", async route => {
        const response = await route.fetch();
        const json = await response.json();
        const dee = json.pool.find(row => row.person.id === "dee");
        dee.person.display_name = "Dee Tanaka · Alexandra van der Meer-Ramachandran";
        await route.fulfill({ response, json });
      });
    }
    await page.goto(BASE + path.split("#")[0], { waitUntil: "domcontentloaded" });
    await page.waitForSelector("main h1", { timeout: 20000 });
    await page.waitForTimeout(800);
    if (path.endsWith("#ownership") || path.endsWith("#availability")) {
      const shifts = path.endsWith("#availability");
      await page.getByRole("button", { name: shifts ? "Check availability" : "Check ownership" }).click();
      const dialog = page.locator('[data-slot="dialog-content"]');
      if (shifts) await dialog.getByRole("checkbox").first().click();
      await dialog.getByText("No notifications will be sent.").waitFor();
    }
    if (path.endsWith("#weekly")) await page.getByText(/Weekly activity ·/).click();
    if (path.endsWith("#code")) {
      await page.getByRole("button", { name: "Edit as code" }).click();
      await page.waitForSelector(".cm-content", { timeout: 20000 });
      await page.waitForTimeout(500);
    }
    if (path.endsWith("#request")) {
      await page.locator('[data-slot="sheet-content"]').getByRole("button", {name: "Request information"}).click();
      await page.getByText(/Confirm the destroy/).waitFor();
    }
    if (path.endsWith("#person")) {
      await page.getByRole("button", { name: /^Dee Tanaka/ }).first().click(); // not the "Move Dee Tanaka" drag handle
      await page.locator('[data-slot="sheet-content"]').getByText(/7 open MRs/).waitFor();
    }
    if (path.endsWith("#exchange")) {
      await page.getByRole("button", { name: "List", exact: true }).click();
      await page.locator(".dawn-days").getByText("Mon 7 Dec", { exact: true }).click();
      await page.getByRole("button", { name: "Move or swap shifts" }).click();
      await page.getByLabel(/Date · on duty/).selectOption("2026-12-08");
      await page.getByRole("button", { name: "Review exchange" }).click();
      await page.getByText(/7 of 8/).waitFor();
    }
    if (path.endsWith("#absence")) {
      await page.getByRole("button", { name: "Mark someone out" }).first().click();
      await page.getByLabel("From", {exact: true}).waitFor();
    }
    if (path.includes("#") && width === 768) {
      // Text enlargement complements the 320px reflow check. Real mobile keyboards still need a device.
      await page.addStyleTag({ content: "html { font-size: 200% }" });
    }
    await page.addScriptTag({ content: AXE });
    const result = await page.evaluate(async () => {
      const r = await axe.run(document, { runOnly: { type: "rule", values: ["color-contrast"] } });
      return r.violations.flatMap((v) => v.nodes.map((n) => `${n.target.join(" ")}: ${n.any[0]?.message ?? v.help}`));
    });
    const titles = await page.locator("main h1:visible").allTextContents();
    if (titles.length !== 1) result.push("Expected one visible page title");
    const sections = await page.locator("main h2:visible").allTextContents();
    if (sections.some(t => t.trim() === titles[0]?.trim())) result.push("Repeated title " + titles[0]);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    if (overflow > 1) result.push("Page overflows horizontally by " + overflow + "px");
    const layers = await page.locator('[data-slot="dialog-content"],[data-slot="sheet-content"]').evaluateAll(nodes =>
      nodes.filter(node => node.scrollWidth > node.clientWidth + 1 || node.getBoundingClientRect().height > innerHeight + 1)
        .map(n => n.dataset.slot + " exceeds viewport"));
    result.push(...layers);
    failures += result.length;
    console.log(`${width}x${height} ${theme.padEnd(5)} ${role.padEnd(8)} ${path.padEnd(22)} ${result.length ? `${result.length} problems` : "ok"}`);
    for (const line of result.slice(0, 12)) console.log(`      ${line}`);
  }
  await ctx.close();
}
await browser.close();
process.exit(failures ? 1 : 0);
