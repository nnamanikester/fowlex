// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AddItemFlow } from "./add-item-flow";
import { setActingFarm } from "@/lib/farms/acting";
import { WorkspaceProvider } from "@/lib/workspace";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

Element.prototype.scrollIntoView ??= () => undefined;

const FARMS = [
  { id: "f1", name: "North site", state: "Ogun" },
  { id: "f2", name: "South site", state: "Oyo" },
];

let sent: { url: string; headers: Record<string, string>; body: Record<string, unknown> }[];
let answer: (body: Record<string, unknown>) => Response;
beforeEach(() => {
  sent = [];
  answer = (body) => new Response(JSON.stringify({ ...body, id: "i".repeat(24) }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, headers: (init?.headers ?? {}) as Record<string, string>, body });
      return answer(body);
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  setActingFarm(null);
});

const show = (allFarms = false) => {
  const onAdded = vi.fn();
  const onClose = vi.fn();
  render(
    <WorkspaceProvider
      me={{ id: "u1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      farms={FARMS}
      farmId="f1"
      allFarms={allFarms}
      canSeeAll
      batches={[]}
    >
      <AddItemFlow onClose={onClose} onAdded={onAdded} />
    </WorkspaceProvider>,
  );
  return { onAdded, onClose };
};
const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const name = (value: string) => fireEvent.change(screen.getByLabelText("Name"), { target: { value } });

describe("adding an item with no signal", () => {
  it("says it will be in the store once it sends, never that it's there", async () => {
    Object.defineProperty(navigator, "onLine", { configurable: true, get: () => false });
    try {
      const { onAdded } = show();
      name("Wood shavings");
      tap(/Next/);
      tap(/^Feed/);
      tap("Save");
      await waitFor(() => expect(onAdded).toHaveBeenCalled());
      expect(sent).toEqual([]);
      expect(screen.getByRole("heading", { name: "Saved on this phone" })).toBeTruthy();
      expect(screen.getByText(/^Wood shavings will be in the store once it sends/)).toBeTruthy();
      expect(screen.queryByText(/Wood shavings is in the store/)).toBeNull();
      expect(screen.queryByRole("link", { name: "Say how much there is" })).toBeNull();
    } finally {
      Object.defineProperty(navigator, "onLine", { configurable: true, get: () => true });
    }
  });
});

describe("adding an item to the store", () => {
  it("adds a new feed item in three taps: its name, Feed, Save (the plan's check)", async () => {
    const { onAdded } = show();
    // Name, kind, check: the same three for every kind, so the total is known from the start.
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
    expect(heading("What's it called?")).toBeTruthy();
    name("Broiler starter");
    tap(/Next/); // 1
    expect(heading("What kind of thing is Broiler starter?")).toBeTruthy();
    // The unit follows the kind, said under each.
    expect(screen.getByRole("button", { name: /^Feed.*Counted in 25 kg bags/ })).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Vaccines.*Counted in vials/ })).toBeTruthy();
    tap(/^Feed/); // 2
    expect(screen.getByText("Broiler starter goes in the store as feed, counted in 25 kg bags.")).toBeTruthy();
    tap("Save"); // 3
    await waitFor(() => expect(onAdded).toHaveBeenCalled());
    expect(sent).toEqual([
      expect.objectContaining({
        url: "/api/inventory/items",
        body: {
          name: "Broiler starter",
          category: "feed",
          unit: "bag",
          unitKg: 25,
          reorderLevel: null,
          withdrawalDays: null,
          notes: "",
          // Made on the phone, so a resend (or an add with no signal) is the same one.
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          requestId: expect.any(String),
        },
      }),
    ]);
    expect(screen.getByText(/Broiler starter is in the store, with nothing in stock yet/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Say how much there is" }).getAttribute("href")).toBe(
      `/inventory/${"i".repeat(24)}`,
    );
  });

  it("chooses the kind the name says, and keeps each answer going back", () => {
    show();
    tap(/Next/);
    expect(screen.getByText("Name the item, like Starter feed.")).toBeTruthy();
    name("Gumboro vaccine");
    tap(/Next/);
    expect(screen.getByRole("button", { name: /^Vaccines/ }).getAttribute("aria-pressed")).toBe("true");
    // Chosen already: Next goes on.
    tap(/Next/);
    expect(screen.getByText("Gumboro vaccine goes in the store as vaccines, counted in vials.")).toBeTruthy();
    tap("Back");
    tap("Back");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Gumboro vaccine");
  });

  it("keeps the rare things under More detail: how it's counted, a reminder, the withdrawal days, notes", async () => {
    show();
    name("Tylosin");
    tap(/Next/);
    tap(/^Drugs/);
    expect(screen.queryByLabelText("Days before birds can be sold for meat")).toBeNull();
    tap("More detail");
    fireEvent.click(screen.getByRole("combobox", { name: "Counted in" }));
    fireEvent.click(screen.getByRole("option", { name: "Bottle" }));
    fireEvent.change(screen.getByLabelText(/Tell me when it's below \(bottles\)/), { target: { value: "2" } });
    fireEvent.change(screen.getByLabelText("Days before birds can be sold for meat"), { target: { value: "5 days" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Top shelf" } });
    expect(
      screen.getByText(
        "Tylosin goes in the store as drugs, counted in bottles. Fowlex says when it's below 2 bottles.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      category: "medication",
      unit: "bottle",
      reorderLevel: 2,
      withdrawalDays: 5,
      notes: "Top shelf",
    });
  });

  it("goes back to the name when the store already has one", async () => {
    answer = () =>
      new Response(
        JSON.stringify({ error: { code: "duplicate", message: "Starter feed is already in stock.", field: "name" } }),
        { status: 409 },
      );
    show();
    name("Starter feed");
    tap(/Next/);
    tap(/Next/);
    tap("Save");
    expect(await screen.findByText("Starter feed is already in stock.")).toBeTruthy();
    expect(heading("What's it called?")).toBeTruthy();
  });

  it("asks whose store it is while every farm is in view, and sends it there", async () => {
    show(true);
    expect(heading("Which farm's store is it for?")).toBeTruthy();
    tap(/South site/);
    name("Wood shavings");
    tap(/Next/);
    tap(/Next/); // Litter, from the name: counted, never asked whether it's logged every day.
    expect(screen.getByText("Wood shavings goes in the store as litter, counted in bags.")).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].headers["x-fowlex-farm"]).toBe("f2");
    expect(sent[0].body).toMatchObject({ category: "litter" });
    expect(sent[0].body).not.toHaveProperty("logDaily");
  });
});
