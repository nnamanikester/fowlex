// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowHost, useFlows } from "./host";
import { ContractFlow } from "@/app/(dashboard)/contracts/_components/contract-flow";
import { OrderFlow } from "@/app/(dashboard)/sales/_components/order-flow";
import { SellNowFlow } from "@/app/(dashboard)/sales/_components/sell-now-flow";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, push: vi.fn(), replace: vi.fn() }) }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-25";
const NGOZI = "c".repeat(24);
const BOTH = ["customer.write", "supplier.write"];

let sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
let offline = false;
beforeEach(() => {
  sent = [];
  offline = false;
  refresh.mockReset();
  window.localStorage.clear();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (method === "GET") return Response.json(url.startsWith("/api/sales/quote") ? { contract: null } : {});
      if (offline) throw new TypeError("Failed to fetch");
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, method, body });
      if (url === "/api/customers")
        return Response.json(
          { id: NGOZI, name: body.name, termsDays: body.termsDays, phone: body.phone },
          { status: 201 },
        );
      if (url === "/api/suppliers") return Response.json({ id: "s".repeat(24), name: body.name }, { status: 201 });
      return Response.json({ id: "k1", number: "CON-2026-0001", customerName: "Mama Ngozi", ...body }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const many = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: String(i).padStart(24, "0"), name: `Customer ${i + 1}`, termsDays: 7 }));

function contract(customers: { id: string; name: string; termsDays: number }[], allowed = BOTH) {
  const calls = { onSaved: vi.fn(), onClose: vi.fn() };
  render(
    <FlowHost allowed={allowed} termsDays={30}>
      <ContractFlow customers={customers} templates={[]} today={TODAY} {...calls} />
    </FlowHost>,
  );
  return calls;
}

describe("adding a customer inside the flow that needs one", () => {
  it("writes a contract from a business with no customers: the customer is added in the flow, then chosen", async () => {
    const { onSaved } = contract([]);
    expect(heading("Who is the contract with?")).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    // No list to choose from: the one answer adds one.
    tap(/^Add a new customer/);
    // Nested in the same sheet: its own questions, under the contract's title.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(heading("Write a contract")).toBeTruthy();
    expect(screen.getByText("Adding a customer")).toBeTruthy();
    expect(heading("What's the customer's name?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Mama Ngozi" } });
    tap(/^Next/);
    expect(heading("Mama Ngozi's phone number?")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "0803 123 4567" } });
    tap("Add Mama Ngozi");

    // Saved with the business's days to pay, and the contract carries on at its next question.
    await waitFor(() => expect(heading("What price did you agree?")).toBeTruthy());
    expect(sent[0]).toMatchObject({ url: "/api/customers", body: { name: "Mama Ngozi", termsDays: 30 } });
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    // The page's lists are fetched again, so the new customer shows there too.
    expect(refresh).toHaveBeenCalledTimes(1);

    // Back to the first question: the new customer is on the list, chosen.
    tap("Back");
    expect(screen.getByRole("button", { name: /^Mama Ngozi/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Mama Ngozi/);

    fireEvent.change(screen.getByLabelText("Price a kg"), { target: { value: "3200" } });
    tap(/^Next/);
    tap(/^Every week/);
    tap(/^12 months/);
    expect(screen.getByText(/^Mama Ngozi buys at ₦3,200 a kg, delivered every week, for 12 months/)).toBeTruthy();
    tap(/Make it active/);
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[1]).toMatchObject({
      url: "/api/contracts",
      body: { customerId: NGOZI, termsDays: 30, priceKobo: 320_000 },
    });
  });

  it("offers the name typed in the search, asks only the phone, and Back keeps the words typed", async () => {
    contract(many(6));
    fireEvent.change(screen.getByPlaceholderText("Search customers"), { target: { value: "Mama Ngozi" } });
    expect(screen.getByText("Nothing matches “Mama Ngozi”.")).toBeTruthy();
    tap("Add “Mama Ngozi” as a new customer");
    // The name is known: the first question is the phone.
    expect(heading("Mama Ngozi's phone number?")).toBeTruthy();
    expect(screen.getByText("Step 1 of 1")).toBeTruthy();
    tap("Back");
    expect(heading("Who is the contract with?")).toBeTruthy();
    expect((screen.getByPlaceholderText("Search customers") as HTMLInputElement).value).toBe("Mama Ngozi");
    expect(sent).toHaveLength(0);

    tap("Add “Mama Ngozi” as a new customer");
    tap("Add Mama Ngozi");
    await waitFor(() => expect(heading("What price did you agree?")).toBeTruthy());
    expect(sent[0].body).toMatchObject({ name: "Mama Ngozi" });
  });

  it("doesn't offer to add what's already on the list", () => {
    contract(many(6));
    fireEvent.change(screen.getByPlaceholderText("Search customers"), { target: { value: "customer 3" } });
    expect(screen.queryByRole("button", { name: /^Add / })).toBeNull();
    fireEvent.change(screen.getByPlaceholderText("Search customers"), { target: { value: "Customer" } });
    expect(screen.getByRole("button", { name: "Add “Customer” as a new customer" })).toBeTruthy();
  });

  it("says plainly when there's no signal to add one, and keeps the flow where it is", async () => {
    contract([]);
    tap(/^Add a new customer/);
    fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Mama Ngozi" } });
    tap(/^Next/);
    offline = true;
    tap("Add Mama Ngozi");
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toBe(
        "Adding a customer needs a signal. Try again when you're back online.",
      ),
    );
    expect(heading("Mama Ngozi's phone number?")).toBeTruthy();
  });

  it("isn't offered to a role that can't save a customer, or outside the dashboard", () => {
    contract(many(2), ["supplier.write"]);
    expect(screen.queryByRole("button", { name: /^Add a new customer/ })).toBeNull();
    cleanup();
    render(<ContractFlow customers={many(2)} templates={[]} today={TODAY} onClose={vi.fn()} onSaved={vi.fn()} />);
    expect(screen.queryByRole("button", { name: /^Add a new customer/ })).toBeNull();
  });

  it("books an order for a customer added from its first question", async () => {
    render(
      <FlowHost allowed={BOTH} termsDays={14}>
        <OrderFlow
          customers={[]}
          batches={[{ id: "b".repeat(24), code: "B-2026-01", liveBirds: 500 } as never]}
          today={TODAY}
          onClose={vi.fn()}
          onSaved={vi.fn()}
          onFull={vi.fn()}
        />
      </FlowHost>,
    );
    expect(heading("Who is the order for?")).toBeTruthy();
    tap(/^Add a new customer/);
    fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Suya Spot" } });
    tap(/^Next/);
    tap("Add Suya Spot");
    await waitFor(() => expect(heading("How many birds?")).toBeTruthy());
  });

  it("asks who is buying in Sell now once a customer can be added, someone walking in chosen to start with", async () => {
    render(
      <FlowHost allowed={BOTH} termsDays={14}>
        <SellNowFlow
          batches={[{ id: "b".repeat(24), code: "B-2026-01", free: 100 }]}
          prices={[{ id: "p1", name: "Live bird", pricing: "perBird", priceKobo: 900_000 } as never]}
          today={TODAY}
          simulated={false}
          onClose={vi.fn()}
          onDone={vi.fn()}
        />
      </FlowHost>,
    );
    tap(/^Next/);
    expect(heading("Who is buying?")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Someone walking in/ }).getAttribute("aria-pressed")).toBe("true");
    tap(/^Add a new customer/);
    fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Mama Ngozi" } });
    tap(/^Next/);
    tap("Add Mama Ngozi");
    await waitFor(() => expect(heading("How are they paying?")).toBeTruthy());
  });
});

function Plain({ onDone }: { onDone: (name: string) => void }) {
  const flows = useFlows();
  return (
    <button
      type="button"
      onClick={() => flows.open("supplier", { prefill: { name: "Agro Vet" }, onDone: (s) => onDone(s.name) })}
    >
      New supplier
    </button>
  );
}

describe("the flow host", () => {
  it("opens an add flow from a plain screen and hands the new record back", async () => {
    const onDone = vi.fn();
    render(
      <FlowHost allowed={BOTH} termsDays={14}>
        <Plain onDone={onDone} />
      </FlowHost>,
    );
    expect(screen.queryByRole("dialog")).toBeNull();
    tap("New supplier");
    expect(heading("Add a supplier")).toBeTruthy();
    // The name given isn't asked again.
    expect(heading("Agro Vet's phone number?")).toBeTruthy();
    tap("Add Agro Vet");
    await waitFor(() => expect(onDone).toHaveBeenCalledWith("Agro Vet"));
    expect(sent[0]).toMatchObject({ url: "/api/suppliers", body: { name: "Agro Vet" } });
    expect(refresh).toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("closes without saving, and opens nothing a role can't save", () => {
    render(
      <FlowHost allowed={["customer.write"]} termsDays={14}>
        <Plain onDone={vi.fn()} />
      </FlowHost>,
    );
    tap("New supplier");
    expect(screen.queryByRole("dialog")).toBeNull();
    cleanup();
    render(
      <FlowHost allowed={BOTH} termsDays={14}>
        <Plain onDone={vi.fn()} />
      </FlowHost>,
    );
    tap("New supplier");
    tap("Close");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(sent).toHaveLength(0);
  });

  it("does nothing outside the dashboard shell", () => {
    render(<Plain onDone={vi.fn()} />);
    tap("New supplier");
    expect(screen.queryByRole("dialog")).toBeNull();
  });
});
