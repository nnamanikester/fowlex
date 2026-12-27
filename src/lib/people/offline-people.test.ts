// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest";

import { POST as advanceRoute } from "@/app/api/advances/route";
import { POST as attendanceRoute } from "@/app/api/attendance/route";
import type { CurrentUser } from "@/lib/auth/current-user";
import { newObjectId } from "@/lib/offline/object-id";
import { flushOutbox, retry, sendOrKeep, setOutboxOwner } from "@/lib/offline/outbox";
import { clashesOf } from "@/lib/people/attendance-offline";
import { attendanceDay } from "@/lib/people/attendance";
import { createEmployee } from "@/lib/people/service";
import { AdvanceModel } from "@/models/advance";
import { AttendanceModel } from "@/models/attendance";
import { ExpenseModel } from "@/models/expense";
import { actor, seatActors } from "@/test/actors";
import { setupTestDb } from "@/test/db";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * People and pay with no signal (18.10): the day's attendance and a cash advance saved on the phone
 * land once each, sent through the app's own routes; the same person's day marked on two phones comes
 * back showing both.
 */
const session = vi.hoisted(() => ({ user: null as CurrentUser | null }));
vi.mock("@/lib/auth/current-user", () => ({
  getSessionUser: async () => session.user,
  getCurrentUser: async () => session.user,
}));

setupTestDb();

const TODAY = new Date().toISOString().slice(0, 10);
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });

/** The phone's fetches, answered by the app's own routes. */
function server() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit = {}) => {
      const request = new Request(`https://app.fowlex.com${url}`, {
        method: init.method,
        headers: init.headers,
        body: init.body,
      });
      if (url === "/api/attendance") return attendanceRoute(request);
      if (url === "/api/advances") return advanceRoute(request);
      return new Response("{}", { status: 404 });
    }),
  );
}

async function farm() {
  const owner = actor({ email: "a@f.com" });
  await seatActors();
  session.user = owner;
  const ngozi = await createEmployee(owner, { name: "Ngozi", payType: "daily", rateKobo: 400_000 }, TODAY);
  setOutboxOwner({ accountId: owner.accountId, businessId: owner.businessId, farmId: owner.farmId });
  return { owner, ngozi };
}

beforeEach(() => {
  newPhone({ indexedDB: false });
  session.user = null;
  server();
});

describe("people and pay with no signal", () => {
  it("lands the day's attendance and a cash advance once each, the advance's expense with it", async () => {
    const { owner, ngozi } = await farm();
    setOnline(false);
    await sendOrKeep(
      "/api/attendance",
      { date: TODAY, entries: [{ employeeId: ngozi.id, status: "present", was: null }] },
      { requestId: "att-0001-abcd", label: "Attendance, today" },
    );
    const id = newObjectId();
    await sendOrKeep(
      "/api/advances",
      { id, employeeId: ngozi.id, amountKobo: 1_000_000, months: 1, paidBy: "cash" },
      { requestId: "adv-0001-abcd", label: "₦10,000 to Ngozi" },
    );
    expect((await keptFor(owner)).queued).toHaveLength(2);

    setOnline(true);
    await flushOutbox();
    expect(await keptFor(owner)).toEqual({ queued: [], failed: [] });
    expect((await attendanceDay(owner.businessId, TODAY))[0].status).toBe("present");
    expect(await AdvanceModel.countDocuments({ _id: id })).toBe(1);
    expect(await ExpenseModel.countDocuments({ "source.kind": "advance", "source.id": id })).toBe(1);

    // Sent again (the answer was lost): nothing twice.
    await sendOrKeep(
      "/api/advances",
      { id, employeeId: ngozi.id, amountKobo: 1_000_000, months: 1, paidBy: "cash" },
      { requestId: "adv-0002-abcd", label: "₦10,000 to Ngozi" },
    );
    expect(await AdvanceModel.countDocuments({ employeeId: ngozi.id })).toBe(1);
    expect(await AttendanceModel.countDocuments({ employeeId: ngozi.id })).toBe(1);
  });

  it("shows both when the same person's day was marked on another phone, and keeps this phone's when asked", async () => {
    const { owner, ngozi } = await farm();
    // This phone marks her absent with no signal; another phone marks her as came first.
    setOnline(false);
    await sendOrKeep(
      "/api/attendance",
      { date: TODAY, entries: [{ employeeId: ngozi.id, status: "absent", was: null }] },
      { requestId: "att-0002-abcd", label: "Attendance, today" },
    );
    await AttendanceModel.create({
      businessId: owner.businessId,
      farmId: owner.farmId,
      employeeId: ngozi.id,
      date: TODAY,
      status: "present",
      createdBy: owner.id,
    });

    setOnline(true);
    await flushOutbox();
    const [refused] = (await keptFor(owner)).failed;
    expect(refused.code).toBe("attendance_changed");
    expect(clashesOf(refused)).toEqual([{ employeeId: ngozi.id, name: "Ngozi", saved: "present", yours: "absent" }]);
    expect((await attendanceDay(owner.businessId, TODAY))[0].status).toBe("present");

    retry(refused.requestId, { ...refused.body, force: true });
    await vi.waitFor(async () => expect(await keptFor(owner)).toEqual({ queued: [], failed: [] }));
    expect((await attendanceDay(owner.businessId, TODAY))[0].status).toBe("absent");
  });

  it("takes a mark that agrees with what's saved, and one with nothing to compare", async () => {
    const { owner, ngozi } = await farm();
    await AttendanceModel.create({
      businessId: owner.businessId,
      farmId: owner.farmId,
      employeeId: ngozi.id,
      date: TODAY,
      status: "half",
      createdBy: owner.id,
    });
    // Another phone marked the same as this one: no conflict.
    const same = await attendanceRoute(
      new Request("https://app.fowlex.com/api/attendance", {
        method: "POST",
        body: JSON.stringify({ date: TODAY, entries: [{ employeeId: ngozi.id, status: "half", was: null }] }),
      }),
    );
    expect(same.status).toBe(200);
    // An older screen that doesn't say what it showed: saved as ever.
    const old = await attendanceRoute(
      new Request("https://app.fowlex.com/api/attendance", {
        method: "POST",
        body: JSON.stringify({ date: TODAY, entries: [{ employeeId: ngozi.id, status: "present" }] }),
      }),
    );
    expect(old.status).toBe(200);
    expect((await attendanceDay(owner.businessId, TODAY))[0].status).toBe("present");
  });
});
