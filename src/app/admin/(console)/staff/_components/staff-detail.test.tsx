// @vitest-environment jsdom
import * as React from "react";
import { cleanup, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { RolesMatrix } from "./roles-matrix";
import { StaffDetailView } from "./staff-detail";
import type { StaffDetail } from "@/lib/admin/staff";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const BOLA: StaffDetail = {
  id: "s1",
  name: "Bola",
  email: "bola@fowlex.com",
  role: "support",
  status: "active",
  enrolled: true,
  invited: false,
  lastLoginAt: "2026-12-16T08:00:00.000Z",
  isYou: false,
  can: [
    { action: "impersonate", label: "Looked as a business" },
    { action: "support.reply", label: "Answered a support request" },
  ],
  recent: [
    {
      at: "2026-12-16T08:00:00.000Z",
      action: "sign_in",
      label: "Signed in",
      kind: null,
      businessId: null,
      businessName: null,
      reason: "",
    },
    {
      at: "2026-12-15T10:00:00.000Z",
      action: "impersonate",
      label: "Looked as a business",
      kind: "start",
      businessId: "b1",
      businessName: "Harbour Birds",
      reason: "Owner can't find her invoices",
    },
    {
      at: "2026-12-14T10:00:00.000Z",
      action: "notes.write",
      label: "Wrote a note",
      kind: null,
      businessId: "b2",
      businessName: null,
      reason: "",
    },
  ],
};
const serve = (body: unknown, status = 200) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

describe("one member of staff (plan step 7.10)", () => {
  it("shows their role, what it lets them do, and what they did lately", async () => {
    serve({ member: BOLA });
    render(<StaffDetailView id="s1" />);
    expect(await screen.findByRole("heading", { name: "Bola" })).toBeTruthy();
    expect(screen.getByText("Support")).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
    const can = within(screen.getByRole("region", { name: "What they can do" }));
    expect(can.getByText("Answered a support request")).toBeTruthy();
    expect(can.getByText(/Last signed in 16 Dec 2026, 09:00/)).toBeTruthy();
    const lately = within(screen.getByRole("region", { name: "Lately" }));
    expect(lately.getByRole("link", { name: "Harbour Birds" }).getAttribute("href")).toBe("/businesses/b1");
    expect(lately.getByRole("link", { name: "A business" }).getAttribute("href")).toBe("/businesses/b2");
    expect(lately.getByText("“Owner can't find her invoices”")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Staff" }).getAttribute("href")).toBe("/staff");
  });

  it("says when they're you, turned off, invited or without an authenticator, or have done nothing", async () => {
    serve({ member: { ...BOLA, isYou: true, status: "disabled", enrolled: false, lastLoginAt: null, recent: [] } });
    render(<StaffDetailView id="s1" />);
    expect(await screen.findByRole("heading", { name: "Bola (you)" })).toBeTruthy();
    expect(screen.getByText("Turned off")).toBeTruthy();
    expect(screen.getByText("No authenticator yet")).toBeTruthy();
    expect(screen.getByText(/Last signed in never/)).toBeTruthy();
    expect(screen.getByText("Nothing yet")).toBeTruthy();
    cleanup();
    serve({ member: { ...BOLA, invited: true } });
    render(<StaffDetailView id="s1" />);
    expect(await screen.findByText("Invited")).toBeTruthy();
  });

  it("says why it can't be shown", async () => {
    serve({ error: { code: "not_found", message: "That person isn't on the staff." } }, 404);
    render(<StaffDetailView id="x" />);
    expect(await screen.findByText("That person isn't on the staff.")).toBeTruthy();
  });
});

describe("what each role may do", () => {
  it("is read from the one table: support can't edit plans or refund; a super admin can everything", () => {
    render(<RolesMatrix />);
    const table = screen.getByRole("table");
    const row = (label: RegExp) => within(table).getByRole("row", { name: label });
    const cells = (label: RegExp) =>
      within(row(label))
        .getAllByRole("cell")
        .map((c) => c.querySelector("svg")!.getAttribute("aria-label"));
    // Columns: Super admin, Treasury, Support, Billing, Sales, Read-only.
    expect(cells(/Edit plans/)[2]).toBe("No");
    expect(cells(/Refund a payment/)[2]).toBe("No");
    expect(cells(/Refund a payment/)[0]).toBe("Yes");
    for (const r of within(table).getAllByRole("row").slice(1))
      expect(within(r).getAllByRole("cell")[0].querySelector("svg")!.getAttribute("aria-label")).toBe("Yes");
    // On phones, a list per role.
    const support = screen.getByRole("list", { name: "Support can" });
    expect(within(support).queryByText(/refund/i)).toBeNull();
  });
});
