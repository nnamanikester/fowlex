// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CustomerFlow } from "./customer-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

let sent: { url: string; body: Record<string, unknown> }[] = [];
let refuse: { status: number; code: string; message: string; field?: string } | null = null;
beforeEach(() => {
  sent = [];
  refuse = null;
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/help")) return new Response("{}", { status: 200 });
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, body });
      if (refuse) return new Response(JSON.stringify({ error: refuse }), { status: refuse.status });
      return new Response(JSON.stringify({ id: "c1", name: body.name }), { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
function show() {
  const calls = { onSaved: vi.fn(), onClose: vi.fn() };
  render(<CustomerFlow defaultTermsDays={14} {...calls} />);
  return calls;
}

describe("adding a customer, one question at a time", () => {
  it("is their name and phone in two screens, then saved as the old form saved it", async () => {
    const { onSaved } = show();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect(heading("What's the customer's name?")).toBeTruthy();
    type("The customer's name", "  The Grill   Lounge ");
    tap(/^Next/);

    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    expect(heading("The Grill Lounge's phone number?")).toBeTruthy();
    type("Phone number", "0803 123 4567");
    expect(
      screen.getByText("Add The Grill Lounge as a customer, on 0803 123 4567. They have 14 days to pay an invoice."),
    ).toBeTruthy();
    tap("Add The Grill Lounge");

    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("The Grill Lounge added.", expect.anything()));
    expect(sent).toEqual([
      {
        url: "/api/customers",
        body: {
          name: "The Grill Lounge",
          type: "other",
          contactName: "",
          phone: "0803 123 4567",
          email: "",
          address: "",
          creditLimitKobo: null,
          termsDays: 14,
          notes: "",
          // Made on the phone, so a resend (or an add with no signal) is the same one.
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it("asks for a name before going on, and keeps every answer going back", () => {
    show();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Enter the customer's name.");
    type("The customer's name", "Mama Chi");
    tap(/^Next/);
    type("Phone number", "0803 123 4567");
    tap("Back");
    expect((screen.getByLabelText("The customer's name") as HTMLInputElement).value).toBe("Mama Chi");
    tap(/^Next/);
    expect((screen.getByLabelText("Phone number") as HTMLInputElement).value).toBe("0803 123 4567");
  });

  it("saves with no phone, and refuses one that isn't a number", () => {
    show();
    type("The customer's name", "Mama Chi");
    tap(/^Next/);
    expect(screen.getByText("Add Mama Chi as a customer. They have 14 days to pay an invoice.")).toBeTruthy();
    type("Phone number", "12");
    tap("Add Mama Chi");
    expect(screen.getByRole("alert").textContent).toBe("Enter a Nigerian number, like 0803 123 4567.");
    expect(sent).toEqual([]);
  });

  it("keeps the rest in More detail, said in the sentence, and the kind for next time", async () => {
    const { onSaved } = show();
    type("The customer's name", "Suya Spot");
    tap(/^Next/);
    tap(/More detail/);
    tap("Lounge or bar");
    type(/^Email/, "suya@spot.ng");
    tap("On delivery");
    type(/^Most they may owe/, "50000");
    expect(
      screen.getByText(
        "Add Suya Spot as a customer. They pay on delivery. They may owe up to ₦50,000 at once. Invoices go to suya@spot.ng.",
      ),
    ).toBeTruthy();
    tap("Add Suya Spot");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0].body).toMatchObject({
      type: "lounge",
      email: "suya@spot.ng",
      termsDays: 0,
      creditLimitKobo: 5_000_000,
    });

    cleanup();
    show();
    type("The customer's name", "Bar Two");
    tap(/^Next/);
    tap(/More detail/);
    expect(screen.getByRole("button", { name: "Lounge or bar" }).getAttribute("aria-pressed")).toBe("true");
  });

  it("opens More detail on a mistake there, and says the server's refusal", async () => {
    show();
    type("The customer's name", "Suya Spot");
    tap(/^Next/);
    tap(/More detail/);
    type(/^Email/, "not an email");
    tap(/More detail/);
    tap("Add Suya Spot");
    expect(screen.getAllByRole("alert").map((a) => a.textContent)).toEqual([
      "Enter a valid email.",
      "Enter a valid email.",
    ]);
    expect((screen.getByLabelText(/^Email/) as HTMLInputElement).value).toBe("not an email");

    type(/^Email/, "");
    refuse = { status: 409, code: "duplicate", message: "Suya Spot is already a customer.", field: "name" };
    tap("Add Suya Spot");
    // A refusal about the name goes back to the name.
    expect(await screen.findByRole("heading", { name: "What's the customer's name?" })).toBeTruthy();
    expect(screen.getByRole("alert").textContent).toBe("Suya Spot is already a customer.");
  });
});
