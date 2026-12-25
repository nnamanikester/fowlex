// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { PayrollBoard } from "./payroll-board";
import type { RunView } from "@/lib/payroll/service";

const nav = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace, refresh: vi.fn() }),
  usePathname: () => "/payroll",
  useSearchParams: () => new URLSearchParams(),
}));

afterEach(() => {
  cleanup();
  nav.push.mockReset();
  nav.replace.mockReset();
  vi.unstubAllGlobals();
});

const run = (id: string, period: string): RunView =>
  ({
    id,
    version: 1,
    number: `PAY-${period}`,
    period,
    status: "approved",
    payState: "paid",
    lines: [],
    totals: { people: 2, grossKobo: 0, bonusKobo: 0, deductionKobo: 0, advanceKobo: 0, netKobo: 12_000_000 },
    approvedAt: null,
  }) as unknown as RunView;

describe("the Payroll board", () => {
  it("lists a page of months and pages through the rest", () => {
    render(
      <PayrollBoard
        runs={{ rows: [run("r1", "2026-11"), run("r2", "2026-10")], total: 75, page: 1, size: 50 }}
        startable={[]}
        hasPeople
        canStart
      />,
    );
    expect(screen.getByRole("link", { name: /November 2026/ }).getAttribute("href")).toBe("/payroll/r1");
    expect(screen.getByText("1–50")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Work out/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenCalledWith("/payroll?page=2", { scroll: false });
  });

  it("offers the months the server says can be started, and starts one", async () => {
    const asked: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init: RequestInit) => {
        asked.push(JSON.parse(String(init.body)));
        return new Response(JSON.stringify({ id: "r9" }), { status: 201 });
      }),
    );
    render(
      <PayrollBoard
        runs={{ rows: [], total: 0, page: 1, size: 50 }}
        startable={["2026-11", "2026-10"]}
        hasPeople
        canStart
      />,
    );
    expect(screen.getByText("No pay worked out yet")).toBeTruthy();
    expect(screen.getByRole("button", { name: /Work out October's pay/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Work out November's pay/ }));
    await vi.waitFor(() => expect(nav.push).toHaveBeenCalledWith("/payroll/r9?pay=1"));
    expect(asked).toEqual([{ period: "2026-11" }]);
  });

  it("sends the farm to People when there's no one to pay and nothing paid", () => {
    render(
      <PayrollBoard
        runs={{ rows: [], total: 0, page: 1, size: 50 }}
        startable={["2026-11"]}
        hasPeople={false}
        canStart
      />,
    );
    expect(screen.getByText("No one to pay yet")).toBeTruthy();
  });
});
