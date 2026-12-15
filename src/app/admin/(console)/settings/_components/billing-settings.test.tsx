// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { BillingSettings } from "./billing-settings";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SAVED = {
  vatOn: true,
  vatRate: 7.5,
  taxNumber: "",
  companyName: "Fowlex",
  address: "",
  graceDays: 7,
};

function server(reply: (body: Record<string, unknown>) => Response) {
  const sent: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_path: string, init?: RequestInit) => {
      if ((init?.method ?? "GET") === "GET") return new Response(JSON.stringify({ settings: SAVED }));
      const body = JSON.parse(String(init!.body));
      sent.push(body);
      return reply(body);
    }),
  );
  return sent;
}

describe("the console's billing settings", () => {
  it("shows what's saved, and saves a change with the reason", async () => {
    const sent = server((body) => new Response(JSON.stringify({ settings: body.settings })));
    render(<BillingSettings />);
    const rate = await screen.findByLabelText("Rate (%)");
    expect((rate as HTMLInputElement).value).toBe("7.5");
    fireEvent.click(screen.getByRole("switch", { name: "Charge VAT" }));
    fireEvent.change(screen.getByLabelText("Tax number"), { target: { value: "12345678-0001" } });
    fireEvent.change(screen.getByLabelText("Days"), { target: { value: "10" } });
    expect((screen.getByLabelText("Days kept") as HTMLInputElement).value).toBe("365");
    fireEvent.change(screen.getByLabelText("Days kept"), { target: { value: "400" } });
    fireEvent.change(screen.getByLabelText("Why"), { target: { value: "Registered with FIRS" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(sent).toEqual([
      {
        settings: { ...SAVED, vatOn: false, taxNumber: "12345678-0001", graceDays: 10, retentionDays: 400 },
        reason: "Registered with FIRS",
      },
    ]);
  });

  it("shows a refusal on its field", async () => {
    server(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "invalid", message: "Enter VAT's rate as a percentage.", field: "vatRate" },
          }),
          { status: 400 },
        ),
    );
    render(<BillingSettings />);
    fireEvent.change(await screen.findByLabelText("Rate (%)"), { target: { value: "" } });
    fireEvent.click(screen.getByRole("button", { name: "Save settings" }));
    await waitFor(() => expect(screen.getByText("Enter VAT's rate as a percentage.")).toBeTruthy());
  });
});
