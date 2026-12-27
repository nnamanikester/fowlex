// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { nextIncubatorName } from "./incubator-flow";
import { Incubators, RunningCosts } from "./incubators";
import type { IncubatorView } from "@/lib/hatchery/service";

const router = vi.hoisted(() => ({ refresh: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => router }));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const COSTS = { month: "2026-12", expensesKobo: 0, depreciationKobo: 0, totalKobo: 0 };
const ONE: IncubatorView = {
  id: "i1",
  version: 2,
  name: "Incubator 1",
  capacity: 1056,
  role: "both",
  assetId: null,
  assetName: null,
  status: "active",
  notes: "",
};
const EQUIPMENT = [{ id: "a".repeat(24), name: "Incubator (Nov)" }];

function server() {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ url, method: init?.method ?? "GET", body });
      return new Response(JSON.stringify({ ...body, id: "i2" }), { status: 201 });
    }),
  );
  return sent;
}

const board = (incubators = [ONE]) => (
  <Incubators
    incubators={incubators}
    equipment={EQUIPMENT}
    costs={<RunningCosts costs={COSTS} canSpend incubators={incubators.length} />}
    canWrite
  />
);

beforeEach(() => {
  router.refresh.mockReset();
  toast.success.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the incubators", () => {
  it("adds one in three questions: the next name a tap, the eggs it holds, what it does", async () => {
    const sent = server();
    render(board());
    fireEvent.click(screen.getByRole("button", { name: /Add incubator/ }));
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Step 1 of 3")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "Incubator 2" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    fireEvent.click(
      within(within(sheet).getByRole("group", { name: "Quick counts" })).getByRole("button", { name: "528" }),
    );
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));
    expect(within(sheet).getByRole("button", { name: /Sets and hatches/ }).textContent).toContain("Usually this");
    fireEvent.click(within(sheet).getByRole("button", { name: /Sets and hatches/ }));
    // The one incubator bought as equipment is linked already.
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Add Incubator 2, holding 528 eggs: sets and hatches, the Incubator (Nov) bought.",
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Add Incubator 2" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Incubator 2 added."));
    expect(sent[0]).toEqual({
      url: "/api/incubators",
      method: "POST",
      body: {
        name: "Incubator 2",
        capacity: 528,
        role: "both",
        assetId: "a".repeat(24),
        status: "active",
        notes: "",
        requestId: expect.any(String),
      },
    });
  });

  it("changes one an answer at a time", async () => {
    const sent = server();
    render(board());
    fireEvent.click(screen.getByRole("button", { name: /Incubator 1, 1,056 eggs/ }));
    fireEvent.click(screen.getByRole("button", { name: /^What it does/ }));
    fireEvent.click(screen.getByRole("button", { name: /Setter/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Incubator 1 saved."));
    expect(sent[0]).toMatchObject({
      url: "/api/incubators/i1",
      method: "PATCH",
      body: { role: "setter", version: 2 },
    });
  });

  it("names the next one after those there", () => {
    expect(nextIncubatorName([])).toBe("Incubator 1");
    expect(nextIncubatorName([{ name: "Incubator 2" }])).toBe("Incubator 3");
  });
});
