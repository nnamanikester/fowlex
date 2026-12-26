import { readdirSync } from "node:fs";

import { describe, expect, it } from "vitest";

import { filesOutsideIndex } from "@/test/indexes";

import { SEED_GUIDES } from "./index";

describe("the help guides, one a file", () => {
  it("has every guide's file in its index", () => {
    expect(filesOutsideIndex(__dirname)).toEqual([]);
  });

  it("names each file after its guide", () => {
    const files = readdirSync(__dirname).filter((f) => f.endsWith(".ts") && f !== "index.ts" && !f.includes(".test."));
    expect(files.map((f) => f.replace(/\.ts$/, "")).sort()).toEqual(SEED_GUIDES.map((g) => g.slug).sort());
  });

  it("seeds them in the order they always were", () => {
    expect(SEED_GUIDES.map((g) => g.slug)).toEqual([
      "set-up-your-farm",
      "book-a-batch",
      "follow-a-batch",
      "read-the-overview",
      "today-at-a-glance",
      "add-to-home-screen",
      "log-the-day",
      "detailed-daily-log",
      "vaccines-and-medicine",
      "feed-and-stock",
      "count-the-store",
      "suppliers",
      "hatchery",
      "sell-now",
      "take-orders",
      "customers-and-contracts",
      "send-an-invoice",
      "customer-portal",
      "online-payments-and-wallet",
      "withdraw-money",
      "run-payroll",
      "people-and-attendance",
      "record-an-expense",
      "finance-and-reports",
      "forecasts",
      "plan-and-billing",
      "invite-your-team",
      "business-settings",
    ]);
  });
});
