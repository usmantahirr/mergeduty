// `make words`: counts the words in <main> per screen against the text-audit targets (docs/TEXT-AUDIT-2026-12-08.md),
// so the counts can't creep back. Needs `make dev` running; uses the installed Chrome through playwright-core.
// Measured like the audit: 1440×900, signed in as Max (manager), light theme, nothing expanded.
import { chromium } from "playwright-core";

const BASE = process.env.WORDS_BASE ?? "http://localhost:3000";
const CHROME = process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
export const TARGETS = {
  "/": 150,
  "/insights": 200,
  "/insights?tab=team": 250, // was /team; the Manage side nav and top nav are navigation, not counted
  "/manage/connections": 180,
  "/manage/templates": 240, // was 220; Research 8 Dec asked for "when" lines that read as phrases ("When a plan is read")
  "/rotation": 180,
  "/mr?id=messaging-919": 160,
  "/manage/people": 140,
  "/manage/hours": 90, // was /settings at 70; the timeline row moved here from Advanced (14 Dec)
};

const browser = await chromium.launch({ executablePath: CHROME, headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce" });
await ctx.addInitScript(() => {
  localStorage.setItem("theme", "light");
  localStorage.setItem("mergeduty.session", JSON.stringify({ role: "manager", person: "max" }));
});
const page = await ctx.newPage();
let over = 0;
for (const [path, target] of Object.entries(TARGETS)) {
  // Wait for the page, not for network silence: the Turbopack dev server can hold the favicon request open.
  await page.goto(BASE + path, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("main h1", { timeout: 20000 });
  await page.waitForTimeout(800);
  const words = await page.evaluate(() => {
    // Data is not page copy, so it is skipped: example output (the message previews) and the queue's MR rows.
    const main = document.querySelector("main")?.cloneNode(true);
    main?.querySelectorAll("[data-words-skip]").forEach((n) => n.remove());
    if (main) document.body.appendChild(main).setAttribute("style", "position:absolute;left:-99999px;width:1440px");
    const text = main ? main.innerText : "";
    main?.remove();
    return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  });
  const ok = words <= target;
  if (!ok) over++;
  console.log(`${path.padEnd(24)} ${String(words).padStart(4)} words (target ${target}) ${ok ? "ok" : "OVER"}`);
}
await browser.close();
process.exit(over ? 1 : 0);
