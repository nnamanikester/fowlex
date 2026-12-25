// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { EmployeeDetail } from "./employee-detail";
import type { AdvanceView } from "@/lib/people/advances";
import type { EmployeeView } from "@/lib/people/service";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => "/people/e1",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  nav.push.mockReset();
  nav.replace.mockReset();
});

const MUSA: EmployeeView = {
  id: "e1",
  version: 0,
  name: "Musa",
  job: "Farm hand",
  phone: "",
  email: "",
  address: "",
  nextOfKinName: "",
  nextOfKinPhone: "",
  startDate: "2026-01-05",
  payType: "monthly",
  rateKobo: 6_000_000,
  batchIds: [],
  notes: "",
  status: "active",
  leftOn: null,
  bank: null,
  hasLogin: false,
};
const advance = (id: string, amountKobo: number): AdvanceView => ({
  id,
  employeeId: "e1",
  date: "2026-11-02",
  amountKobo,
  months: 1,
  firstPeriod: "2026-11",
  reason: "",
  repaidKobo: 0,
  balanceKobo: amountKobo,
  expense: null,
});

const detail = (advances: { rows: AdvanceView[]; total: number; page: number; size: number }, owing: number) =>
  render(
    <EmployeeDetail
      employee={MUSA}
      advances={advances}
      owing={owing}
      batches={[]}
      today="2026-11-27"
      canWrite={false}
      canInvite={false}
    />,
  );

describe("one person's page", () => {
  it("says what's still owed across every advance, not just the page shown, and pages through them", () => {
    detail({ rows: [advance("a1", 100_000)], total: 60, page: 1, size: 50 }, 9_000_000);
    expect(screen.getByText(/₦90,000(\.00)? still to come out of their pay\./)).toBeTruthy();
    expect(screen.getByText("1–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/people/e1?page=2", { scroll: false });
  });

  it("shows no pager when the advances fit on one page, and calm words when there are none", () => {
    const { unmount } = detail({ rows: [advance("a1", 100_000)], total: 1, page: 1, size: 50 }, 100_000);
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
    unmount();
    detail({ rows: [], total: 0, page: 1, size: 50 }, 0);
    expect(screen.getByText("No advances")).toBeTruthy();
    expect(screen.getByText(/Money given ahead of pay/)).toBeTruthy();
  });

  it("gives an advance one question at a time", () => {
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.open = true;
    };
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ screens: {} }), { status: 200 })),
    );
    render(
      <EmployeeDetail
        employee={MUSA}
        advances={{ rows: [], total: 0, page: 1, size: 50 }}
        owing={0}
        batches={[]}
        today="2026-11-27"
        canWrite
        canInvite={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Give an advance/ }));
    expect(screen.getByRole("heading", { name: "How much is Musa's advance?" })).toBeTruthy();
    vi.unstubAllGlobals();
  });
});
