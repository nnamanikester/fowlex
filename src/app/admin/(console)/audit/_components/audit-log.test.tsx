// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AuditLog } from "./audit-log";
import type { AuditDetail, AuditRow } from "@/lib/admin/audit-search";

vi.mock("@/lib/use-today", () => ({ useToday: () => "2026-12-14" }));
const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/audit",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
  nav.replace.mockReset();
  window.localStorage.clear();
});

const CHROME_MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36";
const ROWS: AuditRow[] = [
  {
    id: "r1",
    at: "2026-12-10T09:00:00.000Z",
    admin: { id: "s1", name: "Ada Obi", email: "ada@fowlex.com" },
    action: "refund.issue",
    kind: "partial",
    target: { businessId: "b1", businessName: "Harbour Birds", type: "support_request", id: "q7" },
    changed: true,
    reason: "Charged twice in November",
    ip: "102.89.1.7",
    userAgent: CHROME_MAC,
    requestId: "req-1234567890",
  },
  {
    id: "r2",
    at: "2026-12-11T09:00:00.000Z",
    admin: { id: null, name: "", email: "who@x.ng" },
    action: "sign_in_failed",
    kind: "password",
    target: { businessId: null, businessName: null, type: null, id: null },
    changed: false,
    reason: "",
    ip: null,
    userAgent: null,
    requestId: null,
  },
];
const DETAIL: AuditDetail = {
  ...ROWS[0],
  before: { refundedKobo: 0, status: "paid", nested: { a: 1 } },
  after: { refundedKobo: 500000, status: "paid", nested: { a: 2 }, flag: true, gone: null },
  sameRequest: 1,
  records: [
    {
      id: "a1",
      model: "BillingPayment",
      label: "FWX-2026-000012",
      action: "update",
      fields: ["refundedKobo"],
      at: "x",
    },
    { id: "a2", model: "Expense", label: "", action: "create", fields: [], at: "x" },
    { id: "a3", model: "Note", label: "", action: "delete", fields: [], at: "x" },
  ],
};
const STAFF = [
  { id: "s1", name: "Ada Obi", email: "ada@fowlex.com" },
  { id: "s2", name: "Bo Bello", email: "bo@fowlex.com" },
];
const ANSWER = {
  rows: ROWS,
  total: 120,
  size: 50,
  page: 1,
  next: "c2",
  counts: { all: 120, changes: 80, sign_ins: 40, risky: 3 },
  staff: STAFF,
};

/** The server: the log and a row, or what `handle` says; keeps what was asked. */
function server(handle: (path: string) => unknown = () => undefined) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string) => {
      asked.push(path);
      const own = handle(path);
      if (own instanceof Response) return own;
      const out =
        own ??
        (path.startsWith("/api/audit?")
          ? ANSWER
          : path.startsWith("/api/audit/")
            ? { row: DETAIL }
            : path.startsWith("/api/businesses?")
              ? { businesses: [{ id: "b9", name: "Sunrise Farms" }] }
              : {});
      return new Response(JSON.stringify(out));
    }),
  );
  return asked;
}
const lastUrl = () => nav.replace.mock.calls.at(-1)?.[0] as string;

describe("the admin audit log (7.12)", () => {
  it("reads in words, with views and counts, and keeps its filters and search in the address", async () => {
    const asked = server();
    render(<AuditLog />);
    const table = within(await screen.findByRole("table", { name: "Admin audit log" }));
    expect(asked[0]).toBe("/api/audit?size=50");
    expect(table.getByText("Ada Obi refunded a payment (partial) for Harbour Birds")).toBeTruthy();
    expect(table.getByText("“Charged twice in November”")).toBeTruthy();
    expect(table.getByText("who@x.ng failed to sign in (password)")).toBeTruthy();
    expect(table.getByText("Chrome on macOS · 102.89.1.7")).toBeTruthy();
    expect(screen.getByText(/1–50/)).toBeTruthy();
    expect(screen.getByRole("button", { name: /Risky\s*3/ })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Risky/ }));
    expect(lastUrl()).toBe("/audit?view=risky");
    fireEvent.click(screen.getByRole("button", { name: "Days: any day" }));
    expect(lastUrl()).toBe("/audit?from=2026-11-15&to=2026-12-14");
    fireEvent.change(screen.getByRole("searchbox", { name: "Search the log" }), { target: { value: " twice " } });
    await waitFor(() => expect(lastUrl()).toBe("/audit?q=twice"));
    // A person and an action from their menus; Any clears each.
    fireEvent.click(screen.getByRole("button", { name: "Person: Anyone" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Bo Bello/ }));
    expect(lastUrl()).toBe("/audit?admin=s2");
    fireEvent.click(screen.getByRole("button", { name: "Action: Any action" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Refunded a payment/ }));
    expect(lastUrl()).toBe("/audit?action=refund.issue");
    fireEvent.click(screen.getByRole("button", { name: "Action: Any action" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Any action/ }));
    expect(lastUrl()).toBe("/audit");
    fireEvent.click(screen.getByRole("button", { name: "Person: Anyone" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Anyone/ }));
    expect(lastUrl()).toBe("/audit");
    fireEvent.change(screen.getByRole("searchbox", { name: "Find a business" }), { target: { value: "Sun" } });
    fireEvent.click(await screen.findByRole("button", { name: "Sunrise Farms" }));
    expect(lastUrl()).toBe("/audit?business=b9");
  });

  it("asks the server for what the address says, shows each filter, and clears them one by one", async () => {
    nav.query =
      "view=changes&business=b1&type=support_request&record=q7&request=req-1234567890&q=twice&from=2026-12-01&to=2026-12-14&admin=s1";
    const asked = server();
    render(<AuditLog />);
    await screen.findByRole("table", { name: "Admin audit log" });
    expect(asked[0]).toBe(
      "/api/audit?view=changes&admin=s1&business=b1&type=support_request&record=q7&request=req-1234567890&q=twice&from=2026-12-01&to=2026-12-14&size=50",
    );
    expect((screen.getByRole("searchbox", { name: "Search the log" }) as HTMLInputElement).value).toBe("twice");
    expect(screen.queryByRole("searchbox", { name: "Find a business" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Clear Business: Harbour Birds" }));
    expect(lastUrl()).not.toContain("business=");
    fireEvent.click(screen.getByRole("button", { name: "Clear Record: support request q7" }));
    expect(lastUrl()).not.toMatch(/type=|record=/);
    fireEvent.click(screen.getByRole("button", { name: "Clear One action: req-1234…" }));
    expect(lastUrl()).not.toContain("request=");
    fireEvent.click(screen.getByRole("button", { name: "Any day" }));
    expect(lastUrl()).not.toMatch(/from=|to=/);
    cleanup();

    // A record named without its type, and a business the page has no name for.
    nav.query = "record=q7&business=b404";
    server();
    render(<AuditLog />);
    expect(await screen.findByRole("button", { name: "Clear Record: q7" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Clear Business: That business" })).toBeTruthy();
  });

  it("pages on the server: Next follows the cursor, Previous comes back, a page from a link goes by number", async () => {
    server();
    const { rerender } = render(<AuditLog />);
    await screen.findByRole("table", { name: "Admin audit log" });
    fireEvent.click(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Next/ }));
    expect(lastUrl()).toBe("/audit?page=2&cursor=c2");
    nav.query = "page=2&cursor=c2";
    const asked = server((p) => (p.startsWith("/api/audit?") ? { ...ANSWER, next: "c3" } : undefined));
    rerender(<AuditLog />);
    await waitFor(() => expect(asked).toContain("/api/audit?size=50&cursor=c2"));
    fireEvent.click(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Next/ }));
    expect(lastUrl()).toBe("/audit?page=3&cursor=c3");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Previous/ }),
    );
    expect(lastUrl()).toBe("/audit");
    cleanup();

    nav.query = "page=3";
    const cold = server();
    render(<AuditLog />);
    await screen.findByRole("table", { name: "Admin audit log" });
    expect(cold[0]).toBe("/api/audit?size=50&page=3");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Previous/ }),
    );
    expect(lastUrl()).toBe("/audit?page=2");
  });

  it("opens a row: the reason, before and after side by side, where it came from, and the trail", async () => {
    server();
    render(<AuditLog />);
    fireEvent.click(
      await screen.findByRole("row", { name: "Open: Ada Obi refunded a payment (partial) for Harbour Birds" }),
    );
    const panel = within(
      await screen.findByRole("dialog", { name: "Ada Obi refunded a payment (partial) for Harbour Birds" }),
    );
    expect(panel.getByText("“Charged twice in November”")).toBeTruthy();
    expect(panel.getByRole("link", { name: "Ada Obi" }).getAttribute("href")).toBe("/staff/s1");
    expect(panel.getByRole("link", { name: "Everything they did" }).getAttribute("href")).toBe("/audit?admin=s1");
    expect(panel.getByRole("link", { name: "Harbour Birds" }).getAttribute("href")).toBe("/businesses/b1");
    const about = panel.getAllByRole("link", { name: "Everything about it" }).map((l) => l.getAttribute("href"));
    expect(about).toEqual(["/audit?business=b1", "/audit?type=support_request&record=q7"]);
    expect(panel.getByRole("link", { name: "support request" }).getAttribute("href")).toBe("/support/q7");
    expect(panel.getByText("Chrome on macOS")).toBeTruthy();
    expect(panel.getByText("· 102.89.1.7")).toBeTruthy();
    expect(panel.getByText("req-1234567890")).toBeTruthy();
    expect(panel.getByRole("button", { name: "Copy the request id" })).toBeTruthy();

    // Before and after, each with its copy; the changed fields' lines marked; JSON in colour.
    const diff = within(await panel.findByRole("region", { name: "Before and after" }));
    const before = diff.getByLabelText("Before values");
    const after = diff.getByLabelText("After values");
    const marked = (pane: HTMLElement) =>
      [...pane.querySelectorAll("[data-changed]")].map((l) => l.textContent?.trim());
    // Only the lines that changed: inside "nested", only "a"; the braces and "status" stay plain.
    expect(marked(before)).toEqual(['"refundedKobo": 0,', '"a": 1']);
    expect(marked(after)).toEqual(['"refundedKobo": 500000,', '"a": 2', '"flag": true,', '"gone": null']);
    expect(after.querySelector('[data-token="key"]')!.textContent).toBe('"refundedKobo"');
    expect(after.querySelector('[data-token="number"]')!.textContent).toBe("500000");
    expect(after.querySelector('[data-token="string"]')!.textContent).toBe('"paid"');
    expect(after.querySelector('[data-token="true"]')).toBeTruthy();
    expect(after.querySelector('[data-token="null"]')).toBeTruthy();
    expect(diff.getByRole("button", { name: "Copy before" })).toBeTruthy();
    expect(diff.getByRole("button", { name: "Copy after" })).toBeTruthy();

    // The same action: the other row it wrote, and what it changed in the business's records.
    const same = within(panel.getByRole("region", { name: "The same action" }));
    expect(same.getByRole("link", { name: "1 more row from this action" }).getAttribute("href")).toBe(
      "/audit?request=req-1234567890",
    );
    expect(same.getByText(/Changed billing payment/).textContent).toBe(
      "Changed billing payment “FWX-2026-000012” (refundedKobo)",
    );
    expect(same.getByText("Made expense")).toBeTruthy();
    expect(same.getByText("Touched note")).toBeTruthy();
    fireEvent.click(panel.getByRole("link", { name: "Everything they did" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("opens a row with nothing kept, an unknown person, several rows from one action, and a refusal", async () => {
    server((p) =>
      p === "/api/audit/r2"
        ? {
            row: {
              ...ROWS[1],
              before: null,
              after: null,
              sameRequest: 0,
              records: [],
            },
          }
        : p === "/api/audit/r1"
          ? { row: { ...DETAIL, before: null, after: [1, 2], sameRequest: 4, records: [] } }
          : undefined,
    );
    render(<AuditLog />);
    fireEvent.click(await screen.findByRole("row", { name: "Open: who@x.ng failed to sign in (password)" }));
    const panel = within(await screen.findByRole("dialog"));
    expect(await panel.findByText("No values were kept for this.")).toBeTruthy();
    expect(panel.getByText("No reason was needed.")).toBeTruthy();
    expect(panel.getByText("who@x.ng")).toBeTruthy();
    expect(panel.getByText("An unknown device")).toBeTruthy();
    expect(panel.getByText("Not kept (before request ids)")).toBeTruthy();
    expect(panel.queryByRole("link")).toBeNull();
    fireEvent.click(panel.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    cleanup();
    server((p) =>
      p.startsWith("/api/audit?")
        ? {
            ...ANSWER,
            rows: [
              {
                ...ROWS[0],
                admin: { id: "s3", name: "", email: "kemi@fowlex.com" },
                target: { businessId: "b2", businessName: null, type: "plan", id: null },
              },
            ],
          }
        : p.startsWith("/api/audit/")
          ? { row: { ...DETAIL, before: null, after: [1, 2], sameRequest: 4, records: [] } }
          : undefined,
    );
    render(<AuditLog />);
    fireEvent.click(await screen.findByRole("row", { name: /^Open: kemi@fowlex.com/ }));
    const second = within(await screen.findByRole("dialog"));
    expect(second.getByRole("link", { name: "kemi@fowlex.com" }).getAttribute("href")).toBe("/staff/s3");
    expect(second.getByRole("link", { name: "A business no longer here" })).toBeTruthy();
    expect(second.queryByRole("link", { name: "plan" })).toBeNull();
    expect(second.getByText("plan")).toBeTruthy();
    expect(await second.findByText("4 more rows from this action")).toBeTruthy();
    expect(second.getByText("Nothing")).toBeTruthy();
    expect(second.queryByRole("button", { name: "Copy before" })).toBeNull();
    cleanup();

    server((p) =>
      p.startsWith("/api/audit/")
        ? new Response(JSON.stringify({ error: { code: "not_found", message: "That row isn't in the log." } }), {
            status: 404,
          })
        : undefined,
    );
    render(<AuditLog />);
    fireEvent.click(await screen.findByRole("row", { name: /^Open: Ada Obi/ }));
    expect(await screen.findByText("That row isn't in the log.")).toBeTruthy();
  });

  it("says when nothing matches, and when the log can't be read", async () => {
    server((p) => (p.startsWith("/api/audit?") ? { ...ANSWER, rows: [], total: 0, next: null } : undefined));
    render(<AuditLog />);
    expect(await screen.findByText("Nothing in the log matches")).toBeTruthy();
    expect(screen.queryByRole("navigation", { name: "Pages" })).toBeNull();
    cleanup();
    server(
      () =>
        new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
          status: 403,
        }),
    );
    render(<AuditLog />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
