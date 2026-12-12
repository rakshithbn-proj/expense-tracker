import { expect, test } from "@playwright/test";
import { signIn } from "./helpers";

test("a voided transaction can be found with the filter and restored", async ({ page }, testInfo) => {
  const name = `Voided ${testInfo.project.name} ${Date.now()}`;
  const voidIt = async () => {
    await page.getByLabel("Reason", { exact: true }).fill("mistake");
    await page.getByRole("button", { name: "Void transaction" }).click();
    await expect(page).toHaveURL(/\/transactions$/);
    await expect(page.getByText(name)).toHaveCount(0);
  };
  await signIn(page);
  await page.goto("/transactions/new");
  await page.getByLabel("Amount (₹)").fill("75");
  await page.getByLabel("Merchant or payee").fill(name);
  await page.getByRole("button", { name: "Add transaction" }).click();
  await expect(page).toHaveURL(/\/transactions\/[0-9a-f-]{36}$/);
  const url = page.url();
  await voidIt();

  // Restore from the list.
  await page.getByText("Filters", { exact: true }).click();
  await page.getByLabel("Show voided transactions").check();
  await page.getByRole("button", { name: "Apply filters" }).click();
  const row = page.getByRole("listitem").filter({ hasText: name });
  await expect(row).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: testInfo.outputPath("voided.png") });
  await row.getByRole("button", { name: "Restore" }).click();
  await expect(row).toHaveCount(0);

  // Void again and restore from its own page. Left voided at the end so other totals don't change.
  await page.goto(url);
  await voidIt();
  await page.goto(url);
  await page.getByRole("button", { name: "Restore transaction" }).click();
  await expect(page.getByRole("button", { name: "Void transaction" })).toBeVisible();
  await voidIt();
});
