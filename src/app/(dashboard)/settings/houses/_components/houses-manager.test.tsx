// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { nextHouseName } from "./house-flow";
import { HousesManager } from "./houses-manager";
import type { HouseView } from "@/lib/houses/service";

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

const ONE = {
  id: "h1",
  name: "House 1",
  capacity: 2000,
  floorAreaSqm: null,
  system: "deep-litter",
  ventilation: "open-sided",
  status: "active",
  notes: "",
  version: 3,
} as unknown as HouseView;

function server() {
  const sent: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url === "/api/help/screens") return new Response(JSON.stringify({ screens: {} }));
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      sent.push({ url, method: init?.method ?? "GET", body });
      if (url === "/api/houses/h1" && init?.method === "DELETE")
        return new Response(
          JSON.stringify({ error: { code: "in_use", message: "House 1 has held batches. Mark it retired instead." } }),
          { status: 409 },
        );
      return new Response(JSON.stringify({ ...body, id: "h2" }), { status: 201 });
    }),
  );
  return sent;
}

beforeEach(() => {
  router.refresh.mockReset();
  toast.success.mockReset();
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("HousesManager", () => {
  it("adds a house in three questions: the next name a tap, its size, how birds are kept", async () => {
    const sent = server();
    render(<HousesManager houses={[ONE]} density={10} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Add house/ })[0]);
    const sheet = screen.getByRole("dialog");
    expect(within(sheet).getByText("Step 1 of 3")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: "House 2" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));

    expect(screen.getByRole("heading", { name: "How many birds does House 2 hold?" })).toBeTruthy();
    // The last house's size to start with, the usual counts a tap each.
    expect((screen.getByLabelText("Birds it holds") as HTMLInputElement).value).toMatch(/^2,?000$/);
    fireEvent.click(within(screen.getByRole("group", { name: "Quick counts" })).getByRole("button", { name: "5,000" }));
    fireEvent.click(within(sheet).getByRole("button", { name: /Next/ }));

    expect(screen.getByRole("button", { name: /Deep litter/ }).textContent).toContain("Usually this");
    fireEvent.click(screen.getByRole("button", { name: /Slatted floor/ }));
    expect(sheet.querySelector("[data-confirm]")!.textContent).toBe(
      "Add House 2, holding 5,000 birds on slatted floor, open-sided.",
    );
    fireEvent.click(within(sheet).getByRole("button", { name: "Add House 2" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("House 2 added."));
    expect(sent).toEqual([
      {
        url: "/api/houses",
        method: "POST",
        body: {
          name: "House 2",
          capacity: 5000,
          floorAreaSqm: null,
          system: "slatted",
          ventilation: "open-sided",
          status: "active",
          notes: "",
          // Made on the phone, so a resend (or an add with no signal) is the same one.
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it("won't go on without a name or a size", async () => {
    const sent = server();
    render(<HousesManager houses={[]} density={10} />);
    fireEvent.click(screen.getAllByRole("button", { name: /Add (a )?house/ })[0]);
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Give the house a name, like House 1.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("The house's name"), { target: { value: "Pen A" } });
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(await screen.findByText("Enter how many birds it holds, as a whole number.")).toBeTruthy();
    expect(sent).toEqual([]);
  });

  it("changes a house one answer at a time", async () => {
    const sent = server();
    render(<HousesManager houses={[ONE]} density={10} />);
    fireEvent.click(screen.getByRole("button", { name: /House 1, 2,000 birds/ }));
    fireEvent.click(screen.getByRole("button", { name: /^In use\s*In use/ }));
    fireEvent.click(screen.getByRole("button", { name: /Under maintenance/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("House 1 saved."));
    expect(sent[0]).toMatchObject({
      url: "/api/houses/h1",
      method: "PATCH",
      body: { name: "House 1", status: "maintenance", version: 3 },
    });
  });

  it("suggests a size from the floor area", async () => {
    const sent = server();
    render(<HousesManager houses={[ONE]} density={10} />);
    fireEvent.click(screen.getByRole("button", { name: /House 1, 2,000 birds/ }));
    fireEvent.click(screen.getByRole("button", { name: /^Holds/ }));
    fireEvent.change(screen.getByLabelText(/Floor area/), { target: { value: "150" } });
    fireEvent.click(screen.getByRole("button", { name: /Use it/ }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(sent[0]).toMatchObject({ body: { capacity: 1500, floorAreaSqm: 150 } }));
  });

  it("says why a house that held batches can't be deleted", async () => {
    server();
    render(<HousesManager houses={[ONE]} density={10} />);
    fireEvent.click(screen.getByRole("button", { name: /House 1, 2,000 birds/ }));
    fireEvent.click(screen.getByRole("button", { name: /Delete this house/ }));
    const confirm = await screen.findByRole("heading", { name: "Delete House 1?" });
    fireEvent.click(within(confirm.closest("dialog")!).getByRole("button", { name: "Delete house" }));
    expect(await screen.findByText("House 1 has held batches. Mark it retired instead.")).toBeTruthy();
  });

  it("names the next house after the ones there", () => {
    expect(nextHouseName([])).toBe("House 1");
    expect(nextHouseName([{ name: "House 1" }, { name: "house 3" }])).toBe("House 4");
    expect(nextHouseName([{ name: "Pen A" }, { name: "House 3" }])).toBe("House 4");
  });
});
