// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { FlowHost } from "./host";
import { ContractFlow } from "@/app/(dashboard)/contracts/_components/contract-flow";
import { OutboxIndicator } from "@/components/shell/outbox-indicator";
import { flushOutbox, setOutboxOwner } from "@/lib/offline/outbox";
import { keptFor, newPhone } from "@/test/outbox";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn(), push: vi.fn() }),
  usePathname: () => "/contracts",
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), warning: vi.fn() }));
vi.mock("sonner", () => ({ toast }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-26";
const ADA = { accountId: "acc-ada", businessId: "biz-1", farmId: null };
const EXISTING = "e".repeat(24);
const setOnline = (on: boolean) => Object.defineProperty(navigator, "onLine", { configurable: true, get: () => on });
/** What's waiting on the phone for Ada. */
const queue = async () => (await keptFor(ADA)).queued;

let sent: { url: string; method: string; body: Record<string, unknown> }[] = [];
/** How the server answers adding a customer: saved, or refused for a name already there. */
let customers: "save" | "taken" = "save";
beforeEach(() => {
  sent = [];
  customers = "save";
  newPhone({ indexedDB: false });
  setOnline(true);
  setOutboxOwner(ADA);
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const method = init?.method ?? "GET";
      if (url.startsWith("/api/customers?")) return Response.json({ rows: [{ id: EXISTING, name: "Mama Ngozi" }] });
      if (method === "GET") return Response.json({});
      const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
      sent.push({ url, method, body });
      if (url === "/api/customers" && customers === "taken" && body.name === "Mama Ngozi")
        return Response.json(
          { error: { code: "duplicate", message: "Mama Ngozi is already a customer.", field: "name" } },
          { status: 409 },
        );
      if (url === "/api/customers") return Response.json({ ...body, termsDays: 14 }, { status: 201 });
      return Response.json({ ...body, number: "CON-2026-0001", customerName: "Mama Ngozi" }, { status: 201 });
    }),
  );
});
afterEach(() => {
  cleanup();
  setOutboxOwner(null);
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });

/** With no signal: a contract for a customer added inside it, both kept on the phone. */
async function contractOffline() {
  const onSaved = vi.fn();
  setOnline(false);
  render(
    <FlowHost allowed={["customer.write"]} termsDays={14}>
      <ContractFlow customers={[]} templates={[]} today={TODAY} onClose={vi.fn()} onSaved={onSaved} />
    </FlowHost>,
  );
  tap(/^Add a new customer/);
  fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Mama Ngozi" } });
  tap(/^Next/);
  tap("Add Mama Ngozi");
  // Kept on the phone under its own id; the contract carries on for her.
  expect(await screen.findByRole("heading", { name: "What price did you agree?" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Price a kg"), { target: { value: "3200" } });
  tap(/^Next/);
  tap(/^Every week/);
  tap(/^12 months/);
  tap(/Make it active/);
  await waitFor(() =>
    expect(onSaved).toHaveBeenCalledWith(
      "The contract for Mama Ngozi is saved on this phone. It's sent when the signal is back.",
      expect.objectContaining({ queued: expect.any(String) }),
    ),
  );
  return onSaved;
}

describe("a customer added offline, used offline", () => {
  it("keeps the customer and the contract for her on the phone, and sends them in order when the signal is back", async () => {
    await contractOffline();
    expect(sent).toEqual([]);
    const [customer, contract] = await queue();
    expect(customer).toMatchObject({ url: "/api/customers", adds: { kind: "customer", name: "Mama Ngozi" } });
    expect(customer.body.id).toMatch(/^[0-9a-f]{24}$/);
    expect(contract).toMatchObject({
      url: "/api/contracts",
      label: "The contract for Mama Ngozi",
      body: { customerId: customer.body.id },
      after: [{ requestId: customer.requestId, field: "customerId" }],
    });

    setOnline(true);
    await act(() => flushOutbox());
    // The customer lands first, then the contract on her, under the id made on the phone.
    expect(sent.map((s) => s.url)).toEqual(["/api/customers", "/api/contracts"]);
    expect(sent[1].body.customerId).toBe(sent[0].body.id);
    expect(await queue()).toEqual([]);
  });

  it("holds the contract when the customer is refused for a taken name, says why, and sends it on the one already there", async () => {
    await contractOffline();
    customers = "taken";
    setOnline(true);
    await act(() => flushOutbox());
    // Refused: the contract isn't sent on a customer who isn't there; it waits.
    expect(sent.map((s) => s.url)).toEqual(["/api/customers"]);
    expect((await queue()).map((q) => q.url)).toEqual(["/api/contracts"]);

    cleanup();
    render(<OutboxIndicator />);
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    expect(
      screen.getByText(
        "Mama Ngozi wasn't saved: there's already a customer called Mama Ngozi. The contract for Mama Ngozi is waiting.",
      ),
    ).toBeTruthy();
    expect(screen.getByText("1 thing waits on this phone until what's below is put right.")).toBeTruthy();
    tap("Use the customer already there");
    await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/api/customers", "/api/contracts"]));
    expect(sent[1].body.customerId).toBe(EXISTING);
    expect(await queue()).toEqual([]);
  });

  it("sends the customer again under another name, then the contract after her", async () => {
    await contractOffline();
    customers = "taken";
    setOnline(true);
    await act(() => flushOutbox());
    cleanup();
    render(<OutboxIndicator />);
    fireEvent.click(await screen.findByRole("button", { name: "1 not sent" }));
    tap("Change the name");
    fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Mama Ngozi Foods" } });
    tap("Send");
    await waitFor(() => expect(sent.map((s) => s.url)).toEqual(["/api/customers", "/api/customers", "/api/contracts"]));
    expect(sent[1].body).toMatchObject({ name: "Mama Ngozi Foods", id: sent[0].body.id });
    expect(sent[2].body.customerId).toBe(sent[0].body.id);
  });

  it("sends a contract right away for a customer added with a signal", async () => {
    render(
      <FlowHost allowed={["customer.write"]} termsDays={14}>
        <ContractFlow customers={[]} templates={[]} today={TODAY} onClose={vi.fn()} onSaved={vi.fn()} />
      </FlowHost>,
    );
    tap(/^Add a new customer/);
    fireEvent.change(screen.getByLabelText("The customer's name"), { target: { value: "Suya Spot" } });
    tap(/^Next/);
    tap("Add Suya Spot");
    await waitFor(() => expect(heading("What price did you agree?")).toBeTruthy());
    expect(sent.map((s) => s.url)).toEqual(["/api/customers"]);
    expect(await queue()).toEqual([]);
  });
});
