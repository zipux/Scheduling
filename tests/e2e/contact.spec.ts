import { expect, test } from "@playwright/test";
import { expectNoHorizontalScroll, isMobile, signInToBusiness } from "./helpers";

test.describe("contact details after onboarding", () => {
  test("a new address entered on Account shows on the person's page; the manager can correct it there, and it comes back", async ({ page }, info) => {
    // A different person per project: both run against the same seed.
    const [email, name] = isMobile(page) ? ["omar@maple.example.com", "Omar Offline"] : ["assistant@maple.example.com", "Aisha Assistant"];
    const address = `22 ${info.project.name} Ave, Toronto`;
    let base = await signInToBusiness(page, email);
    await page.goto(`${base}/account`);
    const mine = page.getByTestId("contact-form");
    await mine.getByLabel("Home address").fill("x");
    await mine.getByRole("button", { name: "Save details" }).click();
    await expect(mine).toContainText("Enter the full address");
    await mine.getByLabel("Home address").fill(address);
    await mine.getByRole("button", { name: "Save details" }).click();
    await expect(page.getByText("Details saved.")).toBeVisible();
    await expectNoHorizontalScroll(page);

    await page.context().clearCookies();
    base = await signInToBusiness(page, "manager@maple.example.com");
    if (isMobile(page)) {
      await page.goto(`${base}/people`);
      await page.getByTestId("member-list").getByRole("link", { name: new RegExp(name) }).click();
    } else {
      await page.goto(`${base}/schedule`);
      await page.getByTestId("schedule-grid").getByRole("link", { name }).click();
    }
    const details = page.getByTestId("person-details");
    await expect(details).toContainText(address);
    await page.getByRole("button", { name: "Edit contact details" }).click();
    await page.getByTestId("contact-form").getByLabel("Home address").fill(`${address} M5V 1A1`);
    await page.getByRole("button", { name: "Save details" }).click();
    await expect(details).toContainText(`${address} M5V 1A1`);
    await expect(page.getByTestId("contact-form")).toHaveCount(0);
    await expectNoHorizontalScroll(page);

    await page.context().clearCookies();
    base = await signInToBusiness(page, email);
    await page.goto(`${base}/account`);
    await expect(page.getByTestId("contact-form").getByLabel("Home address")).toHaveValue(`${address} M5V 1A1`);
  });

  test("a manager edits their own details from People, but not the owner's", async ({ page }) => {
    const base = await signInToBusiness(page, "manager@maple.example.com");
    for (const [name, buttons] of [["Marco Manager", 1], ["Olivia Owner", 0]] as const) {
      await page.goto(`${base}/people`);
      await page.getByTestId("member-list").getByRole("link", { name: new RegExp(name) }).click();
      await expect(page.getByTestId("person-details")).toBeVisible();
      await expect(page.getByRole("button", { name: "Edit contact details" })).toHaveCount(buttons);
    }
  });
});
