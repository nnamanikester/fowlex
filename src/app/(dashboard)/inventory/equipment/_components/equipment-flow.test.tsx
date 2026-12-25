// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { EquipmentFlow } from "./equipment-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const TODAY = "2026-12-10";
const SUPPLIERS = [
  { id: "s".repeat(24), name: "Agro Tools", archived: false },
  { id: "o".repeat(24), name: "Gone Ltd", archived: true },
];

let sent: { url: string; body: Record<string, unknown> }[];
let answer: () => Response;
beforeEach(() => {
  sent = [];
  window.localStorage.clear();
  answer = () => new Response(JSON.stringify({ id: "a1" }), { status: 201 });
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      sent.push({ url, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
      return answer();
    }),
  );
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const tap = (name: string | RegExp) => fireEvent.click(screen.getByRole("button", { name }));
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });
const show = (props: Partial<Parameters<typeof EquipmentFlow>[0]> = {}) => {
  const onSaved = vi.fn();
  render(<EquipmentFlow suppliers={[]} today={TODAY} onClose={vi.fn()} onSaved={onSaved} {...props} />);
  return { onSaved };
};

describe("buying equipment", () => {
  it("asks its cost and how long it lasts, with the kind's usual life chosen (the plan's check)", async () => {
    const { onSaved } = show();
    expect(heading("What did you buy?")).toBeTruthy();
    expect(screen.getByText("Step 1")).toBeTruthy();
    expect(screen.getByRole("button", { name: /^Generator.*lasts about 2 years/ })).toBeTruthy();
    tap(/^Generator/);
    expect(screen.getByText("Step 2 of 6")).toBeTruthy();
    expect(heading("What did the generator cost?")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Type what it cost.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Cost"), { target: { value: "600000" } });
    tap(/Next/);
    expect(heading("How long will it last?")).toBeTruthy();
    // A generator's usual life, 2 years, is chosen already: Next takes it.
    const usual = screen.getByRole("button", { name: /^2 years.*Usual for generator/ });
    expect(usual.getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByRole("button", { name: /^5 years.*₦10,000 a month/ })).toBeTruthy();
    tap(/Next/);
    tap(/^Paid in cash/);
    expect(heading("When was it bought?")).toBeTruthy();
    tap(/Next/);
    expect(
      screen.getByText(
        "Bought a generator for ₦600,000 today, paid in cash. It costs the farm ₦25,000 a month for 2 years.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(onSaved).toHaveBeenCalled());
    expect(sent[0]).toMatchObject({
      url: "/api/assets",
      body: {
        name: "Generator",
        kind: "generator",
        costKobo: 60_000_000,
        salvageKobo: 0,
        usefulLifeMonths: 24,
        purchasedOn: TODAY,
        paidBy: "cash",
        supplierId: null,
        payeeName: "",
      },
    });
    expect(typeof sent[0].body.requestId).toBe("string");
  });

  it("asks a name for something other, who it came from, and keeps the rest under More detail", async () => {
    show({ suppliers: SUPPLIERS, have: true });
    expect(heading("What is it?")).toBeTruthy();
    tap(/^Other/);
    expect(heading("What is it called?")).toBeTruthy();
    tap(/Next/);
    expect(screen.getByText("Say what it is, like Water pump.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Water pump" } });
    tap(/Next/);
    fireEvent.change(screen.getByLabelText("Cost"), { target: { value: "90000" } });
    tap(/Next/);
    tap(/^1 year/);
    expect(heading("Who did you buy it from?")).toBeTruthy();
    // Only suppliers still in use.
    expect(screen.queryByRole("button", { name: /Gone Ltd/ })).toBeNull();
    tap(/Agro Tools/);
    tap(/^Still owed/);
    tap(/^Another day/);
    fireEvent.change(screen.getByLabelText("Which day?"), { target: { value: "2025-06-01" } });
    tap(/Next/);
    tap("More detail");
    fireEvent.change(screen.getByLabelText("Worth at the end"), { target: { value: "6000" } });
    fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "By the tank" } });
    expect(
      screen.getByText(
        "Bought equipment (Water pump) from Agro Tools for ₦90,000 on 1 Jun 2025, still owed. It costs the farm ₦7,000 a month for 1 year.",
      ),
    ).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({
      name: "Water pump",
      kind: "other",
      usefulLifeMonths: 12,
      salvageKobo: 600_000,
      supplierId: "s".repeat(24),
      paidBy: "later",
      purchasedOn: "2025-06-01",
      notes: "By the tank",
    });
  });

  it("names it under More detail, and says who was paid when they aren't saved", async () => {
    show({ suppliers: SUPPLIERS });
    tap(/^Incubator/);
    tap("Back");
    tap(/^Incubator/);
    fireEvent.change(screen.getByLabelText("Cost"), { target: { value: "300000" } });
    tap(/Next/);
    tap(/Next/);
    tap(/Someone else/);
    tap(/^Paid by POS/);
    tap(/Next/);
    tap("More detail");
    fireEvent.change(screen.getByLabelText("Its name"), { target: { value: "Big incubator" } });
    fireEvent.change(screen.getByLabelText("Who was paid"), { target: { value: "The welder" } });
    expect(screen.getByText(/^Bought an incubator \(Big incubator\) from The welder for ₦300,000 today/)).toBeTruthy();
    tap("Save");
    await waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0].body).toMatchObject({ name: "Big incubator", supplierId: null, payeeName: "The welder" });
  });

  it("goes back to the step a refusal is about", async () => {
    answer = () =>
      new Response(
        JSON.stringify({ error: { code: "invalid_asset", message: "That's in the future.", field: "purchasedOn" } }),
        { status: 400 },
      );
    show();
    tap(/^Feeders/);
    fireEvent.change(screen.getByLabelText("Cost"), { target: { value: "5000" } });
    tap(/Next/);
    tap(/Next/);
    tap(/^Paid in cash/);
    tap(/Next/);
    tap("Save");
    expect(await screen.findByText("That's in the future.")).toBeTruthy();
    expect(heading("When was it bought?")).toBeTruthy();
  });

  it("with no signal, keeps it on the phone", async () => {
    vi.stubGlobal("navigator", { ...navigator, onLine: false });
    show();
    tap(/^Drinkers/);
    fireEvent.change(screen.getByLabelText("Cost"), { target: { value: "20000" } });
    tap(/Next/);
    tap(/Next/);
    tap(/^Paid in cash/);
    tap(/Next/);
    tap("Save");
    expect(await screen.findByText("Saved on this phone")).toBeTruthy();
    expect(JSON.parse(window.localStorage.getItem("fowlex_outbox") ?? "[]")).toMatchObject([
      { url: "/api/assets", body: { kind: "drinkers", costKobo: 2_000_000 }, label: "Bought Drinkers for ₦20,000" },
    ]);
  });
});
