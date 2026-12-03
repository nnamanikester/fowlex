import { expect, test, type Page } from "@playwright/test";

import { lagosDaysAgo, watchErrors } from "./helpers";

/** A batch of this test's own, placed 7 days ago: its first Newcastle dose is due. */
async function dueBatch(page: Page, label: string) {
  const house = await (
    await page.request.post("/api/houses", {
      data: { name: `Alerts ${label} ${Date.now().toString(36)}`, capacity: 1000 },
    })
  ).json();
  return (await (
    await page.request.post("/api/batches", {
      data: {
        houseId: house.id,
        placedOn: lagosDaysAgo(7),
        breed: "Ross 308",
        delivered: 100,
        pricePerChickKobo: 0,
        targetSellAgeDays: 42,
        targetWeightGrams: 2200,
        confirm: true,
      },
    })
  ).json()) as { id: string; code: string };
}

/**
 * What a batch's own page warns about shows where batches are looked at: the batches page and the
 * overview, each line opening where it's put right.
 */
for (const [where, path] of [
  ["batches page", "/batches"],
  ["overview", "/"],
] as const)
  test(`a vaccine due shows on the ${where}, and opens the batch's health tab`, async ({ page }, info) => {
    const errors = watchErrors(page);
    const batch = await dueBatch(page, `${where} ${info.project.name}`);
    await page.goto(path);
    const card = page.getByRole("region", { name: "Batches that need attention" });
    await expect(card).toBeVisible();
    // The five most urgent show; on a busy farm, this one may be among the rest.
    const more = card.getByText(/^\d+ more$/);
    if (await more.isVisible()) await more.click();
    const line = card.getByRole("listitem").filter({ hasText: batch.code });
    await expect(line).toContainText("Newcastle (Lasota or B1) is due (day 7).");
    await line.getByRole("link", { name: "Record it" }).click();
    await expect(page).toHaveURL(`/batches/${batch.id}?tab=health`);
    expect(errors).toEqual([]);
  });
