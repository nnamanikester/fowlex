// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuditLog, type AuditRow } from "./audit-log";

vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-14" }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ROWS: AuditRow[] = [
  {
    id: "r1",
    at: "2026-12-10T09:00:00.000Z",
    admin: { id: "s1", name: "Ada Obi", email: "ada@fowlex.com" },
    action: "plans.edit",
    kind: "price",
    target: { businessId: null, businessName: null, type: "plan", id: "p1" },
    before: { priceKobo: 2500000 },
    after: { priceKobo: 3000000 },
    reason: "Feed costs rose in December",
    ip: "102.89.1.7",
    userAgent: "Mozilla",
  },
  {
    id: "r2",
    at: "2026-12-11T09:00:00.000Z",
    admin: { id: "s2", name: "Bo Bello", email: "bo@fowlex.com" },
    action: "sign_in",
    kind: "code",
    target: { businessId: null, businessName: null, type: null, id: null },
    before: null,
    after: null,
    reason: "",
    ip: null,
    userAgent: null,
  },
];
const STAFF = [
  { id: "s1", name: "Ada Obi", email: "ada@fowlex.com" },
  { id: "s2", name: "Bo Bello", email: "bo@fowlex.com" },
];

/** The server: answers every search with `rows` (or a refusal), keeping what was asked. */
function server(
  answer: Response | (() => Response) = () =>
    new Response(JSON.stringify({ rows: ROWS, limited: false, staff: STAFF })),
) {
  const asked: URLSearchParams[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      asked.push(new URL(path, "https://admin.fowlex.com").searchParams);
      return typeof answer === "function" ? answer() : answer;
    }),
  );
  return asked;
}

describe("the admin audit log", () => {
  it("shows the last 30 days: who, what, the change and the reason", async () => {
    const asked = server();
    render(<AuditLog />);
    const table = await screen.findByRole("table", { name: "Admin audit log" });
    expect(within(table).getByText("Changed a plan")).toBeTruthy();
    expect(within(table).getByText("(price)")).toBeTruthy();
    expect(within(table).getByText('{"priceKobo":2500000} → {"priceKobo":3000000}')).toBeTruthy();
    expect(within(table).getByText("Feed costs rose in December")).toBeTruthy();
    expect(within(table).getByText("Signed in")).toBeTruthy();
    expect(Object.fromEntries(asked[0])).toEqual({ from: "2026-11-15", to: "2026-12-14" });
  });

  it("searches by staff member, action and business", async () => {
    const asked = server();
    render(<AuditLog />);
    await screen.findByRole("table", { name: "Admin audit log" });

    fireEvent.click(screen.getByRole("button", { name: "Staff: Anyone" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Bo Bello/ }));
    await waitFor(() => expect(asked.at(-1)!.get("admin")).toBe("s2"));

    fireEvent.click(screen.getByRole("button", { name: "Action: Any action" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Refunded a payment/ }));
    await waitFor(() => expect(asked.at(-1)!.get("action")).toBe("refund.issue"));

    const business = screen.getByPlaceholderText("Business id");
    fireEvent.change(business, { target: { value: " 6750a1b2c3d4e5f6a7b8c9d0 " } });
    fireEvent.submit(business.closest("form")!);
    await waitFor(() =>
      expect(Object.fromEntries(asked.at(-1)!)).toEqual({
        admin: "s2",
        action: "refund.issue",
        business: "6750a1b2c3d4e5f6a7b8c9d0",
        from: "2026-11-15",
        to: "2026-12-14",
      }),
    );
  });

  it("says when the search was refused, and when it's cut short", async () => {
    server(
      () => new Response(JSON.stringify({ error: { code: "invalid", message: "That isn't an id." } }), { status: 400 }),
    );
    render(<AuditLog />);
    expect((await screen.findByRole("alert")).textContent).toContain("That isn't an id.");
    cleanup();
    server(() => new Response(JSON.stringify({ rows: ROWS, limited: true, staff: STAFF })));
    render(<AuditLog />);
    expect((await screen.findByRole("status")).textContent).toContain("Showing the newest 500.");
  });
});
