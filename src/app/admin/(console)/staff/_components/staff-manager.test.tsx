// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { StaffManager, type StaffMember } from "./staff-manager";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/staff",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  nav.query = "";
  nav.replace.mockReset();
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
Element.prototype.scrollIntoView ??= function () {};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

const STAFF: StaffMember[] = [
  {
    id: "s1",
    name: "Ada Obi",
    email: "ada@fowlex.com",
    role: "super_admin",
    status: "active",
    enrolled: true,
    invited: false,
    lastLoginAt: "2026-12-14T08:00:00.000Z",
    isYou: true,
  },
  {
    id: "s2",
    name: "Bo Bello",
    email: "bo@fowlex.com",
    role: "support",
    status: "active",
    enrolled: true,
    invited: false,
    lastLoginAt: null,
    isYou: false,
  },
];

/** Every GET the page made, in order. */
const READS: string[] = [];
type Call = { method: string; path: string; body: unknown };
/** The server: GET /api/staff answers the list; changes answer `reply(call)` (204 by default). */
function server(reply: (call: Call) => Response = () => new Response(null, { status: 204 }), total = STAFF.length) {
  const calls: Call[] = [];
  const reads = READS;
  reads.length = 0;
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const call = {
        method: init?.method ?? "GET",
        path,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      if (call.method === "GET") {
        reads.push(path);
        const page = Number(new URL(path, "https://x").searchParams.get("page"));
        return new Response(JSON.stringify({ rows: STAFF, total, page, size: 50 }));
      }
      calls.push(call);
      return reply(call);
    }),
  );
  return calls;
}

async function open(name: string, item: string) {
  // The table's row (a phone shows the same as a card).
  const table = await screen.findByRole("table", { name: "Staff" });
  fireEvent.click(within(table).getByRole("button", { name: `Change ${name}` }));
  fireEvent.click(await screen.findByRole("menuitem", { name: item }));
}

describe("the Staff page", () => {
  it("lists the staff with their role and status, marking you", async () => {
    server();
    render(<StaffManager />);
    const table = await screen.findByRole("table", { name: "Staff" });
    expect(within(table).getByText("(you)")).toBeTruthy();
    expect(within(table).getByText("Super admin")).toBeTruthy();
    expect(within(table).getByText("Support")).toBeTruthy();
    expect(within(table).getAllByText("Active")).toHaveLength(2);
  });

  it("pages from the server and keeps the page and search in the address", async () => {
    nav.query = "page=2&q=bo";
    server(undefined, 120);
    const reads = READS;
    render(<StaffManager />);
    await screen.findByRole("table", { name: "Staff" });
    expect(reads[0]).toBe("/api/staff?page=2&size=50&q=bo");
    expect(screen.getByText("51–100")).toBeTruthy();
    expect((screen.getByLabelText("Search staff") as HTMLInputElement).value).toBe("bo");
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/staff?page=3&q=bo", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/staff?q=bo", { scroll: false });
    fireEvent.change(screen.getByLabelText("Search staff"), { target: { value: "cy" } });
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/staff?q=cy", { scroll: false }));
  });

  it("adds someone and shows their one-time password once", async () => {
    const calls = server(
      () => new Response(JSON.stringify({ id: "s3", password: "one-time-pass-16" }), { status: 201 }),
    );
    render(<StaffManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Add someone" }));
    const dialog = screen.getByRole("dialog", { name: "Add someone to the staff" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Cy Okafor" } });
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "cy@fowlex.com" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add and make a password" }));
    expect(await screen.findByText("one-time-pass-16")).toBeTruthy();
    expect(calls).toEqual([
      { method: "POST", path: "/api/staff", body: { name: "Cy Okafor", email: "cy@fowlex.com", role: "read_only" } },
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Done" }));
    expect(screen.queryByText("one-time-pass-16")).toBeNull();
  });

  it("shows a taken email under the field", async () => {
    server(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "taken", message: "Someone on the staff already has that email.", field: "email" },
          }),
          {
            status: 409,
          },
        ),
    );
    render(<StaffManager />);
    fireEvent.click(await screen.findByRole("button", { name: "Add someone" }));
    const dialog = screen.getByRole("dialog", { name: "Add someone to the staff" });
    fireEvent.change(within(dialog).getByLabelText("Name"), { target: { value: "Bo" } });
    fireEvent.change(within(dialog).getByLabelText("Email"), { target: { value: "bo@fowlex.com" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Add and make a password" }));
    expect(await within(dialog).findByText("Someone on the staff already has that email.")).toBeTruthy();
  });

  it("changes a role", async () => {
    const calls = server();
    render(<StaffManager />);
    await open("Bo Bello", "Change role");
    const dialog = screen.getByRole("dialog", { name: "Bo Bello's role" });
    const save = within(dialog).getByRole("button", { name: "Save role" });
    expect(save).toHaveProperty("disabled", true);
    fireEvent.click(within(dialog).getByRole("combobox", { name: "Role" }));
    fireEvent.click(await screen.findByRole("option", { name: "Billing" }));
    fireEvent.click(save);
    await waitFor(() => expect(calls).toEqual([{ method: "PATCH", path: "/api/staff/s2", body: { role: "billing" } }]));
  });

  it("says why the last super admin can't step down", async () => {
    server(
      () =>
        new Response(
          JSON.stringify({
            error: { code: "last_super_admin", message: "Fowlex needs at least one active super admin." },
          }),
          { status: 409 },
        ),
    );
    render(<StaffManager />);
    await open("Ada Obi", "Turn off");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    expect(await screen.findByText("Fowlex needs at least one active super admin.")).toBeTruthy();
  });

  it("turns someone off, and resets an authenticator", async () => {
    const calls = server();
    render(<StaffManager />);
    await open("Bo Bello", "Turn off");
    fireEvent.click(screen.getByRole("button", { name: "Turn off" }));
    await waitFor(() => expect(calls).toHaveLength(1));
    await open("Bo Bello", "Reset sign-in methods");
    fireEvent.change(screen.getByLabelText(/Why/), { target: { value: "Lost his phone on the bus" } });
    fireEvent.click(screen.getByRole("button", { name: "Reset sign-in methods" }));
    await waitFor(() =>
      expect(calls).toEqual([
        { method: "PATCH", path: "/api/staff/s2", body: { status: "disabled" } },
        { method: "DELETE", path: "/api/staff/s2/authenticator", body: { reason: "Lost his phone on the bus" } },
      ]),
    );
  });

  it("gives a colleague a new one-time password, with a reason, and shows it once", async () => {
    const calls = server((call) =>
      call.path.endsWith("/password")
        ? new Response(JSON.stringify({ password: "one-time-Pass-123" }))
        : new Response(null, { status: 204 }),
    );
    render(<StaffManager />);
    await open("Bo Bello", "Give a new password");
    fireEvent.change(screen.getByLabelText(/Why/), { target: { value: "Forgot it after leave" } });
    fireEvent.click(screen.getByRole("button", { name: "Make a one-time password" }));
    expect(await screen.findByText("one-time-Pass-123")).toBeTruthy();
    expect(calls).toEqual([
      { method: "POST", path: "/api/staff/s2/password", body: { reason: "Forgot it after leave" } },
    ]);
  });
});
