// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BatchSwitcher } from "./batch-switcher";
import { type BatchSummary, WorkspaceProvider } from "@/lib/workspace";

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, refresh: vi.fn() }),
  usePathname: () => "/",
}));

afterEach(() => {
  cleanup();
  push.mockReset();
  localStorage.clear();
});

const batch = (id: string, code: string, farm?: BatchSummary["farm"]): BatchSummary => ({
  id,
  code,
  house: "House 1",
  status: "active",
  day: 12,
  liveBirds: 980,
  farm,
});

const NORTH = { id: "f1", name: "North site" };
const SOUTH = { id: "f2", name: "South site" };

function renderWith(batches: BatchSummary[]) {
  return render(
    <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={batches}>
      <BatchSwitcher />
    </WorkspaceProvider>,
  );
}

describe("BatchSwitcher", () => {
  it("on one farm, lists its batches without naming the farm", async () => {
    renderWith([batch("b1", "B-2026-07"), batch("b2", "B-2026-08")]);
    const trigger = screen.getByRole("button", { name: "Batch: B-2026-07. Switch batch" });
    expect(trigger.textContent).toContain("Day 12 · 980 birds");
    expect(trigger.textContent).not.toContain("site");
    fireEvent.click(trigger);
    expect(await screen.findByText("Batches on the farm")).toBeTruthy();
  });

  it("with every farm in view, lists every farm's batches under its farm, and says whose each is", async () => {
    renderWith([batch("b1", "B-2026-07", NORTH), batch("b2", "B-2026-01", SOUTH), batch("b3", "B-2026-08", NORTH)]);
    const trigger = screen.getByRole("button", { name: "Batch: B-2026-07 on North site. Switch batch" });
    expect(trigger.textContent).toContain("North site · Day 12 · 980 birds");
    fireEvent.click(trigger);
    expect(await screen.findByText("On North site")).toBeTruthy();
    expect(screen.getByText("On South site")).toBeTruthy();
    const menu = screen.getByRole("menu");
    // North's two batches first (its group), then South's; each says its farm to screen readers.
    const items = within(menu)
      .getAllByRole("menuitem")
      .slice(0, 3)
      .map((i) => i.textContent ?? "");
    expect(items.map((t) => t.match(/B-\d{4}-\d{2}/)?.[0])).toEqual(["B-2026-07", "B-2026-08", "B-2026-01"]);
    expect(items.map((t) => t.includes("on South site"))).toEqual([false, false, true]);
    fireEvent.click(within(menu).getByRole("menuitem", { name: /B-2026-01/ }));
    expect(push).toHaveBeenCalledWith(expect.stringContaining("b2"));
  });
});
