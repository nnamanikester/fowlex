import { describe, expect, it } from "vitest";

import { changedMarks, clashesOf, mergedMarks, waitingMarks, waitingSheetFor } from "./attendance-offline";
import type { Outgoing, Stuck } from "@/lib/offline/outbox";

const sheet = (date: string, entries: unknown[]): Outgoing => ({
  requestId: `att-${date}`,
  url: "/api/attendance",
  body: { date, entries },
  label: "Attendance",
  savedAt: "2026-12-27T09:00:00Z",
});

describe("attendance on the phone", () => {
  it("sends only what changed, each with what the sheet showed", () => {
    expect(
      changedMarks(
        [
          { employeeId: "a", status: null },
          { employeeId: "b", status: "present" },
          { employeeId: "c", status: "half" },
        ],
        { a: "present", b: "present", c: null },
      ),
    ).toEqual([
      { employeeId: "a", status: "present", was: null },
      { employeeId: "c", status: null, was: "half" },
    ]);
  });

  it("keeps one sheet a day on the phone, each person keeping what the sheet first showed", () => {
    const waiting = sheet("2026-12-27", [{ employeeId: "a", status: "present", was: null }]);
    expect(waitingSheetFor([sheet("2026-12-26", []), waiting], "2026-12-27")).toBe(waiting);
    expect(waitingSheetFor([waiting], "2026-12-25")).toBeUndefined();
    expect(waitingMarks(waiting)).toEqual({ a: "present" });
    expect(waitingMarks(undefined)).toEqual({});
    expect(
      mergedMarks(waiting, [
        { employeeId: "a", status: "absent", was: "present" },
        { employeeId: "b", status: "half", was: null },
      ]),
    ).toEqual([
      { employeeId: "a", status: "absent", was: null },
      { employeeId: "b", status: "half", was: null },
    ]);
    expect(mergedMarks(undefined, [{ employeeId: "a", status: null, was: "half" }])).toEqual([
      { employeeId: "a", status: null, was: "half" },
    ]);
  });

  it("reads the marks another phone made from the refusal", () => {
    const stuck = (code: string, details: unknown) => ({ ...sheet("d", []), message: "x", code, details }) as Stuck;
    const entries = [{ employeeId: "a", name: "Ngozi", saved: "present", yours: "absent" }];
    expect(clashesOf(stuck("attendance_changed", { entries }))).toEqual(entries);
    expect(clashesOf(stuck("attendance_changed", { entries: [] }))).toBeNull();
    expect(clashesOf(stuck("closed", { entries }))).toBeNull();
  });
});
