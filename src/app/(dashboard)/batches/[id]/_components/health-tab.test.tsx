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

const dose = {
  key: "ibd-1",
  day: 14,
  vaccine: "Gumboro (IBD)",
  disease: "Gumboro",
  route: "Drinking water",
  state: "due" as const,
  dueOn: "2026-12-07",
  givenOn: null,
};
const event = {
  id: "e".repeat(24),
  version: 0,
  batchId: batch.id,
  date: "2026-12-05",
  kind: "medication" as const,
  product: "Tylosin",
  scheduleKey: null,
  route: "Drinking water",
  dose: "",
  givenBy: "",
  costKobo: 0,
  itemId: "a".repeat(24),
  quantity: 1,
  withdrawalDays: 7,
  notes: "",
};
const stock = [
  { id: "a".repeat(24), name: "Tylosin", unit: "bottle", category: "medication", onHand: 4, withdrawalDays: 7 },
  { id: "c".repeat(24), name: "Vitamin C", unit: "sachet", category: "medication", onHand: 9, withdrawalDays: null },
];
const show = () =>
  render(<HealthTab batch={batch} plan={[dose]} events={[event]} today="2026-12-07" canLog canWrite stock={stock} />);

describe("the health tab", () => {
  it("asks about a due dose as a guided flow", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: "Record Gumboro (IBD)" }));
    expect(
      screen.getByRole("heading", { name: "Gumboro (IBD) vaccine for B\u20112026\u201107 is due today. Given?" }),
    ).toBeTruthy();
  });

  it("Add starts the flow with what was given", () => {
    show();
    fireEvent.click(screen.getByRole("button", { name: /Add/ }));
    expect(screen.getByRole("heading", { name: "What was given to B\u20112026\u201107?" })).toBeTruthy();
  });

  it("says when a drug's birds can go for meat, and opens a saved record in the full form to fix it", () => {
    show();
    expect(screen.getByText("No sale until after 12 Dec 2026")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Tylosin/ }));
    expect(screen.getByRole("heading", { name: "Fix a health record" })).toBeTruthy();
    expect((screen.getByLabelText("Withdrawal (days)") as HTMLInputElement).value).toBe("7");
    // Another item from the store brings its own withdrawal period; one with none leaves what was there.
    fireEvent.click(screen.getByRole("combobox", { name: "Item" }));
    fireEvent.click(screen.getByRole("option", { name: /Vitamin C/ }));
    expect((screen.getByLabelText("Withdrawal (days)") as HTMLInputElement).value).toBe("7");
  });
});
