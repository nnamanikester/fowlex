// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { MessagesBoard } from "./messages-board";
import type { AnnouncementView } from "@/lib/messages/service";

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
Element.prototype.scrollIntoView ??= function () {};
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const ONE: AnnouncementView = {
  id: "a1",
  kind: "news",
  title: "Payroll is here",
  body: "Pay your staff from Fowlex.",
  audience: { kind: "plan", planKey: "growth", businessId: null, label: "Businesses on Growth" },
  startsAt: "2026-12-16T09:00:00.000Z",
  endsAt: "2026-12-30T09:00:00.000Z",
  endedAt: null,
  state: "showing",
  emailOwners: true,
  emailedTo: 1,
  dismissals: 3,
  byName: "Sade",
};
const PLANS = [
  { key: "growth", name: "Growth" },
  { key: "starter", name: "Starter" },
];

type Call = { path: string; method: string; body: Record<string, unknown> | undefined };
function api(handle: (call: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const call = { path, method: init.method ?? "GET", body: init.body ? JSON.parse(String(init.body)) : undefined };
      calls.push(call);
      const out = handle(call);
      return out instanceof Response ? out : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}

describe("the console's messages (plan step 7.8)", () => {
  it("lists each message's reach and takes one down", async () => {
    let list = [
      ONE,
      {
        ...ONE,
        id: "a2",
        kind: "notice" as const,
        title: "Old",
        state: "ended" as const,
        emailOwners: false,
        byName: "",
        endsAt: null,
      },
    ];
    const calls = api((c) => {
      if (c.method === "PATCH") list = list.map((a) => (a.id === "a1" ? { ...a, state: "ended" as const } : a));
      return { announcements: list, plans: PLANS, announcement: list[0] };
    });
    render(<MessagesBoard />);
    const board = within(await screen.findByRole("region", { name: "Messages" }));
    expect(board.getByText("Showing")).toBeTruthy();
    expect(
      board.getByText(/Businesses on Growth · What's new · from 16 Dec, 10:00 to 30 Dec, 10:00 · by Sade/),
    ).toBeTruthy();
    expect(board.getByText("Emailed to 1 owner · Put away by 3 people")).toBeTruthy();
    expect(board.getByText(/Notice · from .* · by Fowlex/)).toBeTruthy();
    expect(board.getAllByRole("button", { name: /Take down/ })).toHaveLength(1);
    fireEvent.click(board.getByRole("button", { name: "Take down Payroll is here" }));
    await waitFor(() => expect(board.queryByRole("button", { name: /Take down/ })).toBeNull());
    expect(calls.find((c) => c.method === "PATCH")!.path).toBe("/api/announcements/a1");
  });

  it("writes one for a plan, says what's wrong first, and sends it with the email", async () => {
    const calls = api((c) => {
      if (c.method === "POST") {
        const b = c.body!;
        if (!b.title)
          return new Response(
            JSON.stringify({ error: { code: "invalid", message: "Give it a title.", field: "title" } }),
            { status: 400 },
          );
        if (b.title === "Oops")
          return new Response(JSON.stringify({ error: { code: "x", message: "Something broke." } }), { status: 500 });
        return { announcement: ONE };
      }
      return { announcements: [], plans: PLANS };
    });
    render(<MessagesBoard />);
    expect(await screen.findByText("No messages yet")).toBeTruthy();
    const form = within(screen.getByRole("region", { name: "Write a message" }));
    fireEvent.click(form.getByRole("button", { name: "Send" }));
    expect(await form.findByText("Give it a title.")).toBeTruthy();
    fireEvent.change(form.getByLabelText("Title"), { target: { value: "Oops" } });
    fireEvent.click(form.getByRole("button", { name: "Send" }));
    expect(await form.findByText("Something broke.")).toBeTruthy();

    fireEvent.click(form.getByRole("radio", { name: "Notice" }));
    fireEvent.change(form.getByLabelText("Title"), { target: { value: "Payroll is here" } });
    fireEvent.change(form.getByLabelText("Message"), { target: { value: "Pay your staff." } });
    fireEvent.click(form.getByRole("combobox", { name: "For" }));
    fireEvent.click(screen.getByRole("option", { name: "Businesses on a plan" }));
    fireEvent.click(form.getByRole("combobox", { name: "Plan" }));
    fireEvent.click(screen.getByRole("option", { name: "Growth" }));
    fireEvent.change(form.getByLabelText("From (optional)"), { target: { value: "2026-12-20T09:00" } });
    fireEvent.change(form.getByLabelText("Until (optional)"), { target: { value: "2026-12-30T09:00" } });
    fireEvent.click(form.getByRole("switch", { name: "Email it to the owners too" }));
    fireEvent.click(form.getByRole("button", { name: "Send" }));
    await waitFor(() => expect((form.getByLabelText("Title") as HTMLInputElement).value).toBe(""));
    // Sent: ready for the next one, at its title.
    expect(document.activeElement).toBe(form.getByLabelText("Title"));
    const sent = calls.filter((c) => c.method === "POST").at(-1)!.body!;
    expect(sent).toMatchObject({
      kind: "notice",
      title: "Payroll is here",
      body: "Pay your staff.",
      audience: { kind: "plan", planKey: "growth", businessId: "" },
      emailOwners: true,
    });
    expect(String(sent.startsAt)).toMatch(/^2026-12-20T\d\d:00:00.000Z$/);
  });

  it("finds one business to write to", async () => {
    const calls = api((c) => {
      if (c.path.startsWith("/api/businesses")) return { businesses: [{ id: "b1", name: "Harbour Birds" }] };
      if (c.method === "POST") return { announcement: ONE };
      return { announcements: [], plans: PLANS };
    });
    render(<MessagesBoard />);
    const form = within(await screen.findByRole("region", { name: "Write a message" }));
    fireEvent.click(form.getByRole("combobox", { name: "For" }));
    fireEvent.click(screen.getByRole("option", { name: "One business" }));
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "harb" } });
    fireEvent.click(await form.findByRole("button", { name: "Harbour Birds" }));
    expect((form.getByLabelText("Business") as HTMLInputElement).value).toBe("Harbour Birds");
    // Choosing keeps the place on the field.
    expect(document.activeElement).toBe(form.getByLabelText("Business"));
    expect(form.queryByRole("list", { name: "Businesses found" })).toBeNull();
    fireEvent.change(form.getByLabelText("Title"), { target: { value: "Hello" } });
    fireEvent.change(form.getByLabelText("Message"), { target: { value: "Just you." } });
    fireEvent.click(form.getByRole("button", { name: "Send" }));
    await waitFor(() => expect(calls.some((c) => c.method === "POST")).toBe(true));
    expect(calls.find((c) => c.method === "POST")!.body).toMatchObject({
      kind: "news",
      audience: { kind: "business", businessId: "b1" },
      startsAt: "",
      endsAt: "",
      emailOwners: false,
    });
    // Typing again lets another be chosen; a failed search finds nothing.
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "zzz" } });
    expect((form.getByLabelText("Business") as HTMLInputElement).value).toBe("zzz");
  });

  it("finds nothing when the search fails, and says why the list can't load", async () => {
    api((c) =>
      c.path.startsWith("/api/businesses") ? new Response("{}", { status: 500 }) : { announcements: [], plans: [] },
    );
    render(<MessagesBoard />);
    const form = within(await screen.findByRole("region", { name: "Write a message" }));
    fireEvent.click(form.getByRole("combobox", { name: "For" }));
    fireEvent.click(screen.getByRole("option", { name: "One business" }));
    fireEvent.change(form.getByLabelText("Business"), { target: { value: "x" } });
    await new Promise((r) => setTimeout(r, 400));
    expect(form.queryByRole("list", { name: "Businesses found" })).toBeNull();
    cleanup();
    api(
      () =>
        new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
          status: 403,
        }),
    );
    render(<MessagesBoard />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
