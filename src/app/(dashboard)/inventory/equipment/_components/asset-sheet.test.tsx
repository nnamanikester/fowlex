// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AssetSheet } from "./asset-sheet";
import type { AssetView } from "@/lib/assets/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= () => undefined;

const PIECE: AssetView = {
  id: "a1",
  version: 2,
  name: "Generator",
  kind: "generator",
  costKobo: 60_000_000,
  salvageKobo: 0,
  purchasedOn: "2026-01-10",
  usefulLifeMonths: 24,
  notes: "",
  status: "in-use",
  disposedOn: null,
  proceedsKobo: 0,
  expenseId: null,
  bookValueKobo: 32_500_000,
  monthlyKobo: 2_500_000,
};

let sent: { url: string; method?: string; body: unknown }[];
let status = 200;
beforeEach(() => {
  sent = [];
  status = 200;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, method: init?.method, body: init?.body ? JSON.parse(String(init.body)) : null });
      return status === 204
        ? new Response(null, { status })
        : status >= 400
          ? new Response(JSON.stringify({ error: { code: "stale", message: "Someone changed this equipment." } }), {
              status,
            })
          : new Response(JSON.stringify({ id: "a1" }), { status });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const show = (asset: AssetView = PIECE) => {
  const onSaved = vi.fn();
  const onClose = vi.fn();
  render(<AssetSheet asset={asset} today="2026-12-21" onClose={onClose} onSaved={onSaved} onDisposed={vi.fn()} />);
  return { onSaved, onClose };
};

/** Fixing equipment already recorded: the full form stays for putting things right. */
describe("fixing equipment", () => {
  it("changes every field at once, saying what it costs a month", async () => {
    const { onSaved } = show();
    fireEvent.click(screen.getByRole("combobox", { name: "What it is" }));
    fireEvent.click(screen.getByRole("option", { name: "Incubator" }));
    fireEvent.change(screen.getByLabelText("Cost"), { target: { value: "480000" } });
    fireEvent.change(screen.getByLabelText("Bought on"), { target: { value: "2026-02-01" } });
    fireEvent.change(screen.getByLabelText("Lasts (months)"), { target: { value: "48" } });
    fireEvent.change(screen.getByLabelText("Worth at the end"), { target: { value: "0" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Serial 42" } });
    expect(screen.getByText("₦10,000.00")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Generator saved."));
    expect(sent[0].body).toMatchObject({
      kind: "incubator",
      costKobo: 48_000_000,
      purchasedOn: "2026-02-01",
      usefulLifeMonths: 48,
      notes: "Serial 42",
      version: 2,
    });
  });

  it("says what's wrong before sending, and shows a refusal", async () => {
    show();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "" } });
    fireEvent.change(screen.getByLabelText("Lasts (months)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(screen.getByText("Name it, like Perkins generator.")).toBeTruthy();
    expect(sent).toHaveLength(0);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Generator" } });
    fireEvent.change(screen.getByLabelText("Lasts (months)"), { target: { value: "24" } });
    status = 409;
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    expect(await screen.findByText("Someone changed this equipment.")).toBeTruthy();
  });

  it("deletes one added by hand, and keeps the cost and day of one bought through an expense", async () => {
    const { onSaved } = show();
    fireEvent.click(screen.getByRole("button", { name: /Delete/ }));
    status = 204;
    fireEvent.click(screen.getByRole("button", { name: "Delete equipment" }));
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Generator deleted."));
    expect(sent[0]).toMatchObject({ url: "/api/assets/a1", method: "DELETE" });
    cleanup();

    show({ ...PIECE, expenseId: "e1" });
    expect((screen.getByLabelText("Cost") as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText("From its expense")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Delete/ })).toBeNull();
  });

  it("closes the whole thing once sold or scrapped is closed", () => {
    const { onClose } = show();
    fireEvent.click(screen.getByRole("button", { name: "Sold or scrapped" }));
    fireEvent.click(screen.getByRole("button", { name: /^Scrapped/ }));
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect(screen.getByRole("heading", { name: "What happened to Generator?" })).toBeTruthy();
    fireEvent.click(screen.getAllByRole("button", { name: "Close" }).at(-1)!);
    expect(onClose).toHaveBeenCalled();
  });
});
