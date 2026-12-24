import { expect, request as playwrightRequest, test } from "@playwright/test";
import { signIn } from "./helpers";

test("an iPhone Shortcut key works end to end, and stops working when revoked", async ({ page, baseURL }, testInfo) => {
  await signIn(page);
  await page.goto("/settings");
  const name = `Phone ${testInfo.project.name} ${Date.now()}`;
  await page.getByLabel("New key name").fill(name);
  await page.getByRole("button", { name: "Create key" }).click();
  const key = await page.getByTestId("device-key-value").inputValue();
  const endpoint = await page.getByTestId("device-key-endpoint").inputValue();
  expect(key).toMatch(/^etk_/);
  expect(endpoint).toBe(`${baseURL}/api/ingest/shortcut`);

  // A fresh client with no cookies, like the Shortcuts app.
  const phone = await playwrightRequest.newContext({ baseURL });
  const merchant = `Shortcut Cafe ${testInfo.project.name} ${Date.now()}`;
  const send = (auth: string, data: unknown) => phone.post("/api/ingest/shortcut", { headers: { Authorization: auth }, data });

  const ok = await send(`Bearer ${key}`, { kind: "quick_add", amount: "123.45", merchant, paymentApp: "Google Pay" });
  expect(ok.status()).toBe(200);
  expect(await ok.json()).toMatchObject({ status: "captured", message: "Saved." });

  const asText = await phone.post("/api/ingest/shortcut?format=text", {
    headers: { Authorization: `Bearer ${key}` },
    data: { kind: "quick_add", amount: "1", merchant: `Plain reply ${Date.now()}` },
  });
  expect(asText.headers()["content-type"]).toContain("text/plain");
  expect(await asText.text()).toBe("Saved.");

  expect((await send("Bearer etk_not-a-real-key", { kind: "quick_add", amount: 1 })).status()).toBe(401);
  expect((await send(`Bearer ${key}`, { kind: "quick_add", amount: "abc" })).status()).toBe(400);
  const notJson = await phone.post("/api/ingest/shortcut", { headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" }, data: "{oops" });
  expect(notJson.status()).toBe(400);

  // It shows up in the app as a manual entry with the stated app.
  await page.goto(`/transactions?q=${encodeURIComponent(merchant)}`);
  await page.getByTestId("transaction-row").first().click();
  await expect(page.getByTestId("detail-amount")).toHaveText("−₹123.45");
  await expect(page.getByText("Google Pay")).toBeVisible();
  await expect(page.getByText("Entered manually")).toBeVisible();

  // Revoking the key stops it immediately.
  await page.goto("/settings");
  const row = page.getByRole("listitem").filter({ hasText: name });
  await row.getByRole("button", { name: "Revoke" }).click();
  await expect(row.getByText("Revoked")).toBeVisible();
  expect((await send(`Bearer ${key}`, { kind: "quick_add", amount: 1 })).status()).toBe(401);
  await phone.dispose();
});

test("a send-only key can send SMS but never read payments", async ({ page, baseURL }, testInfo) => {
  await signIn(page);
  await page.goto("/settings");
  const create = async (name: string, usedBy?: string) => {
    await page.getByLabel("New key name").fill(name);
    if (usedBy) await page.getByLabel("Used by").selectOption({ label: usedBy });
    await page.getByRole("button", { name: "Create key" }).click();
    await expect(page.getByRole("listitem").filter({ hasText: name })).toBeVisible();
    return page.getByTestId("device-key-value").inputValue();
  };
  const stamp = `${testInfo.project.name} ${Date.now()}`;
  const fullName = `Full ${stamp}`;
  const sendName = `Android ${stamp}`;
  const full = await create(fullName);
  const sendOnly = await create(sendName, "Android SMS forwarder (send only)");
  await expect(page.getByText("docs/setup/android-sms.md")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: sendName }).getByText("Send only")).toBeVisible();
  await expect(page.getByRole("listitem").filter({ hasText: fullName }).getByText("Send only")).toHaveCount(0);

  const phone = await playwrightRequest.newContext({ baseURL });
  const auth = (key: string) => ({ Authorization: `Bearer ${key}` });
  const sent = await phone.post("/api/ingest/shortcut", { headers: auth(sendOnly), data: { kind: "quick_add", amount: "2", merchant: `Send only ${stamp}` } });
  expect(sent.status()).toBe(200);

  const read = await phone.get("/api/ingest/explain?manual=1", { headers: auth(sendOnly) });
  expect(read.status()).toBe(403);
  expect(await read.json()).toEqual({ error: "This key can only send messages" });
  const answer = await phone.post("/api/ingest/explain", { headers: auth(sendOnly), data: { id: "00000000-0000-4000-8000-000000000000", category: "Food" } });
  expect(answer.status()).toBe(403);
  expect((await answer.json()).message).toBe("This key can only send messages");
  expect((await phone.get("/api/ingest/explain", { headers: auth(full) })).status()).toBe(200);
  await phone.dispose();
});
