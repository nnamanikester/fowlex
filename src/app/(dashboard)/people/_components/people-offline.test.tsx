// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AttendanceSheet } from "./attendance-sheet";
import { PayrollBoard, START_NEEDS_SIGNAL } from "../../payroll/_components/payroll-board";
import { OutboxIndicator } from "@/components/shell/outbox-indicator";
import { flushOutbox, setOutboxOwner } from "@/lib/offline/outbox";
import { keptFor, newPhone } from "@/test/outbox";

/*
 * People and pay on the screen with no signal (18.10): the day's sheet saves on the phone (only what
 * changed, one sheet a day), a day marked on another phone shows both, and working out a month's pay
 * says it needs a signal and why.
 */
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/people/attendance",
  useSearchParams: () => new URLSearchParams(),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: "farm-1" };
const TODAY = "2026-12-27";
const setOnline = (on: boolean) => {
  Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
  window.dispatchEvent(new Event(on ? "online" : "offline"));
};
const ROWS = [
  { employeeId: "a".repeat(24), name: "Ngozi", job: "Farm hand", rateKobo: 400_000, status: null, logged: false },
  {
    employeeId: "b".repeat(24),
    name: "Musa",
    job: "Farm hand",
    rateKobo: 400_000,
    status: "present" as const,
    logged: false,
  },
];

beforeEach(() => {
  newPhone({ indexedDB: false });
  setOnline(true);
  setOutboxOwner(ADA);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const sheet = () => <AttendanceSheet date={TODAY} today={TODAY} rows={ROWS} month={{}} canWrite />;

describe("the day's attendance with no signal", () => {
  it("is kept on the phone, only what changed, and opens again with it as one sheet", async () => {
    setOnline(false);
    const { unmount } = render(sheet());
    fireEvent.click(screen.getByRole("button", { name: "Came", pressed: false }));
    fireEvent.click(screen.getByRole("button", { name: "Save attendance" }));
    await vi.waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved on this phone. It sends by itself when you're online."),
    );
    const [kept] = (await keptFor(ADA)).queued;
    expect(kept).toMatchObject({
      url: "/api/attendance",
      label: "Attendance, today",
      body: { date: TODAY, entries: [{ employeeId: ROWS[0].employeeId, status: "present", was: null }] },
    });
    unmount();

    // Opened again: Ngozi shows as came, on this phone; marking Musa absent joins the same sheet.
    render(sheet());
    expect(await screen.findByText("On this phone")).toBeTruthy();
    const musa = screen.getByRole("group", { name: "Musa: came to work?" });
    fireEvent.click(musa.querySelectorAll("button")[2]);
    fireEvent.click(screen.getByRole("button", { name: "Save attendance" }));
    await vi.waitFor(async () => expect((await keptFor(ADA)).queued[0].body.entries).toHaveLength(2));
    const kept2 = (await keptFor(ADA)).queued;
    expect(kept2).toHaveLength(1);
    expect(kept2[0].requestId).toBe(kept.requestId);
    expect(kept2[0].body.entries).toEqual([
      { employeeId: ROWS[0].employeeId, status: "present", was: null },
      { employeeId: ROWS[1].employeeId, status: "absent", was: "present" },
    ]);
  });

  it("shows both when another phone marked the same day, to keep one", async () => {
    setOnline(false);
    render(
      <>
        <OutboxIndicator />
        {sheet()}
      </>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Came", pressed: false }));
    fireEvent.click(screen.getByRole("button", { name: "Save attendance" }));
    await vi.waitFor(async () => expect((await keptFor(ADA)).queued).toHaveLength(1));
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(
            JSON.stringify({
              error: {
                code: "attendance_changed",
                message: "Someone marked this day on another phone too.",
                details: {
                  date: TODAY,
                  entries: [{ employeeId: ROWS[0].employeeId, name: "Ngozi", saved: "absent", yours: "present" }],
                },
              },
            }),
            { status: 409 },
          ),
      ),
    );
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    await act(() => flushOutbox());
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    expect(screen.getByText("Attendance, today was marked on another phone too")).toBeTruthy();
    expect(screen.getByText(": saved already Absent, on this phone Came")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep what's saved" })).toBeTruthy();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("[]", { status: 200 })),
    );
    fireEvent.click(screen.getByRole("button", { name: "Keep this phone's" }));
    await vi.waitFor(async () => expect(await keptFor(ADA)).toEqual({ queued: [], failed: [] }));
  });
});

describe("working out a month's pay", () => {
  it("says it needs a signal and why, and works with one", () => {
    const view = () => (
      <PayrollBoard runs={{ rows: [], total: 0, page: 1, size: 50 }} startable={["2026-12"]} hasPeople canStart />
    );
    setOnline(false);
    const { rerender } = render(view());
    const start = screen.getByRole("button", { name: /Work out December's pay/ });
    expect(start.getAttribute("aria-disabled")).toBe("true");
    expect(screen.getByText("Needs a signal.")).toBeTruthy();
    expect(screen.getAllByText(new RegExp(START_NEEDS_SIGNAL.replace(/[.']/g, "."))).length).toBeGreaterThan(0);
    act(() => setOnline(true));
    rerender(view());
    expect(screen.getByRole("button", { name: /Work out December's pay/ }).getAttribute("aria-disabled")).toBeNull();
  });
});
