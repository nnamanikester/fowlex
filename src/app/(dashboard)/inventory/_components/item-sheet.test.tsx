// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ItemSheet } from "./inventory-board";
import { WorkspaceProvider } from "@/lib/workspace";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
    {children}
  </WorkspaceProvider>
);

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const drug = {
  name: "Tylosin",
  category: "medication",
  unit: "bottle",
  unitKg: null,
  reorderLevel: null,
  notes: "",
} as const;

describe("a stock item's withdrawal period", () => {
  it("is asked for drugs and vaccines only, and sent with the item", async () => {
    const sent: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (_url: string, init?: RequestInit) => {
        sent.push(JSON.parse(String(init?.body)));
        return new Response("{}", { status: 201 });
      }),
    );
    const onSaved = vi.fn();
    render(<ItemSheet item={drug} onClose={vi.fn()} onSaved={onSaved} />, { wrapper });
    const days = screen.getByLabelText("Days before birds can be sold for meat");
    fireEvent.change(days, { target: { value: "7 days" } });
    expect((days as HTMLInputElement).value).toBe("7");
    fireEvent.click(screen.getByRole("button", { name: "Add item" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Tylosin added."));
    expect(sent[0]).toMatchObject({ name: "Tylosin", withdrawalDays: 7 });
    cleanup();

    render(
      <ItemSheet
        item={{ ...drug, name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 }}
        onClose={vi.fn()}
        onSaved={vi.fn()}
      />,
      { wrapper },
    );
    expect(screen.queryByLabelText("Days before birds can be sold for meat")).toBeNull();
  });
});
