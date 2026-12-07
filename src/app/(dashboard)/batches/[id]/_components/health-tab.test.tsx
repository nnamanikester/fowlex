// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HealthTab } from "./health-tab";
import type { BatchView } from "@/lib/batches/service";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(cleanup);
// jsdom has no modal dialogs: opening one just marks it open.
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
Element.prototype.scrollIntoView ??= () => undefined;
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const batch = {
  id: "b".repeat(24),
  code: "B-2026-07",
  breed: "Ross 308",
  placedOn: "2026-11-01",
  ageAtPlacementDays: 0,
  status: "active",
  phase: "active",
} as BatchView;

describe("a health record", () => {
  it("takes a drug's withdrawal period from its item when it comes from stock", () => {
    render(
      <HealthTab
        batch={batch}
        plan={[]}
        events={[]}
        today="2026-12-07"
        canLog
        canWrite
        stock={[
          { id: "a".repeat(24), name: "Tylosin", unit: "bottle", onHand: 4, withdrawalDays: 7 },
          { id: "c".repeat(24), name: "Vitamin C", unit: "sachet", onHand: 9, withdrawalDays: null },
        ]}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    fireEvent.click(screen.getByRole("radio", { name: "From your stock" }));
    const withdrawal = () => (screen.getByLabelText("Withdrawal (days)") as HTMLInputElement).value;
    fireEvent.click(screen.getByRole("combobox", { name: "Item" }));
    fireEvent.click(screen.getByRole("option", { name: /Tylosin/ }));
    expect(withdrawal()).toBe("7");
    // One with no period on its item leaves what was there.
    fireEvent.click(screen.getByRole("combobox", { name: "Item" }));
    fireEvent.click(screen.getByRole("option", { name: /Vitamin C/ }));
    expect(withdrawal()).toBe("7");
  });
});
