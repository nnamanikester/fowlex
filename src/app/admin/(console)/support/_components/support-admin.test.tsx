// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SupportInbox } from "./support-inbox";
import { SupportThread } from "./support-thread";
import { SupportSettings } from "../../settings/_components/support-settings";
import type { InboxRow, InboxThread } from "@/lib/help/support-admin";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
Element.prototype.scrollIntoView ??= function () {};

type Call = { method: string; path: string; body: unknown };
function serve(answer: (c: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const call = {
        method: init?.method ?? "GET",
        path,
        body: init?.body ? JSON.parse(String(init.body)) : undefined,
      };
      calls.push(call);
      const reply = answer(call);
      return reply instanceof Response ? reply : new Response(JSON.stringify(reply), { status: 200 });
    }),
  );
  return calls;
}

const ROW: InboxRow = {
  id: "s1",
  number: "SUP-000001",
  businessId: "b1",
  businessName: "Fowlex Farms",
  name: "Ada Obi",
  email: "ada@farm.ng",
  role: "Owner",
  plan: "Growth",
  topic: "Something isn't working",
  status: "open",
  page: "/inventory",
  assignee: "",
  preview: "The feed doesn't show.",
  lastFrom: "person",
  lastMessageAt: "2026-12-10T10:00:00.000Z",
  createdAt: "2026-12-10T10:00:00.000Z",
};
const THREAD: InboxThread = {
  ...ROW,
  messages: [{ id: "m1", from: "person", byName: "Ada Obi", text: "The feed doesn't show.", at: ROW.createdAt }],
  notes: [],
  screenshot: { url: "/api/support/s1/screenshot", name: "shot.png" },
  appVersion: "abc1234",
  userAgent: "Mozilla/5.0 Chrome/131",
  assigneeId: null,
};

describe("the Support inbox", () => {
  it("lists open messages with the business, page and plan, filters by status, and searches", async () => {
    const calls = serve(() => ({ requests: [ROW] }));
    render(<SupportInbox />);
    const link = await screen.findByRole("link", { name: /SUP-000001/ });
    expect(link.getAttribute("href")).toBe("/support/s1");
    expect(within(link).getByText("Fowlex Farms")).toBeTruthy();
    expect(within(link).getByText("/inventory")).toBeTruthy();
    expect(within(link).getByText(/Ada Obi, Owner · Growth/)).toBeTruthy();
    expect(calls[0].path).toBe("/api/support?status=open");
    fireEvent.click(screen.getByRole("radio", { name: "All" }));
    await waitFor(() => expect(calls.at(-1)!.path).toBe("/api/support?"));
    fireEvent.change(screen.getByRole("searchbox", { name: "Search messages" }), { target: { value: "feed" } });
    await waitFor(() => expect(calls.at(-1)!.path).toBe("/api/support?q=feed"));
  });

  it("says when nothing's waiting, or loading failed", async () => {
    serve(() => ({ requests: [] }));
    render(<SupportInbox />);
    expect(await screen.findByText("Nothing waiting")).toBeTruthy();
    cleanup();
    serve(() => new Response(JSON.stringify({ error: { message: "Your role can't do this." } }), { status: 403 }));
    render(<SupportInbox />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});

describe("a conversation", () => {
  it("shows who and where it came from, and sends a reply that's emailed", async () => {
    const calls = serve((c) =>
      c.path.endsWith("/reply")
        ? {
            request: {
              ...THREAD,
              status: (c.body as { resolve: boolean }).resolve ? "resolved" : "waiting",
              messages: [
                ...THREAD.messages,
                { id: "m2", from: "staff", byName: "Sade", text: "Tap Buy stock.", at: ROW.createdAt },
              ],
            },
          }
        : { request: THREAD },
    );
    render(<SupportThread id="s1" />);
    expect(await screen.findByRole("heading", { name: "Something isn't working" })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Fowlex Farms/ }).getAttribute("href")).toBe("/businesses/b1");
    expect(screen.getByText("/inventory")).toBeTruthy();
    expect(screen.getByText("abc1234")).toBeTruthy();
    expect(screen.getByRole("img", { name: "Screenshot Ada Obi sent" }).getAttribute("src")).toBe(
      "/api/support/s1/screenshot",
    );

    const send = screen.getByRole("button", { name: /Send reply/ }) as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Tap Buy stock." } });
    fireEvent.click(send);
    expect(await screen.findByText("Sent. It's in their email and their messages.")).toBeTruthy();
    expect(calls.at(-1)).toEqual({
      method: "POST",
      path: "/api/support/s1/reply",
      body: { text: "Tap Buy stock.", resolve: false },
    });
    expect(screen.getByText("Tap Buy stock.", { selector: "p" })).toBeTruthy();
    expect(screen.getAllByText("Answered").length).toBeGreaterThan(0);

    fireEvent.change(screen.getByLabelText("Your reply"), { target: { value: "Done?" } });
    fireEvent.click(screen.getByRole("button", { name: "Send and resolve" }));
    expect(await screen.findByText("Sent, and marked resolved.")).toBeTruthy();
  });

  it("takes it, changes its status and keeps notes", async () => {
    const calls = serve((c) => {
      if (c.method === "GET") return { request: THREAD };
      const body = c.body as { assign?: string; note?: string; status?: string };
      return {
        request: {
          ...THREAD,
          assignee: body.assign === "me" ? "Sade" : "",
          status: body.status ?? THREAD.status,
          notes: body.note ? [{ byName: "Sade", text: body.note, at: ROW.createdAt }] : [],
        },
      };
    });
    render(<SupportThread id="s1" />);
    fireEvent.click(await screen.findByRole("button", { name: "Take it" }));
    expect(await screen.findByText("On it: Sade")).toBeTruthy();
    expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { assign: "me" } });
    fireEvent.change(screen.getByLabelText("Add a note"), { target: { value: "Checked farm 2." } });
    fireEvent.click(screen.getByRole("button", { name: "Add note" }));
    expect(await screen.findByText("Checked farm 2.")).toBeTruthy();
    fireEvent.click(screen.getByRole("combobox", { name: "Status" }));
    fireEvent.click(await screen.findByRole("option", { name: "Resolved" }));
    await waitFor(() => expect(calls.at(-1)).toMatchObject({ method: "PATCH", body: { status: "resolved" } }));
  });

  it("says when it isn't there, or a change was refused", async () => {
    serve(() => new Response(JSON.stringify({ error: { message: "That message isn't here." } }), { status: 404 }));
    render(<SupportThread id="zz" />);
    expect(await screen.findByText("That message isn't here.")).toBeTruthy();
    cleanup();
    serve((c) =>
      c.method === "GET"
        ? { request: THREAD }
        : new Response(JSON.stringify({ error: { message: "Write the reply.", field: "text" } }), { status: 400 }),
    );
    render(<SupportThread id="s1" />);
    fireEvent.change(await screen.findByLabelText("Your reply"), { target: { value: " x" } });
    fireEvent.click(screen.getByRole("button", { name: /Send reply/ }));
    expect(await screen.findByText("Write the reply.")).toBeTruthy();
  });
});

describe("support contacts in Settings", () => {
  it("loads, shows field problems, and saves", async () => {
    let saved = { whatsapp: "2348012345678", email: "" };
    const calls = serve((c) => {
      if (c.method === "GET") return { contacts: saved };
      const body = c.body as { whatsapp: string; email: string };
      if (body.email === "bad")
        return new Response(JSON.stringify({ error: { message: "Enter an email address.", field: "email" } }), {
          status: 400,
        });
      saved = { whatsapp: body.whatsapp.replace(/\D/g, ""), email: body.email };
      return { contacts: saved };
    });
    render(<SupportSettings />);
    const number = (await screen.findByLabelText("WhatsApp number")) as HTMLInputElement;
    expect(number.value).toBe("+2348012345678");
    fireEvent.change(screen.getByLabelText("Support email"), { target: { value: "bad" } });
    fireEvent.click(screen.getByRole("button", { name: "Save support contacts" }));
    expect(await screen.findByText("Enter an email address.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Support email"), { target: { value: "support@fowlex.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Save support contacts" }));
    expect(await screen.findByText("Saved.")).toBeTruthy();
    expect(calls.at(-1)).toEqual({
      method: "PATCH",
      path: "/api/settings/support",
      body: { whatsapp: "+2348012345678", email: "support@fowlex.com" },
    });
  });

  it("starts empty when nothing's set, and says when it couldn't load", async () => {
    serve(() => ({ contacts: { whatsapp: "", email: "" } }));
    render(<SupportSettings />);
    expect(((await screen.findByLabelText("WhatsApp number")) as HTMLInputElement).value).toBe("");
    cleanup();
    serve(() => new Response(JSON.stringify({ error: { message: "Your role can't do this." } }), { status: 403 }));
    render(<SupportSettings />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});
