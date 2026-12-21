// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { WhatIf } from "./what-if";
import { TYPICAL } from "@/lib/forecast/baseline";
import type { PlanInput } from "@/lib/forecast/planner";
import type { ScenarioView } from "@/lib/forecast/scenarios";
import type { Paged } from "@/lib/paging";

const replace = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn(), replace }),
  usePathname: () => "/forecasts/what-if",
  useSearchParams: () => new URLSearchParams(),
}));
// The chart needs a real browser's layout; the list is what's checked here.
vi.mock("@/components/charts", () => ({ TrendChart: () => null }));

afterEach(() => {
  cleanup();
  replace.mockReset();
});

const BASELINE = {
  input: TYPICAL,
  sources: Object.fromEntries(Object.keys(TYPICAL).map((k) => [k, "typical"])) as Record<keyof PlanInput, "typical">,
};
const plan = (n: number): ScenarioView => ({
  id: `s${n}`,
  name: `Plan ${n}`,
  input: TYPICAL,
  createdAt: "2026-12-01T00:00:00.000Z",
});
const MONTHS = Array.from({ length: 24 }, (_, i) => `2027-${String((i % 12) + 1).padStart(2, "0")}`);
const show = (scenarios: Paged<ScenarioView>) =>
  render(<WhatIf baseline={BASELINE} scenarios={scenarios} startKobo={0} months={MONTHS} />);

describe("plans kept", () => {
  it("lists the server's page of plans, and moves page in the address", () => {
    show({ rows: Array.from({ length: 12 }, (_, i) => plan(i + 1)), total: 14, page: 1, size: 12 });
    expect(screen.getAllByRole("listitem")).toHaveLength(12);
    expect(screen.getByText("Plan 12")).toBeTruthy();
    expect(screen.getByText("1–12")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenCalledWith("/forecasts/what-if?page=2", { scroll: false });
  });

  it("has no pager when every plan fits, and says when there are none", () => {
    show({ rows: [plan(1)], total: 1, page: 1, size: 12 });
    expect(screen.getByText("Plan 1")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
    cleanup();
    show({ rows: [], total: 0, page: 1, size: 12 });
    expect(screen.getByText("No plans kept yet.")).toBeTruthy();
  });
});
