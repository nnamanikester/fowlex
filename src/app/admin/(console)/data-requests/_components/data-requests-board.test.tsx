// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { DataRequestsBoard } from "./data-requests-board";
import type { DataRequestView } from "@/lib/admin/data-requests";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/data-requests",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const saved = vi.hoisted(() => ({ names: [] as string[] }));
beforeEach(() => {
  saved.names = [];
  URL.createObjectURL = vi.fn(() => "blob:x");
  URL.revokeObjectURL = vi.fn();
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
    saved.names.push(this.download);
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.query = "";
  nav.replace.mockReset();
});

const EXPORT: DataRequestView = {
  id: "r1",
  businessId: "b1",
  businessName: "Harbour Birds",
  kind: "export",
  requestedBy: "Ada, owner, by email",
  note: "For her accountant",
  byName: "Sade",
  at: "2026-12-16T09:00:00.000Z",
  records: 1,
  deletion: null,
};
const DELETION: DataRequestView = {
  ...EXPORT,
  id: "r2",
  businessName: "",
  kind: "deletion",
  note: "",
  byName: "",
  records: null,
  deletion: { status: "scheduled", scheduledFor: "2027-01-15T09:00:00.000Z" },
};

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(handle: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const out = handle(c);
      return out instanceof Response ? out : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}
const paged = (rows: DataRequestView[], over: Record<string, unknown> = {}) => ({
  rows,
  total: rows.length,
  page: 1,
  size: 25,
  counts: { all: rows.length, export: 0, deletion: 0 },
  ...over,
});
const refuse = (message: string, field?: string, status = 400) =>
  new Response(JSON.stringify({ error: { code: "x", message, field } }), { status });

describe("data requests in the console (plan step 7.9)", () => {
  it("lists each request with who asked and where it stands", async () => {
    api(() =>
      paged([
        EXPORT,
        DELETION,
        { ...DELETION, id: "r3", deletion: { status: "odd", scheduledFor: DELETION.deletion!.scheduledFor } },
        { ...DELETION, id: "r4", deletion: null },
      ]),
    );
    render(<DataRequestsBoard canExport canDelete={false} />);
    const list = within(await screen.findByRole("region", { name: "Requests" }));
    expect(list.getByText("Copy sent")).toBeTruthy();
    expect(list.getByText("A copy of its data: 1 record.")).toBeTruthy();
    expect(list.getByText(/Asked by Ada, owner, by email · handled by Sade on 16 Dec 2026/)).toBeTruthy();
    expect(list.getByText("For her accountant")).toBeTruthy();
    expect(list.getByText("Deletion scheduled")).toBeTruthy();
    expect(list.getAllByText("Its data deleted, on 15 Jan 2027 once confirmed.")).toHaveLength(2);
    expect(list.getByText("odd")).toBeTruthy();
    expect(list.getByText("Its data deleted.")).toBeTruthy();
    expect(list.getAllByRole("link", { name: "A business" })[0].getAttribute("href")).toBe("/businesses/b1");
    // Export only: no choice of kind.
    expect(within(screen.getByRole("region", { name: "Handle a request" })).queryByRole("radiogroup")).toBeNull();
    expect(screen.getByRole("button", { name: "Export their data" })).toBeTruthy();
  });

  it("pages the requests and keeps the kind and page in the address, with counts", async () => {
    nav.query = "kind=export&page=2";
    const calls = api(() => paged([EXPORT], { total: 60, page: 2, counts: { all: 80, export: 60, deletion: 20 } }));
    render(<DataRequestsBoard canExport canDelete />);
    const list = within(await screen.findByRole("region", { name: "Requests" }));
    await list.findByText("Copy sent");
    expect(calls[0].path).toBe("/api/data-requests?page=2&size=25&kind=export");
    expect(list.getByRole("radio", { name: "Copies 60" }).getAttribute("aria-checked")).toBe("true");
    expect(list.getByRole("radio", { name: "Deletions 20" })).toBeTruthy();
    expect(list.getByText("26–50")).toBeTruthy();
    fireEvent.click(list.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/data-requests?kind=export&page=3", { scroll: false });
    fireEvent.click(list.getByRole("radio", { name: "All 80" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/data-requests", { scroll: false });
  });

  it("says when there are none of a kind", async () => {
    nav.query = "kind=deletion";
    api(() => paged([]));
    render(<DataRequestsBoard canExport canDelete />);
    expect(await screen.findByText("No deletions asked for yet")).toBeTruthy();
    cleanup();
    nav.query = "kind=export";
    api(() => paged([]));
    render(<DataRequestsBoard canExport canDelete />);
    expect(await screen.findByText("No copies sent yet")).toBeTruthy();
  });

  it("exports a business's data to a file, after saying what's missing", async () => {
    const calls = api((c) => {
      if (c.path.startsWith("/api/businesses")) return { businesses: [{ id: "b1", name: "Harbour Birds" }] };
      if (c.method === "POST")
        return c.body!.requestedBy
          ? new Response(new Uint8Array([80, 75, 3, 4]), {
              headers: { "content-disposition": 'attachment; filename="fowlex-harbour-birds-2026-12-16.zip"' },
            })
          : refuse("Say who asked.", "requestedBy");
      return paged([]);
    });
    render(<DataRequestsBoard canExport canDelete />);
    expect(await screen.findByText("No requests yet")).toBeTruthy();
    const form = within(screen.getByRole("region", { name: "Handle a request" }));
    fireEvent.click(form.getByRole("button", { name: "Export their data" }));
    expect(await form.findByText("Choose the business first.")).toBeTruthy();
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "harb" } });
    fireEvent.click(await form.findByRole("button", { name: "Harbour Birds" }));
    // Choosing keeps the place on the field.
    expect(document.activeElement).toBe(form.getByLabelText("Business"));
    fireEvent.click(form.getByRole("button", { name: "Export their data" }));
    expect(await form.findByText("Say who asked.")).toBeTruthy();
    fireEvent.change(form.getByLabelText("Who asked, and how"), { target: { value: "Ada, owner, by email" } });
    fireEvent.change(form.getByLabelText("Note (optional)"), { target: { value: "For her accountant" } });
    fireEvent.click(form.getByRole("button", { name: "Export their data" }));
    await waitFor(() => expect(saved.names).toHaveLength(1));
    expect(saved.names[0]).toBe("fowlex-harbour-birds-2026-12-16.zip");
    expect(calls.filter((c) => c.method === "POST").at(-1)!.body).toEqual({
      kind: "export",
      businessId: "b1",
      requestedBy: "Ada, owner, by email",
      note: "For her accountant",
    });
    expect((form.getByLabelText("Who asked, and how") as HTMLInputElement).value).toBe("");
  });

  it("schedules a deletion with a reason and the name typed, and says when it fails", async () => {
    let fail = true;
    const calls = api((c) => {
      if (c.path.startsWith("/api/businesses")) return { businesses: [{ id: "b1", name: "★" }] };
      if (c.method === "POST")
        return fail ? refuse("Its deletion is scheduled already.", undefined, 409) : { status: "scheduled" };
      return paged([]);
    });
    render(<DataRequestsBoard canExport canDelete />);
    const form = within(await screen.findByRole("region", { name: "Handle a request" }));
    fireEvent.click(form.getByRole("radio", { name: "Their data deleted" }));
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "x" } });
    fireEvent.click(await form.findByRole("button", { name: "★" }));
    fireEvent.change(form.getByLabelText("Who asked, and how"), { target: { value: "Ada, by phone" } });
    fireEvent.change(form.getByLabelText("Why"), { target: { value: "Closing the farm for good" } });
    fireEvent.change(form.getByLabelText("Type the business's name to confirm"), { target: { value: "★" } });
    fireEvent.click(form.getByRole("button", { name: "Schedule the deletion" }));
    expect(await form.findByText("Its deletion is scheduled already.")).toBeTruthy();
    fail = false;
    fireEvent.click(form.getByRole("button", { name: "Schedule the deletion" }));
    await waitFor(() => expect((form.getByLabelText("Why") as HTMLInputElement).value).toBe(""));
    expect(calls.filter((c) => c.method === "POST").at(-1)!.body).toMatchObject({
      kind: "deletion",
      reason: "Closing the farm for good",
      confirmName: "★",
    });
    // Typing again lets another business be chosen.
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "y" } });
    expect((form.getByLabelText("Business") as HTMLInputElement).value).toBe("y");
    expect(saved.names).toEqual([]);
  });

  it("offers deletion alone to a role that may only delete, nothing to one that may neither, and says why it can't load", async () => {
    api((c) => (c.path.startsWith("/api/businesses") ? refuse("down", undefined, 500) : paged([])));
    render(<DataRequestsBoard canExport={false} canDelete />);
    const form = within(await screen.findByRole("region", { name: "Handle a request" }));
    expect(form.getByRole("button", { name: "Schedule the deletion" })).toBeTruthy();
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "x" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(form.queryByRole("list", { name: "Businesses found" })).toBeNull();
    cleanup();
    api(() => paged([]));
    render(<DataRequestsBoard canExport={false} canDelete={false} />);
    await screen.findByText("No requests yet");
    expect(screen.queryByRole("region", { name: "Handle a request" })).toBeNull();
    cleanup();
    api(() => refuse("Your role can't do this.", undefined, 403));
    render(<DataRequestsBoard canExport canDelete />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
