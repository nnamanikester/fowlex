import { describe, expect, it } from "vitest";

import { addedTo, numbersOf, numbersWords, waitingLogFor } from "./offline";
import type { Outgoing } from "@/lib/offline/outbox";

const log = (body: Record<string, unknown>, more: Partial<Outgoing> = {}): Outgoing => ({
  requestId: `req-${Math.random()}`,
  url: "/api/logs",
  body,
  label: "B-2026-07",
  savedAt: "2026-12-07T09:00:00Z",
  ...more,
});

describe("the daily log on the phone", () => {
  it("finds the log waiting for that batch and those days, and nothing else", () => {
    const today = log({ batchId: "b1", date: "2026-12-07", endDate: null });
    const week = log({ batchId: "b1", date: "2026-11-30", endDate: "2026-12-06" });
    const change = log({ batchId: "b1", date: "2026-12-07" }, { url: "/api/logs/x", method: "PATCH" });
    const queued = [change, today, week, log({ batchId: "b2", date: "2026-12-07" })];
    expect(waitingLogFor(queued, "b1", "2026-12-07")).toBe(today);
    expect(waitingLogFor(queued, "b1", "2026-11-30", "2026-12-06")).toBe(week);
    expect(waitingLogFor(queued, "b1", "2026-11-30")).toBeUndefined();
    expect(
      waitingLogFor([log({ batchId: "b1", date: "2026-12-07" }, { method: "PATCH" })], "b1", "2026-12-07"),
    ).toBeUndefined();
  });

  it("reads and says a log's numbers, leaving out what's empty", () => {
    expect(numbersOf({ deaths: 3, culls: 1, feedKg: 37.5, eggs: { collected: 120 } })).toEqual({
      deaths: 3,
      sick: 0,
      culls: 1,
      cockDeaths: 0,
      feedKg: 37.5,
      eggs: 120,
    });
    expect(numbersOf({ deaths: "x", eggs: {} })).toMatchObject({ deaths: 0, eggs: 0 });
    expect(numbersWords(numbersOf({ deaths: 3, sick: 1, culls: 2, feedKg: 40, eggs: { collected: 1 } }))).toBe(
      "3 dead, 1 sick, 2 culled, 40 kg of feed, 1 egg",
    );
    expect(numbersWords(numbersOf({ deaths: 0, cockDeaths: 1 }))).toBe("0 dead, 1 cock dead");
    expect(numbersWords(numbersOf({ cockDeaths: 2, eggs: { collected: 5 } }))).toBe("0 dead, 2 cocks dead, 5 eggs");
  });

  it("adds this phone's birds and eggs to the saved log, keeping the rest as saved", () => {
    const saved = {
      deaths: 1,
      sick: 0,
      culls: 2,
      cockDeaths: 0,
      feedKg: 50,
      notes: "Theirs",
      eggs: { collected: 100, cracked: 2, sizes: null },
    };
    const mine = {
      deaths: 3,
      sick: 1,
      culls: 0,
      cockDeaths: 1,
      feedKg: 40,
      notes: "Mine",
      eggs: { collected: 20, cracked: 1 },
    };
    expect(addedTo(saved, mine)).toEqual({
      deaths: 4,
      sick: 1,
      culls: 2,
      cockDeaths: 1,
      feedKg: 50,
      notes: "Theirs",
      eggs: { collected: 120, cracked: 3, sizes: null },
    });
    expect(addedTo({ deaths: 1, eggs: null }, { deaths: 1, eggs: { collected: 4 } }).eggs).toEqual({
      collected: 4,
      cracked: 0,
    });
    expect(addedTo({ deaths: 1 }, { deaths: 1 }).eggs).toBeNull();
  });
});

describe("the saved log a refusal carries", () => {
  it("says every number, nothing missing", async () => {
    const { savedLog } = await import("./service/checks");
    expect(savedLog({ _id: "l1", date: "2026-12-07" })).toEqual({
      id: "l1",
      version: 0,
      date: "2026-12-07",
      endDate: null,
      deaths: 0,
      sick: 0,
      culls: 0,
      cockDeaths: 0,
      feedKg: 0,
      eggs: null,
    });
    expect(savedLog({ _id: "l1", __v: 3, date: "2026-12-07", eggs: { collected: 90 } })).toMatchObject({
      version: 3,
      eggs: 90,
    });
    expect(savedLog({ _id: "l1", date: "2026-12-07", eggs: {} }).eggs).toBe(0);
  });
});
