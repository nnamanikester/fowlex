import { expect, test } from "@playwright/test";

import { ready, signInAs, watchErrors } from "./helpers";
import { E2E_USERS } from "./users";

/**
 * The owner is told what everyone does on the farm: the bell lists it, newest first, in plain
 * words, and each opens the record it was about.
 */
test("the owner sees what the manager did, with what changed, and it opens the record", async ({
  page,
  browser,
}, info) => {
  const errors = watchErrors(page);
  const name = `Notified store ${info.project.name} ${Date.now().toString(36)}`;

  // The manager, on their own phone, adds a supplier and puts its phone number right.
  const theirs = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const manager = await theirs.newPage();
  await signInAs(manager, E2E_USERS.manager.email);
  const supplier = await (
    await manager.request.post("/api/suppliers", { data: { name, phone: "08030000001" } })
  ).json();
  const edited = await manager.request.patch(`/api/suppliers/${supplier.id}`, {
    data: { name, phone: "08030000002", version: supplier.version },
  });
  expect(edited.ok()).toBe(true);
  await theirs.close();

  await page.goto("/");
  const bell = page.getByRole("button", { name: /^Notifications/ });
  await ready(bell);
  await bell.click();
  const panel = page.getByRole("dialog", { name: "Notifications" });
  const list = panel.getByRole("list", { name: "What happened" });
  const changed = list.getByRole("button", { name: new RegExp(`^Musa Manager changed supplier ${name}`) });
  await expect(changed).toBeVisible();
  await expect(changed).toContainText("Phone: +2348030000001 → +2348030000002");
  await expect(list.getByRole("button", { name: new RegExp(`^Musa Manager added supplier ${name}`) })).toBeVisible();

  await changed.click();
  await expect(page).toHaveURL(`/suppliers/${supplier.id}`);
  await expect(panel).toBeHidden();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();
  expect(errors).toEqual([]);
});

test("only owners have the bell", async ({ browser }) => {
  const theirs = await browser.newContext({ storageState: { cookies: [], origins: [] } });
  const page = await theirs.newPage();
  await signInAs(page, E2E_USERS.manager.email);
  await expect(page.getByRole("button", { name: "Search or jump to" }).first()).toBeAttached();
  await expect(page.getByRole("button", { name: /^Notifications/ })).toHaveCount(0);
  await theirs.close();
});
