// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SupportDesk } from "./support-desk";
import { shortAgo } from "./words";
import { SLA_DEFAULTS } from "@/lib/help/sla";
import type { DeskTicket } from "@/lib/help/support-desk";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  usePathname: () => "/support",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/app/admin/_components/console-context", () => ({
  useConsole: () => ({ can: () => true, why: () => "" }),
}));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};
let wide = true;
beforeEach(() => {
  wide = true;
  window.matchMedia = vi.fn(() => ({
    matches: wide,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as never;
  vi.stubGlobal("requestAnimationFrame", (f: () => void) => f());
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.query = "";
  nav.replace.mockReset();
  toast.success.mockReset();
});

const HOUR = 3_600_000;
const iso = (h: number) => new Date(Date.now() - h * HOUR).toISOString();
const row = (f: Partial<DeskTicket> & { id: string; name: string }): DeskTicket => ({
  number: `SUP-${f.id}`,
  businessId: `b-${f.id}`,
  businessName: "Owerri Broilers",
  topic: "Money, payments or the wallet",
  status: "open",
  priority: "normal",
  tags: [],
  assignee: null,
  preview: "The money isn't in my wallet.",
  lastFrom: "person",
  lastMessageAt: iso(2),
  sla: null,
  awaitingSince: iso(2),
  unread: false,
  ...f,
});
const ROWS = [
  row({ id: "t1", name: "Tunde Okafor", priority: "urgent", tags: ["paystack"], unread: true }),
  row({
    id: "t2",
    name: "Chika Eze",
    businessName: "Harbour Birds",
    assignee: { id: "s1", name: "Sade" },
    awaitingSince: iso(1),
  }),
  row({ id: "t3", name: "Femi Lawal", status: "waiting", awaitingSince: null, lastFrom: "staff" }),
];
const DESK = {
  rows: ROWS,
  page: 1,
  size: 50,
  total: 3,
  counts: { unassigned: 2, mine: 1, open: 2, waiting: 1, resolved: 4, all: 7 },
  tags: ["bug", "paystack"],
  targets: SLA_DEFAULTS,
  strip: { open: 2, late: 1, dueSoon: 1, unassigned: 2, resolvedToday: 3 },
};
const ticket = (over: Record<string, unknown> = {}) => ({
  id: "t1",
  number: "SUP-000101",
  businessId: "b1",
  businessName: "Owerri Broilers",
  name: "Tunde Okafor",
  email: "tunde@owerri.ng",
  role: "Owner",
  plan: "Growth",
  topic: "Money, payments or the wallet",
  status: "open",
  page: "/wallet",
  assignee: "",
  assigneeId: null,
  priority: "urgent",
  tags: ["paystack"],
  sla: { dueAt: iso(-1), minutesLeft: -90, state: "breached" },
  firstResponseAt: null,
  screenshot: { url: "/api/support/t1/screenshot", name: "shot.png" },
  appVersion: "a1b2c3d",
  userAgent: "Mozilla/5.0 (Linux; Android 14) Chrome/131",
  createdAt: iso(3),
  events: [
    {
      kind: "message",
      id: "m1",
      from: "person",
      byName: "Tunde Okafor",
      text: "The money isn't in my wallet.",
      at: iso(3),
    },
    { kind: "note", id: "n1", byName: "Sade", text: "Checked Treasury: still waiting.", at: iso(2) },
    { kind: "message", id: "m2", from: "staff", byName: "Sade", text: "We're checking with Paystack.", at: iso(1) },
  ],
  context: {
    business: { id: "b1", name: "Owerri Broilers", status: "active", joinedAt: "2026-03-11T09:00:00.000Z" },
    subscription: { status: "past_due", interval: "monthly" },
    owner: { name: "Tunde Okafor", email: "tunde@owerri.ng" },
    others: [{ id: "t9", number: "SUP-000090", topic: "A question", status: "resolved", lastMessageAt: iso(100) }],
  },
  team: [
    { id: "s1", name: "Sade", isYou: true },
    { id: "s2", name: "Tunde Bakare", isYou: false },
  ],
  ...over,
});
const MACROS = [
  {
    id: "m1",
    title: "Paying yearly",
    body: "Hi {{name}}, switch to yearly in Billing.",
    uses: 14,
    updatedByName: "Sade",
  },
  { id: "m2", title: "Update the app", body: "Close Fowlex and open it again.", uses: 1, updatedByName: "" },
];

type Call = { path: string; method: string; body?: Record<string, unknown> };
function api(handle: (c: Call) => unknown = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const c = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(c);
      const own = handle(c);
      if (own instanceof Response) return own;
      const out =
        own ??
        (c.path.startsWith("/api/support?")
          ? DESK
          : c.path.startsWith("/api/support/macros?")
            ? { rows: MACROS, total: MACROS.length, page: 1, size: 25 }
            : c.path === "/api/support/macros"
              ? { macro: { id: "m3" } }
              : c.path.startsWith("/api/support/macros/")
                ? c.method === "POST"
                  ? { text: "Hi Tunde, switch to yearly in Billing." }
                  : c.method === "DELETE"
                    ? null
                    : { macro: {} }
                : c.path.startsWith("/api/support/t")
                  ? {
                      request: ticket(
                        c.method === "PATCH" && c.body?.priority
                          ? { priority: c.body.priority }
                          : c.method !== "GET"
                            ? { status: c.body?.resolve ? "resolved" : "open" }
                            : {},
                      ),
                    }
                  : {});
      return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}

describe("the Support inbox (the support redo)", () => {
  it("shows queues with counts, the strip, and each message with its timer, priority, tags and who's on it", async () => {
    const calls = api();
    render(<SupportDesk />);
    const list = within(await screen.findByRole("list", { name: "Messages in this queue" }));
    expect(calls[0].path).toBe("/api/support?queue=open&page=1&size=50");
    const glance = within(screen.getByRole("list", { name: "At a glance" }));
    expect(glance.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "2 Open",
      "1 Late",
      "1 Due within the hour",
      "2 Unassigned",
      "3 Resolved today",
    ]);
    const first = list.getByRole("button", {
      name: "Unread: Tunde Okafor, Owerri Broilers: Money, payments or the wallet",
    });
    // Urgent, an hour's target, two hours ago: late. Live from awaitingSince.
    expect(within(first).getByText(/^Late by 1h/)).toBeTruthy();
    expect(within(first).getByText("Urgent")).toBeTruthy();
    expect(within(first).getByText("paystack")).toBeTruthy();
    expect(within(first).getByText("Unassigned")).toBeTruthy();
    const second = list.getByRole("button", { name: /^Chika Eze/ });
    expect(within(second).getByText("Sade")).toBeTruthy();
    expect(within(second).getByText(/^Due in 7h/)).toBeTruthy();
    expect(within(list.getByRole("button", { name: /^Femi Lawal/ })).getByText(/^You:/)).toBeTruthy();

    const queues = within(screen.getByRole("navigation", { name: "Queues" }));
    expect(queues.getByRole("button", { name: /^Open ?2$/ }).getAttribute("aria-current")).toBe("page");
    fireEvent.click(queues.getByRole("button", { name: /^Mine ?1$/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/support?queue=mine", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Priority: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Urgent" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/support?priority=urgent", { scroll: false });
    fireEvent.click(screen.getByRole("button", { name: "Tag: Any" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "bug" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/support?tag=bug", { scroll: false });
    fireEvent.change(screen.getByLabelText("Search messages"), { target: { value: "wallet" } });
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/support?q=wallet", { scroll: false }));
    expect(screen.getByText("Choose a message")).toBeTruthy();
  });

  it("opens a message: the timeline with notes set apart, the business, and changes to who's on it, priority and tags", async () => {
    const calls = api();
    nav.query = "open=t1";
    render(<SupportDesk />);
    const msg = within(await screen.findByRole("region", { name: "SUP-000101, Money, payments or the wallet" }));
    expect(msg.getByText("Late by 1h 30m")).toBeTruthy();
    // The topic wraps on a phone rather than being cut short.
    expect(msg.getByRole("heading", { name: "Money, payments or the wallet" }).className).not.toContain("truncate");
    const timeline = within(msg.getByRole("list", { name: "Conversation" }));
    const note = timeline.getByRole("listitem", { name: "Internal note" });
    expect(note.textContent).toContain("Checked Treasury: still waiting.");
    expect(timeline.getByText(/^Sade, Fowlex/)).toBeTruthy();
    const about = within(msg.getByRole("region", { name: "About the business" }));
    expect(about.getByText(/past due, monthly/)).toBeTruthy();
    expect(about.getByRole("button", { name: /Look as this business/ })).toBeTruthy();
    fireEvent.click(about.getByRole("button", { name: "More" }));
    expect(about.getByText("/wallet")).toBeTruthy();
    expect(about.getByRole("link", { name: /Their screenshot/ }).getAttribute("href")).toBe(
      "/api/support/t1/screenshot",
    );
    expect(about.getByRole("link", { name: /SUP-000090/ }).getAttribute("href")).toBe("/support?queue=all&open=t9");

    fireEvent.click(msg.getByRole("button", { name: "On it: Nobody" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Tunde Bakare" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ assign: "s2" }));
    fireEvent.click(msg.getByRole("button", { name: "On it: Nobody" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Sade (you)" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ assign: "me" }));
    fireEvent.click(msg.getByRole("button", { name: "On it: Nobody" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Nobody" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ assign: null }));
    fireEvent.click(msg.getByRole("button", { name: "Priority: Urgent" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Low" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Priority: low", expect.anything()));

    const tags = within(msg.getByRole("list", { name: "Tags" }));
    fireEvent.click(tags.getByRole("button", { name: "Remove the tag paystack" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ tags: [] }));
    fireEvent.click(tags.getByRole("button", { name: /Tag/ }));
    fireEvent.change(tags.getByLabelText("New tag"), { target: { value: "payout" } });
    fireEvent.keyDown(tags.getByLabelText("New tag"), { key: "Enter" });
    await waitFor(() =>
      expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ tags: ["paystack", "payout"] }),
    );
    fireEvent.click(tags.getByRole("button", { name: /Tag/ }));
    fireEvent.keyDown(tags.getByLabelText("New tag"), { key: "Escape" });
    expect(tags.queryByLabelText("New tag")).toBeNull();

    fireEvent.click(msg.getByRole("button", { name: /Resolve/ }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Resolved", expect.anything()));
    fireEvent.click(msg.getByRole("button", { name: "Close the message" }));
    expect(nav.replace).toHaveBeenLastCalledWith("/support", { scroll: false });
  });

  it("replies (emailed and in their app) and adds notes (never sent), clearly apart, with saved replies", async () => {
    const calls = api();
    nav.query = "open=t1";
    render(<SupportDesk />);
    const reply = await screen.findByRole("form", { name: "Reply to Tunde" });
    expect(within(reply).getByText(/Emailed to tunde@owerri.ng and shown in their app/)).toBeTruthy();
    const box = within(reply).getByLabelText("Reply to Tunde");
    expect((within(reply).getByRole("button", { name: "Send reply" }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.click(within(reply).getByRole("button", { name: /Saved replies/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Paying yearly/ }));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toBe("Hi Tunde, switch to yearly in Billing."));
    expect(calls.find((c) => c.path === "/api/support/macros/m1")!.body).toEqual({ ticketId: "t1" });
    fireEvent.click(within(reply).getByRole("button", { name: /Saved replies/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Update the app/ }));
    await waitFor(() => expect((box as HTMLTextAreaElement).value).toContain("\n\nHi Tunde"));

    fireEvent.change(box, { target: { value: "It has landed now." } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Sent to Tunde", expect.anything()));
    expect(calls.find((c) => c.path === "/api/support/t1/reply")!.body).toEqual({
      text: "It has landed now.",
      resolve: false,
    });
    fireEvent.change(box, { target: { value: "All done." } });
    fireEvent.click(within(reply).getByRole("button", { name: "Send and resolve" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Replied and resolved", expect.anything()));

    fireEvent.click(screen.getByRole("tab", { name: /Internal note/ }));
    const note = screen.getByRole("form", { name: "Internal note" });
    expect(within(note).getByText(/Never sent to Tunde/)).toBeTruthy();
    expect(within(note).queryByRole("button", { name: /Saved replies/ })).toBeNull();
    fireEvent.change(within(note).getByLabelText("Internal note"), { target: { value: "Paystack confirmed." } });
    fireEvent.click(within(note).getByRole("button", { name: "Add note" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Note added", expect.anything()));
    expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ note: "Paystack confirmed." });
  });

  it("works from the keyboard: j and k move, r replies, n notes, e resolves, a takes it, / searches, Escape closes", async () => {
    api();
    render(<SupportDesk />);
    await screen.findByRole("list", { name: "Messages in this queue" });
    // The keys are listened for once the list is in; on a slow machine that's a moment after it shows.
    // Enter again opens the same message, so pressing until it does is safe.
    await waitFor(() => {
      fireEvent.keyDown(window, { key: "Enter" });
      expect(nav.replace).toHaveBeenLastCalledWith("/support?open=t1", { scroll: false });
    });
    cleanup();

    nav.query = "open=t1";
    const sent = api();
    render(<SupportDesk />);
    await screen.findByRole("form", { name: "Reply to Tunde" });
    fireEvent.keyDown(window, { key: "j" });
    expect(nav.replace).toHaveBeenLastCalledWith("/support?open=t2", { scroll: false });
    fireEvent.keyDown(window, { key: "k" });
    expect(nav.replace).toHaveBeenLastCalledWith("/support?open=t1", { scroll: false });
    fireEvent.keyDown(window, { key: "n" });
    expect(document.activeElement?.getAttribute("placeholder")).toBe("Only Fowlex's team sees this.");
    // Typing in the box: the keys are letters, not commands.
    fireEvent.keyDown(document.activeElement!, { key: "e" });
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    fireEvent.keyDown(window, { key: "r" });
    expect(document.activeElement?.getAttribute("placeholder")).toMatch(/^Write to Tunde/);
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(window, { key: "a" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("It's yours", expect.anything()));
    fireEvent.keyDown(window, { key: "e" });
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Resolved", expect.anything()));
    expect(sent.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([
      { assign: "me" },
      { status: "resolved" },
    ]);
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(screen.getByLabelText("Search messages"));
    (document.activeElement as HTMLElement).blur();
    fireEvent.keyDown(window, { key: "x" });
    fireEvent.keyDown(window, { key: "Escape" });
    expect(nav.replace).toHaveBeenLastCalledWith("/support", { scroll: false });
  });

  it("on a narrower screen opens the message in a sheet, and a resolved one can be opened again", async () => {
    wide = false;
    const calls = api((c) =>
      c.path === "/api/support/t1" && c.method === "GET"
        ? { request: ticket({ status: "resolved", sla: null }) }
        : undefined,
    );
    nav.query = "open=t1";
    render(<SupportDesk />);
    const sheet = within(await screen.findByRole("dialog", { name: "Message" }));
    await sheet.findByRole("region", { name: "SUP-000101, Money, payments or the wallet" });
    expect(sheet.queryByRole("button", { name: "Close the message" })).toBeNull();
    expect(sheet.queryByRole("button", { name: "Send and resolve" })).toBeNull();
    fireEvent.click(sheet.getByRole("button", { name: "Open again" }));
    await waitFor(() => expect(calls.filter((c) => c.method === "PATCH").at(-1)!.body).toEqual({ status: "open" }));
  });

  it("is calm when a queue is empty, says when it can't load, and pages", async () => {
    api((c) => (c.path.startsWith("/api/support?") ? { ...DESK, rows: [], total: 0, tags: [] } : undefined));
    nav.query = "queue=mine";
    render(<SupportDesk />);
    expect(await screen.findByText("Nothing on you")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Tag: Any" })).toBeNull();
    cleanup();
    api((c) => (c.path.startsWith("/api/support?") ? { ...DESK, total: 120 } : undefined));
    nav.query = "";
    render(<SupportDesk />);
    fireEvent.click(
      within(await screen.findByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Next/ }),
    );
    expect(nav.replace).toHaveBeenLastCalledWith("/support?page=2", { scroll: false });
    cleanup();
    api(() => new Response(JSON.stringify({ error: { code: "forbidden", message: "Not for you." } }), { status: 403 }));
    nav.query = "open=t1";
    render(<SupportDesk />);
    expect((await screen.findAllByText("Not for you.")).length).toBeGreaterThan(0);
    cleanup();
    api((c) =>
      c.method === "PATCH" ||
      c.path.endsWith("/reply") ||
      (c.path.startsWith("/api/support/macros/") && c.method === "POST")
        ? new Response(JSON.stringify({ error: { code: "invalid", message: "Write the reply." } }), { status: 400 })
        : undefined,
    );
    render(<SupportDesk />);
    const reply = await screen.findByRole("form", { name: "Reply to Tunde" });
    fireEvent.change(within(reply).getByLabelText("Reply to Tunde"), { target: { value: "x" } });
    fireEvent.click(within(reply).getByRole("button", { name: "Send reply" }));
    expect(await screen.findByText("Write the reply.")).toBeTruthy();
    fireEvent.click(within(reply).getByRole("button", { name: /Saved replies/ }));
    fireEvent.click(screen.getByRole("menuitem", { name: /Paying yearly/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /Resolve/ })[0]);
    await waitFor(() => expect(screen.getAllByText("Write the reply.").length).toBeGreaterThan(0));
  });

  it("manages saved replies: add, change and remove", async () => {
    const calls = api();
    nav.query = "tab=replies";
    render(<SupportDesk />);
    const list = within(await screen.findByRole("list", { name: "Saved replies" }));
    expect(list.getByText("Used 14 times · last changed by Sade")).toBeTruthy();
    expect(list.getByText("Used once")).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Add a saved reply/ }));
    let sheet = within(screen.getByRole("dialog", { name: "Add a saved reply" }));
    fireEvent.change(sheet.getByLabelText("Title"), { target: { value: "Transfer waiting" } });
    fireEvent.change(sheet.getByLabelText("The reply"), { target: { value: "Hi {{name}}, we're on it." } });
    fireEvent.click(sheet.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved reply added", expect.anything()));
    expect(calls.find((c) => c.path === "/api/support/macros" && c.method === "POST")!.body).toEqual({
      title: "Transfer waiting",
      body: "Hi {{name}}, we're on it.",
    });

    fireEvent.click(list.getByRole("button", { name: "Change Update the app" }));
    sheet = within(screen.getByRole("dialog", { name: "Change the saved reply" }));
    expect((sheet.getByLabelText("Title") as HTMLInputElement).value).toBe("Update the app");
    fireEvent.click(sheet.getByRole("button", { name: "Cancel" }));
    fireEvent.click(list.getByRole("button", { name: "Change Update the app" }));
    sheet = within(screen.getByRole("dialog", { name: "Change the saved reply" }));
    fireEvent.click(sheet.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved reply changed", expect.anything()));

    fireEvent.click(list.getByRole("button", { name: "Remove Paying yearly" }));
    const confirm = within(screen.getByRole("dialog", { name: 'Remove "Paying yearly"' }));
    fireEvent.click(confirm.getByRole("button", { name: "Remove it" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Saved reply removed", expect.anything()));
    expect(calls.find((c) => c.method === "DELETE")!.path).toBe("/api/support/macros/m1");
  });

  it("pages saved replies and searches them, in the address", async () => {
    const calls = api((c) =>
      c.path.startsWith("/api/support/macros?page")
        ? { rows: MACROS, total: 60, page: 2, size: 25 }
        : c.path.startsWith("/api/support/macros?")
          ? { rows: MACROS, total: 2, page: 1, size: 50 }
          : undefined,
    );
    nav.query = "tab=replies&repliesPage=2&repliesQ=pay";
    render(<SupportDesk />);
    await screen.findByRole("list", { name: "Saved replies" });
    // The reply's picker asks for the most used; the tab asks for its page.
    expect(calls.map((c) => c.path)).toEqual(
      expect.arrayContaining(["/api/support/macros?size=50", "/api/support/macros?page=2&size=25&q=pay"]),
    );
    expect(await screen.findByText("26–50")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/support?tab=replies&repliesPage=3&repliesQ=pay", {
      scroll: false,
    });
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/support?tab=replies&repliesQ=pay", { scroll: false });
    fireEvent.change(screen.getByLabelText("Search saved replies"), { target: { value: "feed" } });
    await waitFor(() =>
      expect(nav.replace).toHaveBeenLastCalledWith("/support?tab=replies&repliesQ=feed", { scroll: false }),
    );
  });

  it("says when no saved reply matches the search", async () => {
    api((c) => (c.path.startsWith("/api/support/macros?page") ? { rows: [], total: 0, page: 1, size: 25 } : undefined));
    nav.query = "tab=replies&repliesQ=zzz";
    render(<SupportDesk />);
    expect(await screen.findByText(/No saved reply has/)).toBeTruthy();
  });

  it("shows saving errors, and an empty list", async () => {
    api((c) =>
      c.path.startsWith("/api/support/macros?")
        ? { rows: [], total: 0, page: 1, size: 25 }
        : c.path === "/api/support/macros"
          ? new Response(
              JSON.stringify({ error: { code: "invalid", message: "Give it a short title.", field: "title" } }),
              { status: 400 },
            )
          : undefined,
    );
    nav.query = "tab=replies";
    render(<SupportDesk />);
    expect(await screen.findByText("No saved replies yet")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Add a saved reply/ }));
    const sheet = within(screen.getByRole("dialog", { name: "Add a saved reply" }));
    fireEvent.click(sheet.getByRole("button", { name: "Save" }));
    expect(await sheet.findByText("Give it a short title.")).toBeTruthy();
  });

  it("says how long ago, short", () => {
    const now = Date.parse("2026-12-20T12:00:00Z");
    expect(shortAgo("2026-12-20T12:00:00Z", now)).toBe("now");
    expect(shortAgo("2026-12-20T11:45:00Z", now)).toBe("15m");
    expect(shortAgo("2026-12-20T09:00:00Z", now)).toBe("3h");
    expect(shortAgo("2026-12-19T09:00:00Z", now)).toBe("Yesterday");
    expect(shortAgo("2026-12-12T09:00:00Z", now)).toBe("12 Dec");
    act(() => undefined);
  });
});
