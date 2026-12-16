// Read-only journeys on a fresh local demo. Start with make preview.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.env.A11Y_BASE ?? "http://127.0.0.1:8000";
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  headless: true,
});
const roles = [
  ["engineer", "dee", "mine"],
  ["engineer", "eli", "support"],
  ["engineer", "ada", "team"],
  ["engineer", "nia", "team"],
  ["engineer", "pia", "author"],
  ["manager", "max", null],
  ["admin", "max", "team"],
];
try {
  for (const width of [1440, 768, 390, 320]) for (const [role, person, tab] of roles) {
    const page = await browser.newPage({ viewport: { width, height: width === 320 ? 440 : 900 }, hasTouch: width < 768, reducedMotion: "reduce" });
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(session => localStorage.setItem("mergeduty.session", JSON.stringify(session)), { role, person });
    const config = await (await page.request.get(base + "/api/auth/config")).json();
    assert(config.mode === "dev" && config.demo, "Run against a fresh local demo");
    await page.goto(base + (role === "admin" ? "/?tab=team" : "/"));
    // DW-6. The workspace identifies the current context without adding a second navigation target.
    if (width === 1440) {
      const workspace = page.locator("header .dawn-workspace");
      await workspace.waitFor();
      assert(await workspace.evaluate(el => el.tabIndex === -1 && !el.closest("a, button, [role=link], [role=button]")));
      const main = page.getByRole("navigation", { name: "Main", exact: true });
      // The items follow the signed-in person, which loads after the header: wait for Today before counting.
      await main.getByRole("link", { name: "Today" }).waitFor();
      assert.equal(await main.locator('a[href="/rotation"]').count(), role === "admin" ? 0 : 1);
    }
    if (role === "manager") {
      await page.getByText("Needs your decision").waitFor();
      const decision = page.locator('[data-slot="dialog-content"]');
      await page.getByRole("button", { name: "Check ownership" }).click();
      await decision.getByText("Bo Okafor", { exact: true }).waitFor();
      await decision.getByText("Fay Haddad", { exact: true }).waitFor();
      await decision.getByText(/GitLab reviewers won’t change/).waitFor();
      assert.equal(await decision.getByRole("link", { name: /Inspect request/ }).getAttribute("href"), "?mr=storage-301");
      await decision.getByRole("button", { name: "Cancel" }).click();
      await decision.waitFor({ state: "hidden" });
      const availability = page.getByRole("button", { name: "Check availability" });
      await availability.click();
      assert(await decision.getByRole("button", { name: "Confirm shifts" }).isDisabled());
      const check = decision.getByRole("checkbox", { name: /Hal Jensen, Thu 10 Dec, Backup/ });
      await check.click();
      await decision.getByText(/2 shifts stay pending/).waitFor();
      assert(await decision.getByRole("button", { name: "Confirm 1 shift" }).isEnabled());
      await page.keyboard.press("Escape");
      await decision.waitFor({ state: "hidden" });
      await availability.click();
      await check.waitFor();
      assert(!(await check.isChecked()), "Cancelled selections must not be retained");
      await decision.getByRole("button", { name: "Cancel" }).click();
      await decision.waitFor({ state: "hidden" });
      await page.goto(base + "/manage/setup");
      await page.getByRole("link", { name: "Check calendars" }).click();
      await page.waitForURL("**/manage/connections");
      await page.goto(base + "/manage/people");
      await page.getByLabel("Search people").fill("Dee");
      await page.getByRole("button", { name: /^Dee Tanaka/ }).first().click(); // not the "Move Dee Tanaka" drag handle
      const sheet = page.locator('[data-slot="sheet-content"]');
      await sheet.getByText(/On duty today · 7 open MRs/).waitFor();
      await sheet.getByRole("button", { name: "Hand over today" }).click();
      const modal = page.locator('[data-slot="dialog-content"]');
      // The preview shows both pairs as a before/after table (Dee → Eli on duty, Eli → Fay backup).
      await modal.getByText("Reviews moving · 7").waitFor();
      await modal.getByText("Fay", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await modal.waitFor({state: "hidden"});
      await sheet.getByRole("button", { name: "Remove from the pool" }).click();
      let removals = 0;
      await page.route("**/api/people/dee/remove-from-pool", route => {
        if (route.request().postDataJSON().preview) return route.continue();
        removals++;
        return route.fulfill({ status: 409, json: { detail: "Removal intercepted" } });
      });
      const hold = modal.getByRole("button", { name: /Hold to remove/ });
      await hold.waitFor();
      await page.waitForFunction(() => document.querySelector('[data-slot="dialog-footer"] button:last-child:enabled'));
      await hold.focus();
      await page.keyboard.down("Space");
      await page.keyboard.up("Space");
      if (width < 768) await hold.tap();
      await page.waitForTimeout(1000);
      assert.equal(removals, 0, "A short press must not confirm removal");
      assert(await hold.isVisible());
      await hold.focus();
      await page.keyboard.down("Enter");
      await modal.getByText("Removal intercepted").waitFor();
      await page.keyboard.up("Enter");
      assert.equal(removals, 1, "Holding submits once");
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
      // T-1..T-4. Keep the editor mounted while switching panes or hiding navigation.
      await page.goto(base + "/manage/templates");
      const editor = page.getByRole("region", { name: /Morning message to the on-duty reviewer/ });
      await editor.waitFor();
      const preview = page.locator('aside[aria-label="Preview"]');
      const draft = editor.getByRole("group", { name: "Delivery channels" }).getByRole("button", { name: "Email" });
      await draft.click();
      assert.equal(await draft.getAttribute("aria-pressed"), "false");
      if (width >= 1280) {
        const previous = await editor.boundingBox();
        await page.getByRole("button", { name: "Hide list" }).click();
        assert((await editor.boundingBox()).width > previous.width);
        await page.getByRole("button", { name: "Show list" }).click();
        assert(await preview.isVisible());
      } else {
        await page.getByRole("button", { name: "Switch template" }).click();
        await page.getByRole("dialog", { name: "Choose a template" }).getByText("New MR assigned").waitFor();
        await page.keyboard.press("Escape");
        if (width < 960) {
          const panes = page.getByRole("group", { name: "Template view" });
          await panes.getByRole("button", { name: "Preview" }).click();
          await preview.waitFor();
          await panes.getByRole("button", { name: "Edit message" }).click();
        }
      }
      assert.equal(await draft.getAttribute("aria-pressed"), "false");
      await editor.getByRole("button", { name: "Discard", exact: true }).click();
      await page.getByRole("button", { name: "Manage sections" }).click();
      await page.getByRole("navigation", { name: "Manage sections", exact: true }).getByRole("link", { name: "Delivery" }).waitFor();
      await page.keyboard.press("Escape");
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "Template workspace overflow");

      // D-7 / PX-3. One escalation summary, inset file history and expandable checks.
      await page.goto(base + "/mrs?mr=network-624");
      await sheet.getByRole("heading", { name: "File history" }).waitFor();
      await sheet.getByText(/Dee is following up/).waitFor();
      assert.equal(await sheet.getByText(/Escalation open/).count(), 0);
      assert(await sheet.locator('section[aria-label="Previous changes"]').evaluate(section => {
        const left = section.getBoundingClientRect().left;
        return section.querySelector("h2").getBoundingClientRect().left - left >= 15;
      }));
      await sheet.getByText(/Other contributors/).click();
      await sheet.getByRole("button", { name: /Change management/ }).click();
      await sheet.getByText(/ticked/).waitFor();
      assert(await sheet.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "MR drawer overflow");

      // DW-21. The selected date retains its blue backup badge. Status markers cannot move a role.
      await page.goto(base + "/rotation?date=2026-12-09&period=week");
      await page.getByRole("button", { name: "Timeline", exact: true }).click();
      const calendar = page.getByRole("grid", { name: "Duty by person and day" });
      await calendar.locator('[role="columnheader"][data-selected=true]').getByText("9", { exact: true }).waitFor();
      assert(await calendar.locator('[aria-selected=true] [data-duty=secondary]').evaluate(badge =>
        getComputedStyle(badge).backgroundColor !== getComputedStyle(badge.closest("button")).backgroundColor));
      assert(await calendar.locator("button [data-duty]").evaluateAll(badges => badges.length === 10 && badges.every(badge => {
        const rect = badge.getBoundingClientRect();
        const cell = badge.closest("button").getBoundingClientRect();
        return Math.abs(rect.left + rect.width / 2 - cell.left - cell.width / 2) <= 1;
      })));
      await page.goto(base + "/rotation");
      await page.getByRole("button", { name: "2 weeks", exact: true }).click();
      await page.getByText("10 of 10 days assigned").waitFor();
      await page.getByRole("button", { name: "Week", exact: true }).click();
      await page.getByRole("button", { name: "List", exact: true }).click();
      await page.locator(".dawn-days").getByText("Mon 7 Dec", { exact: true }).click();
      const planner = width < 1024 ? sheet : page.locator("main aside");
      await planner.getByRole("button", { name: "Move or swap shifts" }).click();
      await planner.getByLabel("Exchange", { exact: false }).selectOption("swap");
      await planner.getByLabel(/Date · on duty/).selectOption("2026-12-08");
      await planner.getByRole("button", { name: "Review exchange" }).click();
      await modal.getByText(/7 of 8/).waitFor();
      await modal.getByText(/Undeclared deletion/).first().waitFor(); // risk line and transfer line
      await modal.getByRole("checkbox").click();
      await modal.getByText(/75 dates change/).waitFor();
      await modal.getByRole("checkbox").click();
      await modal.getByRole("button", { name: "Add to draft" }).click();
      await modal.waitFor({state: "hidden"});
      await page.getByRole("button", { name: "Review draft" }).click();
      await modal.getByText(/7 of 8/).waitFor();
      await modal.getByRole("button", { name: "Cancel" }).click();
      await page.getByRole("button", { name: "Discard", exact: true }).click();
      for (const [label, date] of [["Fri 11 Dec", "2026-12-11"], ["Mon 7 Dec", "2026-12-07"]]) {
        await page.locator(".dawn-days").getByText(label, { exact: true }).click();
        const panel = width < 1024 ? sheet : page.locator("main aside");
        const trigger = panel.getByRole("button", { name: "Mark someone out" });
        await trigger.click();
        assert.equal(await modal.getByLabel("From").inputValue(), date);
        assert.equal(await modal.getByLabel("To", { exact: true }).inputValue(), date);
        await modal.getByText("Choose a person").click();
        await page.getByRole("option", {name: /Dee Tanaka/}).click();
        await modal.getByText(new RegExp("Dee is out " + label)).waitFor();
        await page.keyboard.press("Escape");
        await modal.waitFor({state: "hidden"});
        assert(await trigger.isVisible());
        // Focus returns to the trigger once the dialog has finished closing; only then does Escape reach the sheet.
        await trigger.evaluate(el => new Promise(done => {
          const check = () => document.activeElement === el ? done() : requestAnimationFrame(check);
          check();
        }));
        if (width < 1024) {
          // DW-23. Escape closes the day sheet; opening it must not focus the "?" whose tooltip would take Escape.
          await page.keyboard.press("Escape");
          await sheet.waitFor({state: "hidden", timeout: 3000});
          await page.locator(".dawn-days").getByText(label, { exact: true }).click();
          assert.notEqual(await page.evaluate(() => document.activeElement?.getAttribute("aria-label")), "What is this?");
          await page.keyboard.press("Escape");
          await sheet.waitFor({state: "hidden", timeout: 3000});
        }
      }
    } else if (person === "pia") {
      await page.getByRole("heading", { name: "Your updates · 1" }).waitFor();
      await page.getByRole("link", { name: /Update in GitLab/ }).waitFor();
      assert.equal(await page.locator(".dawn-empty").count(), 0);
    } else {
      await page.locator("#focus-messaging-919").waitFor();
      if (role === "engineer") {
        assert.equal(await page.locator('[aria-label="Queue scope"] [aria-current]').getAttribute("href"), "?tab=" + tab);
      }
      assert.equal(await page.locator(".dawn-feature").count(), tab === "team" ? 0 : 1);
      await page.locator("#focus-messaging-920").click();
      const drawer = page.getByRole("dialog");
      await drawer.getByText(/GitLab approvals/).waitFor();
      assert.equal(await drawer.getByLabel("Pass on to").count(), person === "dee" ? 1 : 0);
      assert(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "Drawer overflow");
      await drawer.getByLabel("Close (Esc)").click();
      await drawer.waitFor({state: "hidden"});
    }
    if (person === "dee" || person === "eli") {
      if (person === "dee") {
        await page.getByRole("button", { name: "Hand over", exact: true }).click();
        const handover = page.getByRole("dialog");
        await handover.getByText("Reviews moving · 7").waitFor();
        assert.equal(await handover.getByText(/outside your selection/).count(), 0);
        await page.keyboard.press("Escape");
        await handover.waitFor({ state: "hidden" });
      }
      await page.goto(base + "/?mr=messaging-918&action=escalate");
      const modal = page.locator('[data-slot="dialog-content"]');
      await modal.getByText(person === "dee" ? /Eli Novak follows up/ : /Dee Tanaka follows up/).waitFor();
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
      const drawer = page.locator('[data-slot="sheet-content"]');
      await drawer.getByRole("link", { name: /Open !908 by Lou/ }).waitFor();
      assert(await drawer.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "History overflow");
    }
    if (role === "manager") {
      await page.goto(base + "/insights?period=1w&repo=messaging");
      await page.getByText(/Weekly activity ·/).click();
      const decisions = page.getByRole("button", { name: /^First decisions ·/ });
      await decisions.click();
      const modal = page.locator('[data-slot="dialog-content"]');
      await modal.getByText(/First decision date/).waitFor();
      assert(await modal.evaluate(el => el.scrollWidth <= el.clientWidth + 1), "Weekly evidence overflow");
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
      assert(new URL(page.url()).searchParams.get("repo") === "messaging");
      await page.getByRole("link", { name: "Team & capacity" }).click();
      await page.getByRole("heading", { name: "Reviewer capacity" }).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("repo"), "messaging");
      await page.goto(base + "/insights?period=4w&tab=risk");
      await page.getByText(/14 of 89 MRs/).click();
      assert.equal(await modal.getByRole("link").count(), 14);
      await page.keyboard.press("Escape");
      await page.goto(base + "/insights?period=1w");
      await page.getByRole("button", { name: /Waiting for first review/ }).click();
      await modal.getByText(/Follow-up by Dee/).waitFor();
      const oldest = modal.getByRole("link").first();
      assert.match(await oldest.innerText(), /!906/);
      await oldest.click();
      await page.waitForURL(url => url.searchParams.get("mr") === "messaging-906");
      await page.goBack();
      await oldest.waitFor();
      assert.equal(new URL(page.url()).searchParams.get("period"), "1w");
      await page.keyboard.press("Escape");
    }
    if (person === "dee") {
      await page.goto(base + "/insights?period=1w");
      await page.getByRole("button", { name: /My responsibilities · 6/ }).click();
      const evidence = page.locator('[data-slot="dialog-content"]');
      await evidence.getByText(/Follow-up by Dee/).waitFor();
      assert.equal(await evidence.getByRole("link").count(), 6);
      await page.keyboard.press("Escape");
      await page.getByRole("link", { name: "Bottlenecks" }).click();
      await page.getByRole("checkbox", { name: "Authored by me" }).check();
      assert.equal(await page.getByRole("link", { name: "Team & capacity" }).count(), 0);
    }
    if (person === "ada") {
      await page.goto(base + "/rotation");
      await page.getByRole("button", { name: /My next shift/ }).click();
      await page.waitForURL(url => url.searchParams.get("date") === "2026-12-14");
      await page.goto(base + "/mrs");
      await page.getByRole("button", { name: "Needs attention", exact: true }).click();
      await page.waitForURL(/group=attention/);
      await page.getByText(/matching your filters/).waitFor();
      await page.getByText("Add alert topic for partners", { exact: true }).filter({ visible: true }).first().click();
      const drawer = page.locator('[data-slot="sheet-content"]');
      await drawer.getByText("3 checks passed").waitFor();
      await drawer.getByText("Awaiting approval", { exact: true }).waitFor();
      const request = drawer.getByRole("button", { name: "Request information" });
      await request.click();
      const modal = page.locator('[data-slot="dialog-content"]');
      await modal.getByText(/Confirm the destroy/).waitFor();
      const post = modal.getByRole("button", { name: "Post comment" });
      const note = modal.getByRole("textbox");
      let attempts = 0;
      await page.route("**/api/mrs/messaging-919/request-info", async route => {
        const payload = route.request().postDataJSON();
        if (payload.preview) {
          if (payload.note === "Slow") await new Promise(resolve => setTimeout(resolve, 600));
          return route.continue();
        }
        attempts++;
        return route.fulfill({ status: 409, json: { detail: "Refresh this proposal" } });
      });
      await note.fill("Slow");
      await page.waitForTimeout(220);
      assert(await post.isDisabled());
      await note.fill("Check dependencies");
      await modal.getByText(/Check dependencies/).last().waitFor();
      await page.waitForTimeout(700);
      assert((await modal.locator("li").first().innerText()).includes("Check dependencies"));
      await post.evaluate(el => { el.click(); el.click(); });
      await modal.getByRole("alert").waitFor();
      assert.equal(attempts, 1);
      await modal.getByRole("button", { name: "Refresh preview" }).click();
      await modal.getByText(/Confirm the destroy/).waitFor();
      await page.keyboard.press("Escape");
      await modal.waitFor({state: "hidden"});
      await page.waitForFunction(() => document.activeElement?.textContent === "Request information");
      await page.keyboard.press("Escape");
      await drawer.waitFor({state: "hidden"});
      assert(page.url().includes("group=attention") && !page.url().includes("mr="));
      await page.waitForFunction(() => document.activeElement?.textContent?.includes("Add alert topic for partners"));
      await page.goBack();
      assert(!new URL(page.url()).searchParams.has("mr"));
    }
    assert.deepEqual(errors, []);
    console.log("ok", width, role, person);
    await page.close();
  }
} finally {
  await browser.close();
}
