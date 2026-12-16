import { describe, expect, it, vi } from "vitest";

import { pageWait } from "./page";
import type { Rule } from ".";
import { setupTestDb } from "@/test/db";

const ip = vi.hoisted(() => ({ value: "1.1.1.1" }));
vi.mock("next/headers", () => ({ headers: async () => new Headers({ "x-forwarded-for": ip.value }) }));

setupTestDb();

const RULE: Rule = { name: "page-test", limit: 2, window: 600, message: "Busy." };

describe("pageWait", () => {
  it("shows the page until the visitor's address is over the limit, then says how long to wait", async () => {
    expect(await pageWait(RULE)).toBeNull();
    expect(await pageWait(RULE)).toBeNull();
    const wait = await pageWait(RULE);
    expect(wait).toBeGreaterThan(0);
    expect(wait).toBeLessThanOrEqual(600);
    ip.value = "2.2.2.2";
    expect(await pageWait(RULE)).toBeNull();
  });

  it("passes on anything that isn't a limit", async () => {
    await expect(pageWait({ ...RULE, window: 0 })).rejects.toThrow();
  });
});
