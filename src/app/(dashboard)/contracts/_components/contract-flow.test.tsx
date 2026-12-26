// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContractFlow } from "./contract-flow";
import type { TemplateView, UsualTerms } from "@/lib/contracts/service";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-25";
const GRILL = "a".repeat(24);
const SUYA = "b".repeat(24);
const customers = [
  { id: GRILL, name: "The Grill", termsDays: 7 },
  { id: SUYA, name: "Suya Spot", termsDays: 30 },
];
const USUAL: UsualTerms = {
  number: "CON-2026-0003",
  customerId: SUYA,
  pricing: "perKg",
  priceKobo: 320_000,
  minBirds: 200,
  minPer: "week",
  deliveryEvery: "weekly",
  termsDays: 14,
  months: 12,
};
const LOUNGES: TemplateView = {
  id: "t1",
  name: "Lounges, monthly",
  pricing: "perBird",
  priceKobo: 850_000,
  minBirds: null,
  minPer: "month",
  deliveryEvery: "monthly",
  termsDays: 0,
  months: 6,
};

let sent: { url: string; body: Record<string, unknown> }[] = [];
let refuse: { status: number; code: string; message: string; field?: string } | null = null;
beforeEach(() => {
  sent = [];
  refuse = null;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/help")) return Response.json({});
      if (url.startsWith("/api/uploads")) return Response.json({ url: "https://blob/x.pdf", name: "signed.pdf" });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, body });
      if (refuse) return Response.json({ error: refuse }, { status: refuse.status });
      return Response.json({ id: "k1", number: "CON-2026-0004", customerName: "The Grill" }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
function show(over: Partial<React.ComponentProps<typeof ContractFlow>> = {}) {
  const calls = { onSaved: vi.fn(), onClose: vi.fn() };
  render(<ContractFlow customers={customers} templates={[]} today={TODAY} {...calls} {...over} />);
  return calls;
}

describe("writing a contract, one question at a time", () => {
  it("asks four questions (customer, price, how often, how long), then the sentence and Make it active", async () => {
    const { onSaved } = show({ usual: USUAL });
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(heading("Who is the contract with?")).toBeTruthy();
    tap(/^The Grill/);

    expect(heading("What price did you agree?")).toBeTruthy();
    // The last contract's terms are chosen already.
    const usual = screen.getByRole("button", { name: /^₦3,200 a kg/ });
    expect(usual.textContent).toContain("Like CON‑2026‑0003: every week, 12 months · Usually this");
    expect(usual.getAttribute("aria-pressed")).toBe("true");
    expect((screen.getByLabelText("Price a kg") as HTMLInputElement).value).toBe("3,200.00");
    tap(/^Next/);

    expect(heading("How often do they take birds?")).toBeTruthy();
    tap(/^Every week/);
    expect(heading("For how long?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^12 months/ }).textContent).toBe(
      "12 monthsTo 24 Dec 2027 · Usually this",
    );
    tap(/^12 months/);

    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expect(heading("Is this what you agreed?")).toBeTruthy();
    expect(
      screen.getByText(
        "The Grill buys at ₦3,200 a kg, delivered every week, for 12 months: 25 Dec to 24 Dec 2027. At least 200 birds a week. Each invoice is due in 7 days.",
      ),
    ).toBeTruthy();
    tap("Make it active");
    await waitFor(() =>
      expect(onSaved).toHaveBeenCalledWith(
        "CON-2026-0004 is active: The Grill's orders use its price.",
        expect.anything(),
      ),
    );
    expect(sent).toEqual([
      {
        url: "/api/contracts",
        body: {
          customerId: GRILL,
          pricing: "perKg",
          priceKobo: 320_000,
          minBirds: 200,
          minPer: "week",
          deliveryEvery: "weekly",
          termsDays: 7,
          startDate: TODAY,
          endDate: "2027-12-24",
          reviewOn: null,
          notes: "",
          document: null,
          activate: true,
          // Made on the phone, so a resend (or an add with no signal) is the same one.
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it("from a customer's page starts at the price; a template fills every term a tap", async () => {
    show({
      customerId: SUYA,
      templates: [LOUNGES, { ...LOUNGES, id: "t2", name: "Same as usual", ...USUAL }],
      usual: USUAL,
    });
    // A template with the last contract's terms isn't chosen as well.
    expect(screen.getAllByRole("button", { pressed: true }).map((b) => b.textContent)).toEqual([
      expect.stringContaining("Like CON"),
    ]);
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    expect(heading("What price did you agree?")).toBeTruthy();
    tap(/^₦8,500 a bird/);
    expect((screen.getByLabelText("Price a bird") as HTMLInputElement).value).toBe("8,500.00");
    tap(/^Next/);
    expect(screen.getByRole("button", { name: /^Every month/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Every month/);
    tap(/^6 months/);
    expect(
      screen.getByText(
        "Suya Spot buys at ₦8,500 a bird, delivered every month, for 6 months: 25 Dec to 24 Jun 2027. They pay on delivery.",
      ),
    ).toBeTruthy();
  });

  it("takes a price typed in, its own end day, the rest in More detail, and saves a draft", async () => {
    const { onSaved } = show({ customerId: GRILL });
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type the price you agreed.");
    fireEvent.click(screen.getByRole("radio", { name: "Per bird" }));
    fireEvent.change(screen.getByLabelText("Price a bird"), { target: { value: "9000" } });
    tap(/^Next/);
    tap(/^When they order/);
    tap(/^Until another day/);
    fireEvent.change(screen.getByLabelText("The last day it applies"), { target: { value: "2027-03-31" } });
    tap(/^Next/);
    expect(
      screen.getByText(
        "The Grill buys at ₦9,000 a bird, delivered when they order, until 31 Mar 2027: 25 Dec to 31 Mar 2027. Each invoice is due in 7 days.",
      ),
    ).toBeTruthy();

    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("It starts"), { target: { value: "2027-01-01" } });
    fireEvent.change(screen.getByLabelText("The fewest birds they take"), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("radio", { name: "a month" }));
    tap("14 days");
    fireEvent.change(screen.getByLabelText("Prices can be reviewed on"), { target: { value: "2027-02-01" } });
    fireEvent.change(screen.getByLabelText(/^Notes/), { target: { value: "Gate 2" } });
    fireEvent.click(screen.getByRole("switch", { name: "Keep these terms as a template" }));
    tap("Not signed yet? Save it as a draft");
    expect(screen.getAllByRole("alert").at(-1)?.textContent).toBe("Name the template, or turn it off.");
    fireEvent.change(screen.getByLabelText("Template name"), { target: { value: "Grill style" } });
    tap("Not signed yet? Save it as a draft");

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("CON-2026-0004 saved as a draft.", expect.anything()));
    expect(sent[0].body).toEqual({
      customerId: GRILL,
      pricing: "perBird",
      priceKobo: 900_000,
      minBirds: 50,
      minPer: "month",
      deliveryEvery: "as-needed",
      termsDays: 14,
      startDate: "2027-01-01",
      endDate: "2027-03-31",
      reviewOn: "2027-02-01",
      notes: "Gate 2",
      document: null,
      activate: false,
      saveAsTemplate: "Grill style",
      id: expect.stringMatching(/^[0-9a-f]{24}$/),
      requestId: expect.any(String),
    });
  });

  it("keeps the length when the start moves, and keeps every answer going back", () => {
    show({ customerId: GRILL, usual: USUAL });
    tap(/^Next/);
    tap(/^Every two weeks/);
    tap(/^3 months/);
    tap(/More detail/);
    fireEvent.change(screen.getByLabelText("It starts"), { target: { value: "2027-01-10" } });
    expect(screen.getByText(/for 3 months: 10 Jan 2027 to 9 Apr 2027/)).toBeTruthy();
    tap("Back");
    expect(screen.getByRole("button", { name: /^3 months/ }).getAttribute("aria-pressed")).toBe("true");
    tap("Back");
    expect(screen.getByRole("button", { name: /^Every two weeks/ }).getAttribute("aria-pressed")).toBe("true");
  });

  it("says why the server refused, so it can be saved as a draft instead", async () => {
    refuse = {
      status: 409,
      code: "overlap",
      message: "The Grill already has CON-2026-0001 running then. End it first, or save this as a draft.",
    };
    show({ customerId: GRILL, usual: USUAL });
    tap(/^Next/);
    tap(/^Every week/);
    tap(/^12 months/);
    tap("Make it active");
    expect(await screen.findByText(/already has CON-2026-0001 running/)).toBeTruthy();
    expect(heading("Is this what you agreed?")).toBeTruthy();
  });
});
