// DW-6, DW-10, DW-18, DW-19, DW-21, T-1..4. Local demo only. No saves, delivery or telemetry.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.env.A11Y_BASE ?? "http://127.0.0.1:8000";
assert(["localhost", "127.0.0.1", "[::1]"].includes(new URL(base).hostname), "Use a local demo");
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
});
try {
  const page = await browser.newPage({ viewport: { width: 1366, height: 768 }, reducedMotion: "reduce" });
  const errors = [];
  page.on("pageerror", e => errors.push(e.message));
  const config = await (await page.request.get(base + "/api/auth/config")).json();
  assert(config.demo && config.mode === "dev", "Run against a fresh local demo");
  await page.addInitScript(() => localStorage.setItem("mergeduty.session", JSON.stringify({role:"manager", person:"max"})));
  const main = page.getByRole("navigation", { name: "Main", exact: true });
  const resize = async (width, height) => {
    await page.setViewportSize({ width, height });
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));
    const issues = await page.evaluate(() => {
      const bad = [];
      if (document.documentElement.scrollWidth > innerWidth + 1) bad.push("document");
      for (const el of document.querySelectorAll('.dawn-nav, [data-slot="dialog-content"], [data-slot="sheet-content"], [data-slot="popover-content"]')) {
        const r = el.getBoundingClientRect();
        if (r.width && (el.scrollWidth > el.clientWidth + 1 || r.left < -1 || r.right > innerWidth + 1 || r.height > innerHeight + 1)) bad.push(el.dataset.slot || "header");
      }
      return bad;
    });
    assert.deepEqual(issues, [], page.url() + " at " + width + "x" + height + ": " + issues);
  };
  await page.goto(base + "/");
  await page.getByText("Needs your decision").waitFor();
  for (const width of [1440,1370,1369,1280,1241,1240,1080,1079,1024,1023,960,840,800,799,720,640]) {
    await resize(width, 640);
    assert.equal(await main.isVisible(), width >= 800);
    assert.equal(await page.getByRole("button", {name:"Open menu"}).isVisible(), width < 800);
  }
  await resize(1280, 720);
  // Local click-to-content timings include rendering and data, with no external collector.
  const calls = [];
  page.on("request", r => {
    const url = new URL(r.url());
    if (url.pathname === "/api/rotation/days") calls.push(url.search);
  });
  for (const pass of ["first", "repeat"]) {
    for (const [label, ready] of [
      ["Rotation", page.getByRole("group", {name:"Planning period"})],
      ["All MRs", page.getByRole("table", {name:"All merge requests"})],
      ["Today", page.getByText("Needs your decision")],
    ]) {
      const link = main.getByRole("link", {name:label, exact:true});
      await link.hover();
      const start = performance.now();
      await link.click();
      await ready.waitFor();
      console.log(pass, label, Math.round(performance.now()-start), "ms");
    }
  }
  assert(calls.length && calls.every(q => q.includes("start=") && q.includes("end=")), "Unused calendar prefetch");

  await page.goto(base + "/rotation?date=2026-12-07&period=week");
  await page.getByRole("button", {name:"Move or swap shifts"}).click();
  const target = page.getByLabel(/Date · on duty/);
  await target.selectOption("2026-12-08");
  for (const width of [1024, 1023, 840, 1100]) {
    await resize(width, 600);
    await target.waitFor();
    assert.equal(await target.inputValue(), "2026-12-08");
  }
  await page.goto(base + "/manage/people");
  await page.getByRole("heading", {name:"People and pool"}).waitFor();
  await resize(1119, 560);
  await page.getByRole("button", {name:"Manage sections"}).click();
  await page.getByRole("navigation", {name:"Manage sections", exact:true}).getByRole("link", {name:"Audit log"}).focus();
  await page.keyboard.press("Escape");
  await resize(1120, 560);
  assert(await page.getByRole("navigation", {name:"Manage", exact:true}).isVisible());
  await page.goto(base + "/manage/templates");
  const editor = page.getByRole("region", {name:/Morning message to the on-duty reviewer/});
  const email = editor.getByRole("group", {name:"Delivery channels"}).getByRole("button", {name:"Email"});
  const preview = page.locator('aside[aria-label="Preview"]');
  const send = editor.getByRole("button", {name:"Send a test"});
  await preview.getByText("Ready to send", {exact:true}).waitFor();
  await page.route("**/api/templates/*/check", async route => {
    await route.fulfill({ status: 503, json: {detail:"Simulated check failure"} });
  }, { times: 1 });
  await email.click();
  const save = editor.getByRole("button", {name:"Save", exact:true});
  assert(await save.isDisabled());
  assert(await send.isDisabled());
  const retry = editor.getByRole("button", {name:"Retry", exact:true});
  await retry.waitFor();
  assert(await save.isDisabled());
  assert.equal(await preview.getByText("Ready to send", {exact:true}).count(), 0);
  await retry.click();
  await preview.getByText("Ready to send", {exact:true}).waitFor();
  assert(await save.isEnabled());
  for (const [w,h] of [[1280,800],[1279,720],[1024,700],[960,699],[959,600],[720,480],[1024,768],[1440,900]]) {
    await resize(w,h);
    assert.equal(await preview.isVisible(), w >= 960);
    assert.equal(await page.locator("#template-library").isVisible(), w >= 1280);
    assert.equal(await email.getAttribute("aria-pressed"), "false");
    assert((await editor.getByRole("button",{name:"Insert a field"}).boundingBox()).height > 0);
    await editor.getByRole("button", {name:"Discard",exact:true}).scrollIntoViewIfNeeded();
  }
  await editor.getByRole("button", {name:"Discard",exact:true}).click();
  await page.goto(base + "/mrs");
  const table = page.getByRole("table", {name:"All merge requests"});
  await table.waitFor();
  for (const w of [1280, 1024, 960, 800, 768]) {
    await resize(w, 600);
    const free = await table.evaluate(t => t.parentElement.clientWidth - Array.from(t.querySelectorAll("th"))
      .filter(el => getComputedStyle(el).position === "sticky").reduce((n, el) => n + el.offsetWidth, 0));
    assert(free >= 350, "Pinned columns leave too little room at " + w);
  }
  const row = table.locator("tbody tr").first();
  const request = await row.getAttribute("data-request");
  assert(request);
  await row.focus();
  await page.keyboard.press("Enter");
  const drawer = page.locator('[data-slot="sheet-content"]');
  await drawer.getByText(/^GitLab approvals ·/).waitFor();
  await resize(720, 480);
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await page.keyboard.press("Escape");
  await drawer.waitFor({state:"hidden"});
  await page.waitForURL(base + "/mrs");
  await page.waitForFunction(id => document.activeElement?.dataset.request === id, request);
  assert.deepEqual(errors, []);
  console.log("Laptop checks passed");
} finally {
  await browser.close();
}
