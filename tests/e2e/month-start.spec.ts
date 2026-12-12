import { expect, test } from "@playwright/test";
import { istDate, monthOf } from "@/lib/dates";
import { formatMonth } from "@/lib/format";
import { signIn } from "./helpers";

test("the month start day is set in Settings and used on the overview", async ({ page }, testInfo) => {
  const today = istDate(new Date());
  const save = async (day: number) => {
    await page.goto("/settings");
    const form = page.getByTestId("month-start-form");
    await form.getByLabel("Month starts on day").fill(String(day));
    await form.getByRole("button", { name: "Save" }).click();
    await expect(page.getByTestId("current-month")).toContainText(formatMonth(monthOf(today, day), day));
  };
  await signIn(page);
  try {
    await save(25);
    await page.screenshot({ path: testInfo.outputPath("settings.png") });
    await page.goto("/");
    await expect(page.getByRole("navigation", { name: "Month" })).toContainText(formatMonth(monthOf(today, 25), 25));
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await page.screenshot({ path: testInfo.outputPath("overview.png"), fullPage: true });
    for (const r of ["monthly", "budgets", "insights"]) {
      await page.goto(`/reports?r=${r}`);
      await expect(page.getByRole("heading", { name: "Reports" })).toBeVisible();
    }
  } finally {
    await save(1); // other specs expect calendar months
  }
});
