// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SupplierFlow, suppliesWords } from "./supplier-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const FOUND = { bankCode: "058", bankName: "GTBank", accountNumber: "0123456789", accountName: "ADA OBI" };
let sent: { url: string; body: Record<string, unknown> }[] = [];
beforeEach(() => {
  sent = [];
  Element.prototype.scrollIntoView = vi.fn();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      if (url.startsWith("/api/help")) return Response.json({});
      if (url.startsWith("/api/banks/resolve")) return Response.json(FOUND);
      if (url.startsWith("/api/banks")) return Response.json([{ code: "058", name: "GTBank" }]);
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, body });
      return Response.json({ id: "s1", name: body.name }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const type = (label: string | RegExp, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
function show() {
  const calls = { onSaved: vi.fn(), onClose: vi.fn() };
  render(<SupplierFlow {...calls} />);
  return calls;
}

describe("adding a supplier, one question at a time", () => {
  it("is their name and phone in two screens, then saved as the old form saved it", async () => {
    const { onSaved } = show();
    expect(screen.getByRole("heading", { name: "What's the supplier's name?" })).toBeTruthy();
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    type("The supplier's name", "Feed mill");
    fireEvent.keyDown(screen.getByLabelText("The supplier's name"), { key: "Enter" });

    expect(screen.getByText("Step 2 of 2")).toBeTruthy();
    type("Phone number", "+2348031234567");
    expect(screen.getByText("Add Feed mill as a supplier, on 0803 123 4567.")).toBeTruthy();
    tap("Add Feed mill");
    await waitFor(() => expect(onSaved).toHaveBeenCalledWith("Feed mill added.", expect.anything()));
    expect(sent).toEqual([
      {
        url: "/api/suppliers",
        body: {
          name: "Feed mill",
          supplies: [],
          contactName: "",
          phone: "+2348031234567",
          email: "",
          address: "",
          notes: "",
          bank: null,
          // Made on the phone, so a resend (or an add with no signal) is the same one.
          id: expect.stringMatching(/^[0-9a-f]{24}$/),
          requestId: expect.any(String),
        },
      },
    ]);
  });

  it("keeps what they supply and their bank account in More detail, said in the sentence", async () => {
    const { onSaved } = show();
    type("The supplier's name", "Amo hatchery");
    tap(/^Next/);
    tap(/More detail/);
    tap("Day-old chicks");
    tap("Feed");
    fireEvent.click(await screen.findByRole("combobox", { name: "Bank" }));
    fireEvent.click(await screen.findByRole("option", { name: "GTBank" }));
    type("Account number", "0123456789");
    // Waiting for the bank to name it: not saved yet.
    tap("Add Amo hatchery");
    expect(screen.getAllByRole("alert").at(-1)?.textContent).toBe("Wait for the bank to name the account.");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 300));
    });
    expect(
      screen.getByText(
        "Add Amo hatchery as a supplier. They supply day-old chicks and feed. Pay them to ADA OBI, GTBank ••••6789.",
      ),
    ).toBeTruthy();
    tap("Add Amo hatchery");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0].body).toMatchObject({ supplies: ["chicks", "feed"], bank: FOUND });
  });

  it("asks for a name, and refuses a phone that isn't a number", () => {
    show();
    tap(/^Next/);
    expect(screen.getByRole("alert").textContent).toBe("Enter the supplier's name.");
    type("The supplier's name", "Vet");
    tap(/^Next/);
    type("Phone number", "12");
    tap("Add Vet");
    expect(screen.getByRole("alert").textContent).toBe("Enter a Nigerian number, like 0803 123 4567.");
    expect(sent).toEqual([]);
  });

  it("says what they supply as people do", () => {
    expect(suppliesWords([])).toBe("");
    expect(suppliesWords(["feed"])).toBe("feed");
    expect(suppliesWords(["feed", "fuel"])).toBe("feed and fuel");
    expect(suppliesWords(["chicks", "drugs", "services"])).toBe("day-old chicks, drugs and vaccines, and services");
  });
});
