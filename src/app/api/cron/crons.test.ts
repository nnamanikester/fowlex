import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const crons = (
  JSON.parse(readFileSync(join(process.cwd(), "vercel.json"), "utf8")) as {
    crons: { path: string; schedule: string }[];
  }
).crons;
const routes = readdirSync(join(process.cwd(), "src/app/api/cron")).filter((name) => !name.includes("."));
const scheduleOf = (route: string) => crons.find((c) => c.path === `/api/cron/${route}`)?.schedule;

describe("Vercel's cron (vercel.json)", () => {
  it("runs every cron route, and nothing that isn't one", () => {
    expect(crons.map((c) => c.path.replace("/api/cron/", "")).sort()).toEqual([...routes].sort());
  });

  it("reminds about the daily log every hour and settles waiting money every 10 minutes (Vercel Pro)", () => {
    expect(scheduleOf("log-reminders")).toBe("5 * * * *");
    expect(scheduleOf("wallets")).toBe("*/10 * * * *");
    expect(scheduleOf("weekly")).toBe("0 6 * * 1");
  });
});
