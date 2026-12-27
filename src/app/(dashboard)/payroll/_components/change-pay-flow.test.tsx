// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ChangePayFlow } from "./change-pay-flow";
import type { RunLine } from "@/lib/payroll/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const EMPLOYEE = "e".repeat(24);
const LINE: RunLine = {
  id: "l1",
  employeeId: EMPLOYEE,
  name: "Musa Ali",
  job: "Farm hand",
  payType: "daily",
  rateKobo: 400_000,
  units: 20,
  basis: "20 days × ₦4,000.00",
  grossKobo: 8_000_000,
  advances: [],
  advanceKobo: 1_000_000,
  netKobo: 7_000_000,
  hasBank: true,
  batchIds: [],
  bonusKobo: 0,
  deductionKobo: 0,
  deductionNote: "",
  excluded: false,
  expense: null,
};

let sent: Record<string, unknown>[] = [];
beforeEach(() => {
  sent = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      sent.push({ path, ...(JSON.parse(String(init?.body)) as Record<string, unknown>) });
      return new Response(JSON.stringify({ id: "r1", version: 8 }), { status: 200 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
function show(line: RunLine = LINE) {
  const calls = { onClose: vi.fn(), onSaved: vi.fn() };
  render(<ChangePayFlow line={line} run={{ id: "r1", version: 7, period: "2026-12" }} {...calls} />);
  return calls;
}

describe("changing one person's pay", () => {
  it("says what comes off in lower case mid-sentence, and keeps its capital where it starts a line", () => {
    show({ ...LINE, deductionKobo: 250_000, deductionNote: "Broken feeder" });
    // The choice's detail is one sentence: the reason sits in the middle of it.
    expect(screen.getByText("₦2,500 for broken feeder now")).toBeTruthy();
    tap(/Change what comes off/);
    tap(/Next|Continue/);
    // On its own line, as a label, it starts with its capital.
    expect(screen.getByText("Broken feeder", { selector: "dt" })).toBeTruthy();
  });

  it("takes something off only with what it's for, and shows how the pay comes out", async () => {
    const calls = show();
    expect(screen.getByRole("heading", { name: "What's different for Musa this month?" })).toBeTruthy();
    expect(screen.getByText("20 days × ₦4,000.00. ₦70,000 to pay.")).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    tap(/^Take something off/);
    expect(screen.getByText("Step 2 of 3")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Taken off"), { target: { value: "2500" } });
    tap(/Next/);
    expect(screen.getByRole("alert").textContent).toBe("Say what it's for, so it shows on the payslip.");
    fireEvent.change(screen.getByLabelText("What for"), { target: { value: "Broken feeder" } });
    tap(/Next/);
    expect(
      screen.getByText("₦2,500 comes off Musa Ali's pay for broken feeder: ₦67,500 to pay for December."),
    ).toBeTruthy();
    expect(screen.getByText("− ₦10,000")).toBeTruthy();
    tap(/^Save/);
    await vi.waitFor(() => expect(calls.onSaved).toHaveBeenCalledOnce());
    expect(sent[0]).toEqual({
      path: `/api/payroll/r1/lines/${EMPLOYEE}`,
      bonusKobo: 0,
      deductionKobo: 250_000,
      deductionNote: "Broken feeder",
      excluded: false,
      version: 7,
    });
  });

  it("leaves someone out in two taps, and brings them back", async () => {
    const calls = show();
    tap(/^Not paid this month/);
    expect(screen.getByText("Musa Ali isn't paid for December.")).toBeTruthy();
    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    tap(/^Save/);
    await vi.waitFor(() => expect(calls.onSaved).toHaveBeenCalledOnce());
    expect(sent[0]).toMatchObject({ excluded: true });
    cleanup();
    show({ ...LINE, excluded: true, netKobo: 0 });
    expect(screen.queryByRole("button", { name: /^Not paid this month/ })).toBeNull();
    tap(/^Pay Musa this month after all/);
    expect(screen.getByText("Musa Ali is paid for December after all: ₦70,000 to pay for December.")).toBeTruthy();
  });

  it("goes back to as worked out only when something was changed", () => {
    show();
    expect(screen.queryByRole("button", { name: /Back to as worked out/ })).toBeNull();
    cleanup();
    show({ ...LINE, bonusKobo: 500_000, netKobo: 7_500_000 });
    expect(screen.getByRole("button", { name: /^Change the bonus.*₦5,000 now/ })).toBeTruthy();
    tap(/Back to as worked out/);
    expect(screen.getByText("Musa Ali's pay goes back to as worked out: ₦70,000 to pay for December.")).toBeTruthy();
  });

  it("asks how much a bonus is before going on", () => {
    show();
    tap(/^A bonus/);
    tap(/Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type how much the bonus is.");
  });
});
