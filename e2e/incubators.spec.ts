import { expect, test } from "@playwright/test";

import { choose, ready, settled, watchErrors } from "./helpers";

test("add an incubator, edit it, and charge its diesel to the hatchery", async ({ page }, info) => {
  const errors = watchErrors(page);
  const name = `Incubator ${info.project.name} ${Date.now().toString(36)}`;
  await page.goto("/hatchery");
  const main = page.getByRole("main");
  const add = main.getByRole("button", { name: /^Add (an )?incubator$/ }).first();
  await ready(add);
  await add.click();
  const sheet = page.getByRole("dialog", { name: "Add an incubator" });
  await settled(sheet);
  await sheet.getByLabel("Name").fill(name);
  await sheet.getByLabel("Holds (eggs)").fill("1056");
  await choose(sheet.getByLabel("What it does"), { label: "Sets and hatches" });
  await sheet.getByRole("button", { name: "Add incubator" }).click();
  await expect(page.getByText(`${name} added.`)).toBeVisible();

  const card = main.getByRole("button", { name: new RegExp(`^${name}, 1,056 eggs, In use`) });
  await expect(card).toBeVisible();
  await card.click();
  const edit = page.getByRole("dialog", { name });
  await settled(edit);
  await edit.getByLabel("Holds (eggs)").fill("1500");
  await edit.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText(`${name} saved.`)).toBeVisible();
  await expect(main.getByRole("button", { name: new RegExp(`^${name}, 1,500 eggs`) })).toBeVisible();

  // Diesel for the incubators goes on the hatchery, from its own button.
  await main.getByRole("link", { name: "Spend on the hatchery" }).click();
  const spend = page.getByRole("dialog", { name: "Spend money" });
  await settled(spend);
  await expect(spend.getByLabel("For batch")).toHaveAttribute("data-value", "hatchery");
  await spend.getByRole("radio", { name: "Other expense" }).click();
  await spend.getByRole("radio", { name: "Fuel", exact: true }).click();
  await spend.getByLabel("Amount").fill("8000");
  await spend.getByLabel("For", { exact: true }).fill(`Diesel for ${name}`);
  await spend.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/^EXP-\d{4}-\d{4} recorded\.$/)).toBeVisible();

  await page.goto("/hatchery");
  const running = main.locator("section").filter({ has: page.getByRole("heading", { name: /^Running costs in / }) });
  // Other runs share the farm: at least this ₦8,000 is the hatchery's.
  await expect(running.getByText("Power, fuel and upkeep")).toBeVisible();
  const spent = await running.locator("dd").first().textContent();
  expect(Number(spent!.replace(/[^\d.]/g, ""))).toBeGreaterThanOrEqual(8_000);
  expect(errors).toEqual([]);
});

test("staff see the incubators but can't change them", async ({ browser }) => {
  const { signInAs } = await import("./helpers");
  const { E2E_USERS } = await import("./users");
  const context = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await context.newPage();
  const errors = watchErrors(page);
  await signInAs(page, E2E_USERS.staff.email);
  await page.goto("/hatchery");
  await expect(page.getByRole("heading", { name: "Hatchery", level: 1 })).toBeVisible();
  await expect(page.getByRole("main").getByRole("button", { name: /^Add (an )?incubator$/ })).toHaveCount(0);
  const api = await page.request.post("/api/incubators", { data: { name: "Nope", capacity: 10 } });
  expect(api.status()).toBe(403);
  expect(errors).toEqual([]);
  await context.close();
});
