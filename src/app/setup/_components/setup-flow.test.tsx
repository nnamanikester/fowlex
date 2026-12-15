// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SetupFlow } from "./setup-flow";
import type { SetupView } from "@/lib/onboarding/setup";

const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh, push: vi.fn() }) }));
vi.mock("next/image", () => ({ default: (p: { alt: string }) => <span>{p.alt}</span> }));

const VIEW: SetupView = {
  businessName: "Sunrise Poultry",
  planName: "Growth",
  keeps: ["broilers"],
  email: "ada@gmail.com",
  emailConfirmed: true,
  step: "farm-name",
  skipped: [],
  needsPayment: false,
  pay: null,
  states: ["Lagos", "Ogun", "Oyo"],
  farm: null,
  houses: [],
  items: [
    { name: "Starter feed", category: "feed", unit: "bag", added: false },
    { name: "Diesel", category: "fuel", unit: "litre", added: false },
  ],
  categories: [
    { key: "feed", name: "Feed", on: true },
    { key: "rent", name: "Rent", on: true },
  ],
  prices: { perBird: null, perKg: null },
};

type Call = { url: string; body: Record<string, unknown> | undefined };
let calls: Call[] = [];
/** The server, as far as the screens need it: each answer saved, the view updated from it. */
function serve(start: SetupView = VIEW) {
  calls = [];
  let view = { ...start };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, body });
      if (url === "/api/setup/farm")
        view = { ...view, farm: { id: "f1", name: body.name, state: body.state, address: body.address } };
      if (url === "/api/setup/houses")
        view = {
          ...view,
          houses: (body.houses as { name: string; capacity: number }[]).map((h, i) => ({ ...h, id: `h${i}` })),
        };
      if (url === "/api/setup/skip") view = { ...view, skipped: [...view.skipped, body.screen] };
      return new Response(JSON.stringify({ saved: null, view }), { status: 200 });
    }),
  );
}

Element.prototype.scrollIntoView = () => undefined;
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
});

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const sent = (step: string) => calls.filter((c) => c.url === `/api/setup/${step}`).map((c) => c.body);

describe("setting up the farm on a phone", () => {
  it("finishing setup gives a farm with houses, stock items, categories and a price list, and the Overview opens on it", async () => {
    window.innerWidth = 390;
    serve();
    render(<SetupFlow view={VIEW} />);
    expect(heading()).toBe("What's your farm called?");
    // The business's name to start from.
    expect((screen.getByLabelText("Farm name") as HTMLInputElement).value).toBe("Sunrise Poultry");
    fireEvent.change(screen.getByLabelText("Farm name"), { target: { value: "Ikorodu farm" } });
    press("Continue");
    await waitFor(() => expect(heading()).toBe("Which state is Ikorodu farm in?"));
    press("Continue");
    expect(screen.getByText("Choose the state.")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("State"));
    // The placeholder says what to do; it is not a choice.
    expect(screen.getByText("Choose the state")).toBeTruthy();
    expect(screen.queryByRole("option", { name: "Choose the state" })).toBeNull();
    fireEvent.click(screen.getByRole("option", { name: "Lagos" }));
    press("Continue");
    await waitFor(() => expect(heading()).toBe("Where is it?"));
    press("Leave it empty");
    await waitFor(() => expect(heading()).toBe("How many houses (pens) are on this farm?"));
    fireEvent.click(screen.getByRole("button", { name: "One more house" }));
    press("Continue");
    expect(heading()).toBe("Name your houses");
    fireEvent.change(screen.getByLabelText("House 2: name"), { target: { value: "Layer pen" } });
    fireEvent.change(screen.getAllByLabelText("Birds it holds")[0], { target: { value: "1,500" } });
    press("Continue");
    await waitFor(() => expect(heading()).toBe("What do you buy for the farm?"));
    // Ticked for you; untick what you don't use.
    fireEvent.click(screen.getByLabelText(/Diesel/));
    press("Add 1 item");
    await waitFor(() => expect(heading()).toBe("What do you spend money on?"));
    fireEvent.click(screen.getByLabelText(/Rent/));
    press("Use these");
    await waitFor(() => expect(heading()).toBe("What do you sell your birds at?"));
    fireEvent.change(screen.getByLabelText("Price for one bird"), { target: { value: "7500" } });
    press("Save prices");
    await waitFor(() => expect(heading()).toBe("Ikorodu farm is ready"));
    expect(screen.getByText("2 houses, 2,500 birds in all")).toBeTruthy();
    press("Open my farm");
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));

    expect(sent("farm").at(-1)).toEqual({ name: "Ikorodu farm", state: "Lagos", address: "", next: "houses-count" });
    expect(sent("houses")).toEqual([
      {
        houses: [
          { name: "House 1", capacity: 1500 },
          { name: "Layer pen", capacity: 1000 },
        ],
        next: "stock",
      },
    ]);
    expect(sent("stock")).toEqual([{ items: ["Starter feed"], next: "categories" }]);
    expect(sent("categories")).toEqual([{ categories: ["feed"], next: "prices" }]);
    expect(sent("prices")).toEqual([{ perBird: 750_000, perKg: null, next: "done" }]);
    expect(sent("finish")).toEqual([undefined]);
  });

  it("lets the optional screens wait, and says so at the end", async () => {
    const start: SetupView = {
      ...VIEW,
      step: "stock",
      farm: { id: "f1", name: "Ikorodu", state: "", address: "" },
      houses: [{ id: "h1", name: "House 1", capacity: 1000 }],
    };
    serve(start);
    render(<SetupFlow view={start} />);
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("What do you spend money on?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("What do you sell your birds at?"));
    press("Save prices");
    expect(screen.getByText("Enter a price, or skip this for now.")).toBeTruthy();
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    expect(screen.getByText("Stock items: skipped")).toBeTruthy();
    expect(screen.getByText("Prices: skipped")).toBeTruthy();
    // Back one screen.
    fireEvent.click(screen.queryByRole("button", { name: "Back" }) ?? document.body);
  });

  it("has no prices screen for a farm that doesn't sell birds, and no skip on the required ones", async () => {
    const start: SetupView = {
      ...VIEW,
      keeps: ["layers"],
      step: "categories",
      farm: { id: "f1", name: "Ikorodu", state: "", address: "" },
      houses: [{ id: "h1", name: "House 1", capacity: 1000 }],
    };
    serve(start);
    render(<SetupFlow view={start} />);
    press("Back");
    expect(heading()).toBe("What do you buy for the farm?");
    // Named for what it keeps.
    expect(screen.getByText(/what most layer farms buy/)).toBeTruthy();
    press("Back");
    expect(heading()).toBe("Name your house");
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
    press("Continue");
    await waitFor(() => expect(heading()).toBe("What do you buy for the farm?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("What do you spend money on?"));
    press("Use these");
    // Straight on to done: no prices for a farm that doesn't sell birds. Setup is finished: no way back.
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
  });

  it("offers a long business name as a suggestion rather than cutting it off in the field", async () => {
    serve();
    const long = "Sunrise Poultry and Livestock Farms Limited";
    render(<SetupFlow view={{ ...VIEW, businessName: long }} />);
    expect((screen.getByLabelText("Farm name") as HTMLInputElement).value).toBe("");
    fireEvent.click(screen.getByRole("button", { name: long }));
    expect((screen.getByLabelText("Farm name") as HTMLInputElement).value).toBe(long);
    expect(screen.queryByRole("button", { name: long })).toBeNull();
  });

  it("asks for the plan to be paid before anything else, and goes to Paystack for it", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ url: "https://checkout.paystack.com/x" }), { status: 200 })),
    );
    render(
      <SetupFlow
        view={{ ...VIEW, needsPayment: true, pay: { kind: "pay", plan: "growth", interval: "monthly", farms: 1 } }}
      />,
    );
    expect(heading()).toBe("Pay for Growth");
    press("Pay now");
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/x"));
  });
});
