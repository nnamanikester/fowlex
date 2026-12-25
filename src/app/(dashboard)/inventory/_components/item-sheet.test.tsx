// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ItemSheet } from "./item-sheet";
import type { ItemView } from "@/lib/inventory/items";
import { WorkspaceProvider } from "@/lib/workspace";

const wrapper = ({ children }: { children: React.ReactNode }) => (
  <WorkspaceProvider me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }} batches={[]}>
    {children}
  </WorkspaceProvider>
);

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn() }) }));

Element.prototype.scrollIntoView ??= () => undefined;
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

const drug: ItemView = {
  id: "i".repeat(24),
  version: 3,
  name: "Tylosin",
  category: "medication",
  unit: "bottle",
  unitKg: null,
  reorderLevel: null,
  notes: "",
  archived: false,
  low: false,
  onHand: 2,
  valueKobo: 0,
  avgCostKobo: null,
  shortSince: null,
};

/** Fixing an item already in the store: the full form, every field at once. */
describe("a stock item's withdrawal period", () => {
  it("is asked for drugs and vaccines only, and saved with the item", async () => {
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
    expect(screen.getByRole("dialog").textContent).toContain("Change Tylosin");
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Tylosin saved."));
    expect(sent[0]).toMatchObject({ name: "Tylosin", withdrawalDays: 7, version: 3 });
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

describe("fixing a stock item", () => {
  const feed: ItemView = { ...drug, name: "Starter feed", category: "feed", unit: "bag", unitKg: 25 };
  let sent: { url: string; method?: string; body: unknown }[];
  const stub = (status = 200) => {
    sent = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        sent.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : null });
        return status === 204
          ? new Response(null, { status })
          : status >= 400
            ? new Response(JSON.stringify({ error: { code: "x", message: "Starter feed has stock history." } }), {
                status,
              })
            : new Response("{}", { status });
      }),
    );
  };

  it("changes the kind and how it's counted, with feed's weight a bag", async () => {
    stub();
    const onSaved = vi.fn();
    render(<ItemSheet item={feed} onClose={vi.fn()} onSaved={onSaved} />, { wrapper });
    fireEvent.change(screen.getByLabelText(/Kg per bag/), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText(/Reorder below/), { target: { value: "4" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Brand A" } });
    fireEvent.click(screen.getByRole("combobox", { name: "Counted in" }));
    fireEvent.click(screen.getByRole("option", { name: "Kilogram" }));
    expect(screen.queryByLabelText(/Kg per/)).toBeNull();
    fireEvent.click(screen.getByRole("combobox", { name: "Kind" }));
    fireEvent.click(screen.getByRole("option", { name: "Litter" }));
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Starter feed saved."));
    expect(sent[0].body).toMatchObject({
      category: "litter",
      unit: "kg",
      unitKg: null,
      reorderLevel: 4,
      notes: "Brand A",
    });
  });

  it("says what's wrong by its field before sending", async () => {
    stub();
    render(<ItemSheet item={feed} onClose={vi.fn()} onSaved={vi.fn()} />, { wrapper });
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Name the item, like Starter feed.")).toBeTruthy();
    expect(sent).toHaveLength(0);
  });

  it("archives it, brings it back, and deletes it, showing a refusal", async () => {
    stub();
    const onSaved = vi.fn();
    render(<ItemSheet item={feed} onClose={vi.fn()} onSaved={onSaved} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /Archive/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Starter feed archived."));
    expect(sent[0].body).toMatchObject({ archived: true, version: 3 });
    cleanup();

    stub();
    render(<ItemSheet item={{ ...feed, archived: true }} onClose={vi.fn()} onSaved={onSaved} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /Unarchive/ }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Starter feed is back in use."));
    cleanup();

    stub(409);
    render(<ItemSheet item={feed} onClose={vi.fn()} onSaved={onSaved} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /Archive/ }));
    expect(await screen.findByText("Starter feed has stock history.")).toBeTruthy();
    cleanup();

    stub(204);
    render(<ItemSheet item={feed} onClose={vi.fn()} onSaved={onSaved} />, { wrapper });
    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    fireEvent.click(screen.getByRole("button", { name: "Delete item" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Starter feed deleted."));
    expect(sent[0]).toMatchObject({ method: "DELETE" });
  });
});
