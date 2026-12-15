// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SetupFlow } from "./setup-flow";
import type { SetupView } from "@/lib/onboarding/setup";
import { browseAs, browseAsComputer, UA } from "@/test/user-agents";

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
  payments: {
    choice: null,
    onlineAllowed: true,
    onlineIn: null,
    bank: null,
    pinSet: false,
    example: {
      kind: "payment",
      currency: "NGN",
      amount: 10_000_000,
      paystackFee: 162_437,
      fowlexCharge: 0,
      feePaidBy: "customer",
      net: 10_000_000,
      total: 10_162_437,
      lines: [],
    } as unknown as SetupView["payments"]["example"],
    farmBank: { bankName: "", accountNumber: "", accountName: "" },
  },
  team: { invites: [], joined: [] },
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
      if (url === "/api/banks")
        return new Response(JSON.stringify([{ code: "058", name: "Guaranty Trust Bank" }]), { status: 200 });
      if (url.startsWith("/api/banks/resolve"))
        return new Response(
          JSON.stringify({
            bankCode: "058",
            bankName: "Guaranty Trust Bank",
            accountNumber: "0123456789",
            accountName: "ADA OBI",
          }),
          { status: 200 },
        );
      calls.push({ url, body });
      if (url === "/api/setup/farm")
        view = { ...view, farm: { id: "f1", name: body.name, state: body.state, address: body.address } };
      if (url === "/api/setup/houses")
        view = {
          ...view,
          houses: (body.houses as { name: string; capacity: number }[]).map((h, i) => ({ ...h, id: `h${i}` })),
        };
      if (url === "/api/auth/signup/confirm") view = { ...view, emailConfirmed: true };
      if (url === "/api/setup/invite")
        view = {
          ...view,
          team: { ...view.team, invites: [...view.team.invites, { email: body.email, role: body.role }] },
        };
      if (url === "/api/setup/skip") view = { ...view, skipped: [...view.skipped, body.screen] };
      return new Response(JSON.stringify({ saved: null, view }), { status: 200 });
    }),
  );
}

Element.prototype.scrollIntoView = () => undefined;
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  browseAsComputer();
});

const heading = () => screen.getByRole("heading", { level: 1 }).textContent;
const press = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const sent = (step: string) => calls.filter((c) => c.url === `/api/setup/${step}`).map((c) => c.body);

describe("setting up the farm on a phone", () => {
  const DONE: SetupView = {
    ...VIEW,
    step: "done",
    payments: { ...VIEW.payments, choice: "manual" },
    farm: { id: "f1", name: "Ikorodu", state: "", address: "" },
    houses: [{ id: "h1", name: "House 1", capacity: 1000 }],
  };

  it("offers the home screen on the done screen, on a phone, with the steps for it", async () => {
    browseAs(UA.iphone26);
    serve(DONE);
    render(<SetupFlow view={DONE} />);
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    press(/Put Fowlex on your home screen/);
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(screen.getByText((_, el) => el?.textContent === "Tap ••• then Share")).toBeTruthy();
    expect(screen.getByText("Keep Open as Web App switched on.")).toBeTruthy();
  });

  it("doesn't on a computer", async () => {
    serve(DONE);
    render(<SetupFlow view={DONE} />);
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    expect(screen.queryByRole("button", { name: /home screen/ })).toBeNull();
  });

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
    await waitFor(() => expect(heading()).toBe("How do customers pay you?"));
    press("Continue");
    expect(screen.getByText("Choose one.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /I'll record payments myself/ }));
    press("Continue");
    await waitFor(() => expect(heading()).toBe("Where should customers send money?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("Who else works with you?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("Ikorodu farm is ready"));
    expect(screen.getByText("2 houses, 2,500 birds in all")).toBeTruthy();
    expect(screen.getByText("You record payments yourself")).toBeTruthy();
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
    expect(sent("prices")).toEqual([{ perBird: 750_000, perKg: null, next: "payments" }]);
    expect(sent("payments")).toEqual([{ choice: "manual", next: "farm-bank" }]);
    expect(sent("skip")).toEqual([
      { screen: "farm-bank", next: "team" },
      { screen: "team", next: "done" },
    ]);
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
    await waitFor(() => expect(heading()).toBe("How do customers pay you?"));
    // Choosing how to be paid can't wait.
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /I'll record payments myself/ }));
    press("Continue");
    await waitFor(() => expect(heading()).toBe("Where should customers send money?"));
    press("Continue");
    await waitFor(() => expect(heading()).toBe("Who else works with you?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    expect(screen.getByText("Your team: skipped")).toBeTruthy();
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
    // Straight on to getting paid: no prices for a farm that doesn't sell birds.
    await waitFor(() => expect(heading()).toBe("How do customers pay you?"));
    fireEvent.click(screen.getByRole("button", { name: /I'll record payments myself/ }));
    press("Continue");
    await waitFor(() => expect(heading()).toBe("Where should customers send money?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("Who else works with you?"));
    press("Skip for now");
    // Setup is finished: no way back.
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

  it("takes payments online: confirms the email first, the bank account named by the bank, a PIN typed twice, then the charges", async () => {
    const start: SetupView = {
      ...VIEW,
      emailConfirmed: false,
      step: "payments",
      farm: { id: "f1", name: "Ikorodu", state: "", address: "" },
      houses: [{ id: "h1", name: "House 1", capacity: 1000 }],
    };
    serve(start);
    render(<SetupFlow view={start} />);
    fireEvent.click(screen.getByRole("button", { name: /Online, through Fowlex/ }));
    press("Continue");
    await waitFor(() => expect(heading()).toBe("First, confirm your email"));
    fireEvent.change(screen.getByLabelText("The 6-digit code"), { target: { value: "123456" } });
    await waitFor(() => expect(heading()).toBe("Which bank account should your money go to?"));
    expect(calls).toContainEqual({ url: "/api/auth/signup/confirm", body: { code: "123456" } });
    press("Use this account");
    expect(screen.getByText(/Choose your bank and enter the 10-digit account number/)).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Bank"));
    fireEvent.click(await screen.findByRole("option", { name: "Guaranty Trust Bank" }));
    fireEvent.change(screen.getByLabelText("Account number"), { target: { value: "0123456789" } });
    expect(await screen.findByText("ADA OBI")).toBeTruthy();
    // The bank's answer reaches the screen a moment after it shows; the button waits while it sends.
    await waitFor(
      () => {
        if (heading() !== "Make a withdrawal PIN") press("Use this account");
        expect(heading()).toBe("Make a withdrawal PIN");
      },
      { timeout: 5000 },
    );
    fireEvent.change(screen.getByLabelText("Your new PIN"), { target: { value: "482915" } });
    fireEvent.change(screen.getByLabelText("Your new PIN again"), { target: { value: "482916" } });
    press("Save my PIN");
    expect(screen.getByText("The two PINs don't match. Type it again.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Your new PIN again"), { target: { value: "482915" } });
    press("Save my PIN");
    await waitFor(() => expect(heading()).toBe("What it costs"));
    expect(screen.getByText(/Customers pay Paystack's small fee on top/)).toBeTruthy();
    press("Got it");
    await waitFor(() => expect(heading()).toBe("Who else works with you?"));
    press("Skip for now");
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    expect(sent("payments")).toEqual([{ choice: "online", next: "bank" }]);
    expect(sent("bank")).toEqual([{ accountNumber: "0123456789", bankCode: "058", next: "pin" }]);
    expect(sent("pin")).toEqual([{ pin: "482915", again: "482915", next: "charges" }]);
  });

  it("invites the team by email with a role in plain words, one after another, then carries on", async () => {
    const start: SetupView = {
      ...VIEW,
      step: "team",
      farm: { id: "f1", name: "Ikorodu", state: "", address: "" },
      houses: [{ id: "h1", name: "House 1", capacity: 1000 }],
      payments: { ...VIEW.payments, choice: "manual" },
    };
    serve(start);
    render(<SetupFlow view={start} />);
    expect(heading()).toBe("Who else works with you?");
    press("Send invite");
    expect(screen.getByText("Enter their email, or skip this for now.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Their email"), { target: { value: "musa@gmail.com" } });
    fireEvent.click(screen.getByLabelText(/Manager/));
    press("Send invite");
    await waitFor(() => expect(screen.getByRole("list", { name: "Invited" }).textContent).toContain("musa@gmail.com"));
    expect((screen.getByLabelText("Invite someone else") as HTMLInputElement).value).toBe("");
    // Once someone's invited, there's nothing to skip.
    expect(screen.queryByRole("button", { name: "Skip for now" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Invite someone else"), { target: { value: "bisi@gmail.com" } });
    press("Send invite");
    await waitFor(() => expect(screen.getByRole("list", { name: "Invited" }).textContent).toContain("bisi@gmail.com"));
    // The button says so, with a tick, for a moment; then it's Continue again.
    expect(screen.getByRole("button", { name: "Invite sent" })).toBeTruthy();
    fireEvent.click(await screen.findByRole("button", { name: "Continue" }, { timeout: 3000 }));
    await waitFor(() => expect(heading()).toBe("Ikorodu is ready"));
    expect(screen.getByText("2 people invited")).toBeTruthy();
    expect(sent("invite")).toEqual([
      { email: "musa@gmail.com", role: "manager", next: "team" },
      { email: "bisi@gmail.com", role: "manager", next: "team" },
    ]);
  });

  it("asks for the email code before inviting anyone", async () => {
    const start: SetupView = {
      ...VIEW,
      emailConfirmed: false,
      step: "team",
      farm: { id: "f1", name: "Ikorodu", state: "", address: "" },
      houses: [{ id: "h1", name: "House 1", capacity: 1000 }],
      payments: { ...VIEW.payments, choice: "manual" },
    };
    serve(start);
    render(<SetupFlow view={start} />);
    expect(heading()).toBe("First, confirm your email");
    press("Send me a new code");
    expect(await screen.findByText("A new code is on its way to ada@gmail.com.")).toBeTruthy();
    press("Confirm");
    expect(screen.getByText("Enter the 6 numbers from the email.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("The 6-digit code"), { target: { value: "654321" } });
    await waitFor(() => expect(heading()).toBe("Who else works with you?"));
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
