import { expect, test, type Locator, type Page } from "@playwright/test";
import { expectNoHorizontalScroll, isMobile, signInToBusiness } from "./helpers";

function mondayOf(d: Date) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}
function addDays(key: string, n: number) {
  const d = new Date(`${key}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

async function openSchedule(page: Page, base: string, query = "") {
  await page.goto(`${base}/schedule${query}`);
  await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
}

test.describe("Phase 4 — scheduling", () => {
  test("owner assigns a 17-year-old to the Bar: the warning shows at assignment, on the shift and at publish", async ({ page }, info) => {
    const base = await signInToBusiness(page, "owner@maple.example.com");
    const week = addDays(mondayOf(new Date()), 14 + (info.project.name === "mobile" ? 0 : 7));
    await openSchedule(page, base, `?week=${week}&loc=all`);
    await expectNoHorizontalScroll(page);

    await page.getByRole("button", { name: "Add shift", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByLabel("Date").fill(addDays(week, 2));
    await dialog.getByLabel("Start").fill("18:00");
    await dialog.getByLabel("End", { exact: true }).fill("23:00");
    // "All locations" is selected, so location has no default (§5.2).
    await expect(dialog.getByLabel("Location")).toHaveValue("");
    await dialog.getByLabel("Location").selectOption({ label: "King St" });
    await dialog.getByLabel("Position").selectOption({ label: "Bar" });
    await dialog.getByLabel("Employee").selectOption({ label: "Liam Host" });
    await expect(dialog.getByTestId("editor-warnings")).toContainText("Below the minimum age for this position (17; needs 18)");
    await dialog.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText("Shift created.")).toBeVisible();

    if (isMobile(page)) {
      const list = page.getByTestId("schedule-day-list");
      await list.getByRole("tab").nth(2).click();
      await expect(list.getByTestId("shift-warnings").first()).toContainText("Below the minimum age");
      await expect(list).toContainText("King St"); // location label per row with All locations
    } else {
      const grid = page.getByTestId("schedule-grid");
      await expect(grid.getByRole("row", { name: /Liam Host/ }).getByTestId("shift-warnings")).toContainText("Below the minimum age");
    }

    // Scheduled wages are labelled as such — never "labour cost".
    await expect(page.getByTestId("scheduled-wages")).toContainText("Scheduled wages");
    await expect(page.getByText(/labour cost/i)).toHaveCount(0);

    await page.getByRole("button", { name: /^Publish \d+ shift/ }).click();
    const pub = page.getByRole("dialog");
    await expect(pub.getByTestId("publish-warnings")).toContainText("Liam Host");
    await expect(pub.getByTestId("publish-warnings")).toContainText("Below the minimum age");
    await pub.getByRole("button", { name: "Publish", exact: true }).click();
    await expect(page.getByText("Schedule published.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Published" })).toBeDisabled();

    // Still warned after publishing: the warning persists until resolved (§5.1).
    await page.goto(base);
    await expect(page.getByTestId("dashboard-schedule-warnings")).toContainText("Liam Host");
  });

  test("the schedule shows statutory holidays before you build", async ({ page }) => {
    const base = await signInToBusiness(page, "manager@maple.example.com");
    await openSchedule(page, base, "?week=2026-10-12");
    if (isMobile(page)) {
      await expect(page.getByTestId("schedule-day-list").getByTestId("holiday")).toContainText("Thanksgiving");
    } else {
      await expect(page.getByTestId("schedule-grid").getByTestId("holiday")).toContainText("Thanksgiving");
    }
  });

  test("a manager with one location sees no switcher; the owner can switch to All locations", async ({ page }) => {
    let base = await signInToBusiness(page, "manager@maple.example.com");
    await openSchedule(page, base);
    await expect(page.getByLabel("Location", { exact: true })).toHaveCount(0);

    await page.context().clearCookies();
    base = await signInToBusiness(page, "owner@maple.example.com");
    await openSchedule(page, base, "?loc=");
    const sw = page.getByRole("combobox", { name: "Location" });
    await expect(sw).toBeVisible();
    await sw.selectOption({ label: "Queen St" });
    await expect(page).toHaveURL(/loc=/);
    await expect(sw).toHaveValue(/.+/);
    await expect(sw.locator("option:checked")).toHaveText("Queen St");
  });

  test("employees get My shifts, a read-only team schedule without wages, and a private calendar link", async ({ page, request }) => {
    const base = await signInToBusiness(page, "noah@maple.example.com");
    await page.goto(`${base}/schedule`);
    await expect(page.getByRole("heading", { name: "My shifts" })).toBeVisible();
    await expect(page.getByTestId("my-shifts").getByRole("listitem").first()).toContainText("Kitchen");
    await expectNoHorizontalScroll(page);

    await page.getByRole("button", { name: /Get calendar link|Create a new link/ }).click();
    const url = await page.getByTestId("feed-url").inputValue();
    expect(url).toMatch(/\/api\/calendar\/[\w-]+\.ics$/);
    const res = await request.get(new URL(url).pathname);
    expect(res.status()).toBe(200);
    const body = await res.text();
    expect(body).toContain("BEGIN:VCALENDAR");
    expect(body).toContain("Kitchen shift — Maple Bistro");

    await page.getByRole("link", { name: "Team schedule" }).click();
    await expect(page.getByRole("heading", { name: "Schedule", exact: true })).toBeVisible();
    await expect(page.getByTestId("scheduled-wages")).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Add shift", exact: true })).toHaveCount(0);
    // Coworkers' pages are for managers, so their names aren't links.
    await expect(page.getByTestId("schedule-grid").locator('a[href*="/people/"]')).toHaveCount(0);
    await expect(page.getByText("Draft", { exact: true })).toHaveCount(0);
  });

  test("copy from another week, then clear the week and undo", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop only: mutates shared seed data");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    const week = addDays(mondayOf(new Date()), 7 * 5);
    await openSchedule(page, base, `?week=${addDays(week, -7)}`);
    // Put one shift in the source week.
    await page.getByRole("button", { name: "Add shift", exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Date").fill(addDays(week, -6));
    await d.getByLabel("Employee").selectOption({ label: "Emma Server" });
    await d.getByRole("button", { name: "Create" }).click();
    await expect(page.getByText("Shift created.")).toBeVisible();
    await openSchedule(page, base, `?week=${week}`);
    await page.getByRole("button", { name: "Copy week" }).click();
    const pop = page.getByTestId("copy-week");
    await pop.getByRole("button", { name: "Last week" }).click();
    await expect(pop.getByTestId("copy-count")).toContainText(/Adds \d+ shifts? from the week of/);
    await pop.getByRole("button", { name: /^Add \d+ shifts?$/ }).click();
    await expect(page.getByText(/Copied \d+ shifts?\./)).toBeVisible();
    const emma = page.getByTestId("schedule-grid").getByRole("row", { name: /Emma Server/ });
    await expect(emma).toContainText("9 AM–5 PM");

    // Clear week asks first, then offers Undo.
    await page.getByRole("button", { name: "Clear week" }).click();
    const confirm = page.getByRole("dialog");
    await expect(confirm).toContainText("You can undo it straight after.");
    await confirm.getByRole("button", { name: /^Remove \d+ shifts?$/ }).click();
    await expect(emma).not.toContainText("9 AM–5 PM");
    await page.locator("[data-sonner-toast]").filter({ hasText: /Removed \d+ shifts?\./ }).getByRole("button", { name: "Undo" }).click();
    await expect(page.getByText("Undone.")).toBeVisible();
    await expect(emma).toContainText("9 AM–5 PM");
  });

  test("click a cell: suggested hours from availability, same hours on another day, save then the next day", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop grid only: mutates shared seed data");
    const base = await signInToBusiness(page, "owner@maple.example.com");
    const week = addDays(mondayOf(new Date()), 7 * 7);
    await openSchedule(page, base, `?week=${week}&loc=all`);
    const grid = page.getByTestId("schedule-grid");
    const liam = grid.getByRole("row", { name: /Liam Host/ });
    // Liam is only free 16:00–23:00 on weekdays: the empty cell says so.
    await expect(liam).toContainText("Only 4 PM–11 PM");

    await liam.getByRole("button", { name: /^Add shift for Liam Host on Mon/ }).click();
    const pop = page.getByTestId("quick-shift");
    await expect(pop).toContainText("Liam Host · Monday");
    await expect(pop.getByTestId("quick-availability")).toHaveText("Free 4 PM–11 PM");
    await expect(pop.getByTestId("quick-suggestions")).toContainText("4 PM–11 PM");
    await expect(pop.getByLabel("Start")).toHaveValue("4:00 PM");

    // Running past their hours warns, but never blocks.
    await pop.getByLabel("End").fill("23:30");
    await expect(pop.getByTestId("quick-warnings")).toContainText("Outside availability (4 PM–11 PM)");
    // Typed the quick way: "5p", and "10" staying in the evening as the field was.
    await pop.getByLabel("Start").fill("5p");
    await pop.getByLabel("End").fill("10");
    await pop.getByLabel("End").blur();
    await expect(pop.getByLabel("Start")).toHaveValue("5:00 PM");
    await expect(pop.getByLabel("End")).toHaveValue("10:00 PM");
    await expect(pop.getByTestId("quick-warnings")).toHaveCount(0);
    await expect(pop.getByTestId("quick-summary")).toContainText("5 h · Liam");

    await pop.getByRole("group", { name: "Same hours on" }).getByRole("button", { name: /^Wed/ }).click();
    await pop.getByRole("group", { name: "After saving, go to" }).getByRole("button", { name: /Next day/ }).click();
    await pop.getByRole("button", { name: "Save, then Tuesday" }).click();
    await expect(page.getByText("2 shifts saved.")).toBeVisible();
    // The popover moves on to Tuesday by itself.
    await expect(page.getByTestId("quick-shift")).toContainText("Liam Host · Tuesday");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("quick-shift")).toHaveCount(0);
    await expect(liam.getByTestId("shift-chip")).toHaveCount(2);
    await expect(liam).toContainText("5 PM–10 PM");

    // Clicking the shift opens it again, and Full details opens the full editor with the same values.
    await liam.getByTestId("shift-chip").first().click();
    await page.getByTestId("quick-shift").getByRole("button", { name: "Full details" }).click();
    const full = page.getByRole("dialog");
    await expect(full.getByLabel("Start")).toHaveValue("5:00 PM");
    await expect(full.getByTestId("person-panel")).toContainText(/10 h (of \d+ h )?this week/);
    await full.getByRole("button", { name: "Back to quick view" }).click();
    await expect(page.getByTestId("quick-shift")).toContainText("Liam Host · Monday");
  });

  test("the shift windows have the times on top and can be dragged out of the way", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "dragging is for larger screens");
    const base = await signInToBusiness(page, "owner@maple.example.com");
    await openSchedule(page, base, `?week=${addDays(mondayOf(new Date()), 7 * 8)}&loc=all`);

    /** Drags a window by its header and checks its top-left corner moved as far as the pointer. */
    async function drag(panel: Locator, dx: number, dy: number) {
      const handle = (await panel.getByTestId("drag-handle").boundingBox())!;
      const before = (await panel.boundingBox())!;
      // By the grip on the left: just after a save, the toast covers the middle of the header.
      const [x, y] = [handle.x + 20, handle.y + handle.height / 2];
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + dx / 2, y + dy / 2);
      await page.mouse.move(x + dx, y + dy);
      await page.mouse.up();
      await expect
        .poll(async () => {
          const after = (await panel.boundingBox())!;
          return [Math.round(after.x - before.x), Math.round(after.y - before.y)];
        })
        .toEqual([dx, dy]);
    }
    const top = async (l: Locator) => (await l.boundingBox())!.y;

    const liam = page.getByTestId("schedule-grid").getByRole("row", { name: /Liam Host/ });
    await liam.getByRole("button", { name: /^Add shift for Liam Host on Mon/ }).click();
    const pop = page.getByTestId("quick-shift");
    await expect(pop.getByLabel("Start")).toBeFocused();
    expect(await top(pop.getByLabel("Start"))).toBeLessThan(await top(pop.getByTestId("quick-suggestions")));
    await page.waitForTimeout(300); // the opening animation
    await drag(pop, 120, 40);
    // Typing carries on where it was.
    await expect(pop.getByLabel("Start")).toBeFocused();

    // It stays where it was put while moving on to the next day.
    const placed = (await pop.boundingBox())!;
    await pop.getByRole("group", { name: "After saving, go to" }).getByRole("button", { name: /Next day/ }).click();
    await pop.getByRole("button", { name: "Save, then Tuesday" }).click();
    await expect(pop).toContainText("Liam Host · Tuesday");
    await page.waitForTimeout(300);
    const next = (await pop.boundingBox())!;
    expect([Math.round(next.x), Math.round(next.y)]).toEqual([Math.round(placed.x), Math.round(placed.y)]);

    await pop.getByRole("button", { name: "Full details" }).click();
    const full = page.getByRole("dialog").filter({ hasText: "New shift" });
    expect(await top(full.getByLabel("Start"))).toBeLessThan(await top(full.getByLabel("Date")));
    await page.waitForTimeout(300);
    await drag(full, -100, 20);
    await full.getByRole("button", { name: "Cancel" }).click();
    await expect(full).toHaveCount(0);
  });

  test("an open shift: pick from who could work it, then undo a change, a move and a delete", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "desktop only: mutates shared seed data");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    const week = addDays(mondayOf(new Date()), 7 * 9);
    await openSchedule(page, base, `?week=${week}`);
    const grid = page.getByTestId("schedule-grid");
    const row = (name: RegExp) => grid.getByRole("row", { name });
    const undo = (message: string) => page.locator("[data-sonner-toast]").filter({ hasText: message }).getByRole("button", { name: "Undo" }).first().click();

    await row(/Open shifts/).getByRole("button", { name: /^Add shift for Open shifts on Tue/ }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Position").selectOption({ label: "Server" });
    const list = d.getByTestId("who-can-work").filter({ visible: true });
    await expect(list.getByRole("button", { name: /Emma Server/ })).toContainText("0 h → 8 h this week");
    // Noah works in the kitchen.
    await expect(list.getByRole("button", { name: /Noah Cook/ })).toHaveCount(0);
    await d.getByRole("button", { name: "Create" }).click();
    await expect(row(/Open shifts/).getByTestId("shift-chip")).toHaveCount(1);

    await page.getByRole("button", { name: /^Publish 1 shift$/ }).click();
    await expect(page.getByTestId("publish-open")).toContainText("1 open shift is included");
    await page.getByRole("dialog").getByRole("button", { name: "Cancel" }).click();

    // Fill it from the list: the hours beside the name follow.
    await expect(row(/Emma Server/).getByTestId("week-hours")).toHaveText("0 h");
    await row(/Open shifts/).getByTestId("shift-chip").click();
    await list.getByRole("button", { name: /Emma Server/ }).click();
    await expect(d.getByTestId("person-panel")).toBeVisible();
    await d.getByRole("button", { name: "Save", exact: true }).click();
    await expect(row(/Emma Server/).getByTestId("week-hours")).toHaveText("8 h");
    await undo("Shift saved.");
    await expect(row(/Open shifts/).getByTestId("shift-chip")).toHaveCount(1);
    await expect(row(/Emma Server/).getByTestId("week-hours")).toHaveText("0 h");

    // Dragged to the wrong person, and back.
    const cell = row(/Gina General/).locator("td").nth(3);
    // In small steps, as a hand does: the grid only accepts a drop after "drag over" events.
    // Gina is near the top of the list, so both rows fit on screen however long it gets.
    await row(/Open shifts/).scrollIntoViewIfNeeded();
    await cell.scrollIntoViewIfNeeded();
    const from = (await row(/Open shifts/).getByTestId("shift-chip").boundingBox())!;
    const to = (await cell.boundingBox())!;
    await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 12 });
    await page.mouse.up();
    await expect(cell.getByTestId("shift-chip")).toHaveCount(1);
    await undo("Shift moved.");
    await expect(cell.getByTestId("shift-chip")).toHaveCount(0);
    await expect(row(/Open shifts/).locator("td").nth(1).getByTestId("shift-chip")).toHaveCount(1);

    // Deleted by mistake, and back.
    await row(/Open shifts/).getByTestId("shift-chip").click();
    await d.getByRole("button", { name: "Delete" }).click();
    await expect(row(/Open shifts/).getByTestId("shift-chip")).toHaveCount(0);
    await undo("Shift deleted.");
    await expect(row(/Open shifts/).getByTestId("shift-chip")).toHaveCount(1);
  });

  test("Day view: everyone is listed, counts follow each change, and it moves along with the quick view", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the quick view is for larger screens; phones are covered below");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    const week = addDays(mondayOf(new Date()), 7 * 12);
    await openSchedule(page, base, `?week=${week}`);
    const view = page.getByRole("group", { name: "View" });
    await view.getByRole("button", { name: "Day" }).click();
    await expect(page.getByTestId("schedule-grid")).toHaveCount(0);
    const grid = page.getByTestId("day-grid");
    const row = (name: RegExp) => grid.getByRole("row", { name });
    const counts = (name: string) => page.getByTestId("day-counts").getByRole("row", { name });

    // Nobody works yet, and everyone is there all the same.
    await expect(row(/Noah Cook/)).toContainText("Free · add a shift");
    await expect(row(/Emma Server/)).toBeVisible();
    await expect(counts("Kitchen").getByText("1", { exact: true })).toHaveCount(0);

    await row(/Noah Cook/).getByRole("button", { name: /^Add shift for Noah Cook/ }).click();
    const pop = page.getByTestId("quick-shift");
    await expect(pop).toContainText("Noah Cook · Monday");
    await pop.getByLabel("Start").fill("11a");
    await pop.getByLabel("End").fill("5p");
    await pop.getByLabel("End").blur();
    await pop.getByRole("group", { name: "After saving, go to" }).getByRole("button", { name: /Next day/ }).click();
    await pop.getByRole("button", { name: "Save, then Tuesday" }).click();
    // Both the quick view and the day behind it move on, and stay there once the page has refreshed.
    await expect(pop).toContainText("Noah Cook · Tuesday");
    const days = page.getByTestId("day-view").getByRole("group", { name: "Days" });
    await expect(days.getByRole("button", { name: /^Tue/ })).toHaveAttribute("aria-pressed", "true");
    await expect(days.getByRole("button", { name: /^Mon/ })).toContainText("1 person");
    await page.waitForTimeout(2000); // a late page reload used to close it here
    await expect(pop).toContainText("Noah Cook · Tuesday");
    await page.keyboard.press("Escape");

    // Six hours, six ones in the Kitchen row.
    await days.getByRole("button", { name: /^Mon/ }).click();
    await expect(counts("Kitchen").getByText("1", { exact: true })).toHaveCount(6);
    await expect(row(/Noah Cook/).getByTestId("day-bar")).toContainText("11 AM–5 PM");

    // Changing the shift changes the counts.
    await row(/Noah Cook/).getByTestId("day-bar").click();
    await pop.getByLabel("End").fill("4p");
    await pop.getByLabel("End").blur();
    await pop.getByRole("button", { name: "Save", exact: true }).click();
    await expect(counts("Kitchen").getByText("1", { exact: true })).toHaveCount(5);

    // The view and the day survive a reload, and the next week opens on the same weekday.
    await page.reload();
    await expect(row(/Noah Cook/).getByTestId("day-bar")).toContainText("11 AM–4 PM");
    await days.getByRole("button", { name: /^Thu/ }).click();
    await page.getByRole("link", { name: "Next week" }).click();
    await expect(page).toHaveURL(new RegExp(`week=${addDays(week, 7)}`));
    await expect(days.getByRole("button", { name: /^Thu/ })).toHaveAttribute("aria-pressed", "true");
    await view.getByRole("button", { name: "Week" }).click();
    await expect(page.getByTestId("schedule-grid")).toBeVisible();
  });

  test("Day view on a phone: swipe the hours, tap a row for the full editor", async ({ page }, info) => {
    test.skip(info.project.name !== "mobile", "phones only");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    const week = addDays(mondayOf(new Date()), 7 * 12);
    await openSchedule(page, base, `?week=${addDays(week, -7)}`);
    // The day list keeps a day selected when the week changes.
    await page.getByRole("tab", { name: /^Wed/ }).click();
    await page.getByRole("link", { name: "Next week" }).click();
    await expect(page).toHaveURL(new RegExp(`week=${week}`));
    await expect(page.getByRole("tab", { name: /^Wed/ })).toHaveAttribute("aria-selected", "true");
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Day" }).click();
    await expectNoHorizontalScroll(page);
    const days = page.getByTestId("day-view").getByRole("group", { name: "Days" });
    await expect(days.getByRole("button", { name: /^Wed/ })).toHaveAttribute("aria-pressed", "true");
    await page.getByTestId("day-grid").getByRole("button", { name: /^Add shift for Emma Server/ }).click();
    const d = page.getByRole("dialog");
    await expect(d.getByLabel("Date")).toHaveValue(addDays(week, 2));
    await expect(d.getByLabel("Employee").locator("option:checked")).toHaveText("Emma Server");
    await d.getByRole("button", { name: "Cancel" }).click();
  });

  test("Day view for staff: published shifts only, nothing to change", async ({ page }) => {
    const base = await signInToBusiness(page, "noah@maple.example.com");
    await openSchedule(page, base, "?view=team");
    await page.getByRole("group", { name: "View" }).getByRole("button", { name: "Day" }).click();
    const grid = page.getByTestId("day-grid");
    await expect(grid.getByRole("row", { name: /Emma Server/ })).toBeVisible();
    await expect(grid.getByRole("button")).toHaveCount(0);
    await expect(grid.locator('a[href*="/people/"]')).toHaveCount(0);
    await expect(grid.getByText("Free", { exact: false })).toHaveCount(0);
    await expect(grid.getByText("Draft")).toHaveCount(0);
  });

  test("a name in the grid opens that person's page under People", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the grid of names is on larger screens");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    await openSchedule(page, base);
    await page.getByTestId("schedule-grid").getByRole("link", { name: "Aisha Assistant" }).click();
    await expect(page.getByRole("heading", { level: 1, name: "Aisha Assistant" })).toBeVisible();
    const opened = new URL(page.url()).pathname;
    await page.goto(`${base}/people`);
    await expect(page.getByTestId("member-list").getByRole("link", { name: /Aisha Assistant/ })).toHaveAttribute("href", opened);
  });

  test("two managers on one shift: saving or deleting over the other's change asks first", async ({ page, browser }, info) => {
    test.skip(info.project.name !== "desktop", "desktop only: mutates shared seed data");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    const week = addDays(mondayOf(new Date()), 7 * 10);
    await openSchedule(page, base, `?week=${week}`);
    const emma = page.getByTestId("schedule-grid").getByRole("row", { name: /Emma Server/ });
    await page.getByRole("button", { name: "Add shift", exact: true }).click();
    const d = page.getByRole("dialog");
    await d.getByLabel("Date").fill(addDays(week, 1));
    await d.getByLabel("Employee").selectOption({ label: "Emma Server" });
    await d.getByRole("button", { name: "Create" }).click();
    await expect(emma).toContainText("9 AM–5 PM");

    // The owner, in another browser, changes the same shift.
    const other = await browser.newContext();
    const owner = await other.newPage();
    await signInToBusiness(owner, "owner@maple.example.com");
    const ownerEmma = owner.getByTestId("schedule-grid").getByRole("row", { name: /Emma Server/ });
    async function ownerSetsStart(from: string, start: string, shown: string) {
      await openSchedule(owner, base, `?week=${week}&loc=all`);
      await ownerEmma.getByTestId("shift-chip").filter({ hasText: from }).click();
      const pop = owner.getByTestId("quick-shift");
      await pop.getByLabel("Start").fill(start);
      await pop.getByLabel("Start").blur();
      await pop.getByRole("button", { name: "Save", exact: true }).click();
      await expect(ownerEmma).toContainText(shown);
    }

    // The manager had it open already: Save shows what it is now, and goes ahead only when asked.
    await emma.getByTestId("shift-chip").click();
    const pop = page.getByTestId("quick-shift");
    await ownerSetsStart("9 AM–5 PM", "10a", "10 AM–5 PM");
    await pop.getByLabel("End").fill("6p");
    await pop.getByLabel("End").blur();
    await pop.getByRole("button", { name: "Save", exact: true }).click();
    const conflict = pop.getByTestId("shift-conflict");
    await expect(conflict).toContainText("Someone changed this shift");
    await expect(conflict).toContainText("10 AM–5 PM · Emma Server");
    await conflict.getByRole("button", { name: "Save mine anyway" }).click();
    await expect(pop).toHaveCount(0);
    await expect(emma).toContainText("9 AM–6 PM");

    // Deleting over a change: "Don't delete" keeps the other change.
    await emma.getByTestId("shift-chip").click();
    await ownerSetsStart("9 AM–6 PM", "11a", "11 AM–6 PM");
    await pop.getByRole("button", { name: "Delete" }).click();
    await expect(conflict).toContainText("11 AM–6 PM");
    await conflict.getByRole("button", { name: "Don't delete" }).click();
    await expect(pop).toHaveCount(0);
    await expect(emma).toContainText("11 AM–6 PM");
    await other.close();
  });

  test("show only some positions: remembered in this browser until All positions", async ({ page }, info) => {
    test.skip(info.project.name !== "desktop", "the grid of people is on larger screens");
    const base = await signInToBusiness(page, "manager@maple.example.com");
    await openSchedule(page, base, `?week=${addDays(mondayOf(new Date()), 7 * 11)}`);
    const grid = page.getByTestId("schedule-grid");
    const row = (name: RegExp) => grid.getByRole("row", { name });
    const filter = page.getByTestId("position-filter");
    await expect(filter.getByRole("button", { name: "All positions" })).toHaveAttribute("aria-pressed", "true");

    await filter.getByRole("button", { name: "Kitchen" }).click();
    await expect(row(/Noah Cook/)).toBeVisible();
    await expect(row(/Emma Server/)).toHaveCount(0);
    await filter.getByRole("button", { name: "Bar" }).click();
    await expect(row(/Mia Bartender/)).toBeVisible();
    await expect(row(/Open shifts/)).toBeVisible();

    await page.reload();
    await expect(row(/Noah Cook/)).toBeVisible();
    await expect(row(/Emma Server/)).toHaveCount(0);
    await filter.getByRole("button", { name: "All positions" }).click();
    await expect(row(/Emma Server/)).toBeVisible();
  });

  test("printing: the week grid with a heading, without the app's controls", async ({ page }) => {
    const base = await signInToBusiness(page, "manager@maple.example.com");
    await openSchedule(page, base);
    if (!isMobile(page)) await expect(page.getByRole("button", { name: "Print" })).toBeVisible();
    await expect(page.getByTestId("print-header")).toBeHidden();

    await page.emulateMedia({ media: "print" });
    const heading = page.getByTestId("print-header");
    await expect(heading).toContainText("Maple Bistro · King St");
    await expect(heading).toContainText(/Week of .+ · Printed /);
    // The grid, from a phone too, and none of the controls or planning figures.
    await expect(page.getByTestId("schedule-grid")).toBeVisible();
    await expect(page.getByTestId("schedule-day-list")).toBeHidden();
    await expect(page.getByRole("button", { name: "Add shift", exact: true })).toBeHidden();
    await expect(page.getByTestId("week-hours").first()).toBeHidden();
    await expect(page.getByTestId("side-nav")).toBeHidden();
  });
});
