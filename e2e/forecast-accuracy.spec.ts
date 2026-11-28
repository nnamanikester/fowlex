import { expect, test } from "@playwright/test";

import { watchErrors } from "./helpers";

test("the monthly forecast is saved once by the cron, and checked against what happened once the month is over", async ({
  page,
  request,
}) => {
  const errors = watchErrors(page);
  const cron = (secret: string) =>
    request.get("/api/cron/forecast", { headers: { authorization: `Bearer ${secret}` } });
  expect((await cron("wrong")).status()).toBe(401);
  const first = await cron("e2e-cron-secret");
  expect(first.status()).toBe(200);
  expect(typeof (await first.json()).saved).toBe("number");
  // Again the same month: each farm's is kept once.
  expect(await (await cron("e2e-cron-secret")).json()).toEqual({ saved: 0 });

  // This month's forecast can't be checked until the month is over.
  await page.goto("/forecasts");
  const panel = page
    .getByRole("main")
    .locator("section", { has: page.getByRole("heading", { name: "How the forecast did" }) });
  await expect(panel).toContainText("The forecast is saved on the 1st of each month.");
  await expect(panel.getByText("Nothing to check yet")).toBeVisible();
  expect(errors).toEqual([]);
});
