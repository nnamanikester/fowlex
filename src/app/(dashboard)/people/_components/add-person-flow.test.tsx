// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { AddPersonFlow } from "./add-person-flow";

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const BATCH = "b".repeat(24);
let sent: Record<string, unknown>[] = [];
let answer: { status: number; body: unknown } = { status: 201, body: { id: "e".repeat(24) } };
beforeEach(() => {
  sent = [];
  answer = { status: 201, body: { id: "e".repeat(24) } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path.startsWith("/api/help/")) return new Response(JSON.stringify({ screens: {} }), { status: 200 });
      sent.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(JSON.stringify(answer.body), { status: answer.status });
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
const heading = (name: string | RegExp) => screen.getByRole("heading", { name });

function show() {
  const calls = { onClose: vi.fn(), onSaved: vi.fn() };
  render(<AddPersonFlow batches={[{ id: BATCH, code: "B-2026-07" }]} today="2026-12-07" {...calls} />);
  return calls;
}

describe("adding someone", () => {
  it("asks four questions (name, job, pay, phone), says it in one sentence, and adds them", async () => {
    const calls = show();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(heading("What's their name?")).toBeTruthy();
    type("Name", "Ade Bello");
    tap(/Next/);
    expect(heading("What does Ade do?")).toBeTruthy();
    tap("Farm hand");
    expect(heading("What's Ade's pay?")).toBeTruthy();
    type("Pay a month", "60000");
    tap(/Next/);
    expect(heading("Ade's phone number?")).toBeTruthy();
    type("Phone", "08031234567");
    tap(/Next/);
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expect(screen.getByText("Add Ade Bello, a farm hand, on ₦60,000 a month. Phone 0803 123 4567.")).toBeTruthy();
    tap(/Add Ade/);
    await vi.waitFor(() =>
      expect(calls.onSaved).toHaveBeenCalledWith(
        "Ade Bello added.",
        "e".repeat(24),
        expect.objectContaining({ id: "e".repeat(24) }),
      ),
    );
    expect(sent[0]).toMatchObject({
      name: "Ade Bello",
      job: "Farm hand",
      payType: "monthly",
      rateKobo: 6_000_000,
      phone: "08031234567",
      startDate: "2026-12-07",
      bank: null,
    });
  });

  it("won't go on without a name or pay, keeps each answer going back, and skips an empty phone", () => {
    show();
    tap(/Next/);
    expect(screen.getByRole("alert").textContent).toBe("Enter their name.");
    type("Name", "Musa");
    tap(/Next/);
    tap(/Skip/);
    expect(heading("What's Musa's pay?")).toBeTruthy();
    tap("A day");
    tap(/Next/);
    expect(screen.getByRole("alert").textContent).toBe("Type Musa's pay a day.");
    type("Pay a day", "4000");
    expect(screen.getByText("Payroll counts the days ticked on attendance.")).toBeTruthy();
    tap(/Next/);
    tap("Back");
    expect((screen.getByLabelText("Pay a day") as HTMLInputElement).value).toMatch(/4,000/);
    tap("Back");
    tap("Back");
    expect((screen.getByLabelText("Name") as HTMLInputElement).value).toBe("Musa");
    tap(/Next/);
    tap(/Skip/);
    tap(/Next/);
    tap(/No phone, next/);
    expect(screen.getByText("Add Musa on ₦4,000 a day.")).toBeTruthy();
  });

  it("asks a per-batch worker's batches beside the pay", async () => {
    show();
    type("Name", "Ngozi");
    tap(/Next/);
    type("Or type their job", "Attendant");
    tap(/Next/);
    tap("A batch");
    type("Pay a batch", "50000");
    tap("B-2026-07");
    tap(/Next/);
    tap(/No phone, next/);
    expect(screen.getByText("Add Ngozi, an attendant, on ₦50,000 a batch.")).toBeTruthy();
    tap(/Add Ngozi/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ payType: "per-batch", batchIds: [BATCH], job: "Attendant" });
  });

  it("opens More detail for a wrong email there, and sends the rest with it", async () => {
    show();
    type("Name", "Ade");
    tap(/Next/);
    tap("Security");
    type("Pay a month", "50000");
    tap(/Next/);
    tap(/No phone, next/);
    tap(/More detail/);
    type(/^Email/, "not-an-email");
    tap(/Add Ade/);
    expect(screen.getAllByText("Enter a valid email.").length).toBeGreaterThan(0);
    expect(sent).toHaveLength(0);
    type(/^Email/, "ade@farm.ng");
    type(/^Started on/, "2026-11-02");
    tap(/Add Ade/);
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ email: "ade@farm.ng", startDate: "2026-11-02", job: "Security" });
  });

  it("takes the server back to the question it's about", async () => {
    answer = {
      status: 400,
      body: { error: { code: "invalid_employee", message: "Enter a Nigerian number.", field: "phone" } },
    };
    show();
    type("Name", "Ade");
    tap(/Next/);
    tap("Driver");
    type("Pay a month", "50000");
    tap(/Next/);
    type("Phone", "0803 123 4567");
    tap(/Next/);
    tap(/Add Ade/);
    expect(await screen.findByText("Enter a Nigerian number.")).toBeTruthy();
    expect(heading("Ade's phone number?")).toBeTruthy();
  });
});
