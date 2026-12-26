// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ContactForm } from "./contact-form";
import { forgetSupportContacts, HelpMenu } from "./help-menu";
import { MyMessages, StillStuck } from "./my-messages";
import { SEEN_EVENT } from "./write-back";
import type { MyThread } from "@/lib/help/support";
import { WorkspaceProvider } from "@/lib/workspace";

const push = vi.fn();
const replace = vi.fn();
const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace, refresh }),
  usePathname: () => "/inventory",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/upload-client", () => ({ shrinkImage: async (f: File) => f }));
Element.prototype.scrollIntoView ??= function () {};

beforeEach(forgetSupportContacts);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  push.mockReset();
});

type Call = { method: string; path: string; body: unknown };
function serve(contacts = { whatsapp: "2348012345678", email: "support@fowlex.com" }, answer?: (c: Call) => Response) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const body = init?.body instanceof FormData ? "form" : init?.body ? JSON.parse(String(init.body)) : undefined;
      const call = { method: init?.method ?? "GET", path, body };
      calls.push(call);
      if (path === "/api/help/contact") return new Response(JSON.stringify({ contacts }), { status: 200 });
      const reply = answer?.(call);
      if (reply) return reply;
      if (path === "/api/help/support/screenshot")
        return new Response(
          JSON.stringify({ url: "/api/uploads/0b7c6f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e", name: "shot.png" }),
          {
            status: 201,
          },
        );
      return new Response(JSON.stringify({ thread: { number: "SUP-000007" } }), { status: 201 });
    }),
  );
  return calls;
}

const inBusiness = (ui: React.ReactNode) =>
  render(
    <WorkspaceProvider
      me={{ id: "m1", name: "Ada", email: "ada@farm.ng", role: "owner" }}
      businesses={[{ id: "m1", businessId: "b1", businessName: "Fowlex Farms", role: "owner" }]}
      batches={[]}
    >
      {ui}
    </WorkspaceProvider>,
  );

describe("the Help menu", () => {
  it("offers WhatsApp naming the business, email, a message from this page, and your messages", async () => {
    serve();
    const open = vi.fn();
    vi.stubGlobal("open", open);
    inBusiness(<HelpMenu />);
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Chat on WhatsApp/ }));
    expect(open).toHaveBeenCalledWith(
      expect.stringContaining("https://wa.me/2348012345678?text="),
      "_blank",
      "noopener",
    );
    expect(decodeURIComponent(open.mock.calls[0][0])).toContain("from Fowlex Farms");
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    expect(await screen.findByRole("menuitem", { name: /Email us/ })).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: /Send us a message/ }));
    expect(push).toHaveBeenCalledWith("/help/contact?from=%2Finventory");
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Your messages/ }));
    expect(push).toHaveBeenCalledWith("/help/messages");
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    fireEvent.click(await screen.findByRole("menuitem", { name: /Help centre/ }));
    expect(push).toHaveBeenCalledWith("/help");
  });

  it("shows Fowlex's new replies on the Help button and in the menu, until they're read", async () => {
    serve(undefined, (c) =>
      c.path === "/api/help/support/unread" ? new Response(JSON.stringify({ unread: 2 })) : undefined!,
    );
    inBusiness(<HelpMenu />);
    const button = await screen.findByRole("button", { name: "Help, 2 new replies from Fowlex" });
    expect(button.textContent).toBe("2");
    fireEvent.click(button);
    expect(await screen.findByRole("menuitem", { name: /Your messages \(2 new\)/ })).toBeTruthy();
    fireEvent.keyDown(document.activeElement!, { key: "Escape" });
    window.dispatchEvent(new Event(SEEN_EVENT));
    expect(await screen.findByRole("button", { name: "Help" })).toBeTruthy();
    cleanup();
    serve(undefined, (c) =>
      c.path === "/api/help/support/unread" ? new Response(JSON.stringify({ unread: 1 })) : undefined!,
    );
    inBusiness(<HelpMenu />);
    expect(await screen.findByRole("button", { name: "Help, a new reply from Fowlex" })).toBeTruthy();
  });

  it("hides a way Fowlex hasn't set up", async () => {
    serve({ whatsapp: "", email: "" });
    inBusiness(<HelpMenu />);
    fireEvent.click(screen.getByRole("button", { name: "Help" }));
    await screen.findByRole("menuitem", { name: /Send us a message/ });
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.queryByRole("menuitem", { name: /WhatsApp/ })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: /Email us/ })).toBeNull();
  });
});

describe("sending Fowlex a message", () => {
  it("sends the topic, message, page and screenshot, and says it's sent", async () => {
    const calls = serve();
    inBusiness(<ContactForm from="/inventory" />);
    expect(await screen.findByRole("link", { name: /Chat on WhatsApp/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: /Email us/ }).getAttribute("href")).toContain("mailto:support@fowlex.com");

    // A topic first, a tap that goes on.
    expect(screen.getByText("Step 1 of 2")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Send message/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Something isn't working" }));
    fireEvent.change(screen.getByLabelText("Your message"), { target: { value: "The feed I bought doesn't show." } });
    expect(document.querySelector("[data-confirm]")!.textContent).toBe(
      "Send Fowlex a message about something that isn't working. We answer by email to ada@farm.ng.",
    );
    // Back keeps the message.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    fireEvent.click(screen.getByRole("button", { name: /Something isn't working/ }));
    expect((screen.getByLabelText("Your message") as HTMLTextAreaElement).value).toBe(
      "The feed I bought doesn't show.",
    );
    fireEvent.click(screen.getByRole("button", { name: "Add a screenshot" }));
    const input = document.querySelector<HTMLInputElement>('input[type="file"]')!;
    fireEvent.change(input, {
      target: { files: [new File([new Uint8Array([1])], "shot.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
    expect(await screen.findByRole("heading", { name: "Message sent" })).toBeTruthy();
    expect(screen.getByText("SUP-000007")).toBeTruthy();
    expect(screen.getByText("ada@farm.ng")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Back to where you were" }).getAttribute("href")).toBe("/inventory");
    expect(calls.find((c) => c.path === "/api/help/support")).toMatchObject({
      method: "POST",
      body: {
        topic: "problem",
        message: "The feed I bought doesn't show.",
        page: "/inventory",
        screenshot: { url: "/api/uploads/0b7c6f1e-2d3a-4b5c-8d9e-0f1a2b3c4d5e", name: "shot.png" },
      },
    });
  });

  it("shows the server's word under its field, and a refused screenshot", async () => {
    serve({ whatsapp: "", email: "" }, (c) =>
      c.path === "/api/help/support"
        ? new Response(
            JSON.stringify({
              error: { code: "invalid", message: "Tell us a little more, so we can help.", field: "message" },
            }),
            { status: 400 },
          )
        : undefined!,
    );
    inBusiness(<ContactForm from="" />);
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
    expect(await screen.findByText("Tell us a little more, so we can help.")).toBeTruthy();
    expect(screen.queryByRole("link", { name: /WhatsApp/ })).toBeNull();
    cleanup();

    serve({ whatsapp: "", email: "" }, (c) =>
      c.path === "/api/help/support/screenshot"
        ? new Response(JSON.stringify({ error: { message: "Attach a picture (JPEG, PNG or WebP)." } }), { status: 400 })
        : undefined!,
    );
    inBusiness(<ContactForm from="" />);
    fireEvent.click(screen.getByRole("button", { name: "Something else" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a screenshot" }));
    fireEvent.change(document.querySelector<HTMLInputElement>('input[type="file"]')!, {
      target: { files: [new File([new Uint8Array([1])], "shot.png", { type: "image/png" })] },
    });
    fireEvent.click(screen.getByRole("button", { name: /Send message/ }));
    expect(await screen.findByText("Attach a picture (JPEG, PNG or WebP).")).toBeTruthy();
  });
});

describe("your messages", () => {
  const thread: MyThread = {
    id: "t1",
    number: "SUP-000001",
    topic: "problem",
    topicLabel: "Something isn't working",
    status: "waiting",
    page: "/inventory",
    createdAt: "2026-12-10T10:00:00.000Z",
    messages: [
      { id: "1", from: "person", byName: "Ada", text: "The feed doesn't show.", at: "2026-12-10T10:00:00.000Z" },
      { id: "2", from: "staff", byName: "Sade", text: "Tap Buy stock.", at: "2026-12-10T11:00:00.000Z" },
    ],
    unread: 0,
  };
  const paged = (rows: MyThread[], total = rows.length, unread = rows.reduce((n, t) => n + t.unread, 0)) => ({
    rows,
    total,
    page: 1,
    size: 20,
    unread,
  });

  it("shows each conversation with Fowlex's answers and where it stands", () => {
    render(<MyMessages threads={paged([thread])} />);
    const card = within(screen.getByRole("region", { name: /Something isn't working/ }));
    expect(card.getByText("Answered")).toBeTruthy();
    expect(card.getByText(/^You ·/)).toBeTruthy();
    expect(card.getByText(/^Sade, Fowlex ·/)).toBeTruthy();
    expect(card.getByText("Tap Buy stock.")).toBeTruthy();
  });

  it("pages the conversations, and marks replies read that sit on another page", async () => {
    const calls = serve(undefined, (c) =>
      c.path === "/api/help/support/unread" ? new Response(JSON.stringify({ unread: 0 })) : undefined!,
    );
    render(<MyMessages threads={paged([thread], 45, 1)} />);
    expect(screen.getByText("1–20")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Next/ }));
    expect(replace).toHaveBeenCalledWith("/inventory?page=2", { scroll: false });
    await waitFor(() =>
      expect(calls.find((c) => c.path === "/api/help/support/unread")).toMatchObject({ method: "POST" }),
    );
  });

  it("marks a new reply, marks it read, and writes back in the conversation", async () => {
    const calls = serve(undefined, (c) =>
      c.path === "/api/help/support/t1" && c.body && (c.body as { message: string }).message === "fail"
        ? new Response(JSON.stringify({ error: { code: "invalid", message: "Write at least 10 characters." } }), {
            status: 400,
          })
        : c.path === "/api/help/support/unread"
          ? new Response(JSON.stringify({ unread: 0 }))
          : undefined!,
    );
    const seen = vi.fn();
    window.addEventListener(SEEN_EVENT, seen);
    render(
      <MyMessages
        threads={paged([
          { ...thread, unread: 1 },
          { ...thread, id: "t2", number: "SUP-2", status: "resolved", unread: 2 },
        ])}
      />,
    );
    expect(screen.getByText("New reply")).toBeTruthy();
    expect(screen.getByText("2 new replies")).toBeTruthy();
    await waitFor(() => expect(seen).toHaveBeenCalled());
    expect(calls.find((c) => c.path === "/api/help/support/unread")).toMatchObject({ method: "POST" });
    window.removeEventListener(SEEN_EVENT, seen);

    expect(screen.getByLabelText("Still need help? Write back and we'll open it again")).toBeTruthy();
    const box = screen.getByLabelText("Write back");
    const send = within(box.closest("form")!).getByRole("button", { name: /Send/ });
    expect((send as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(box, { target: { value: "fail" } });
    fireEvent.click(send);
    expect(await screen.findByText("Write at least 10 characters.")).toBeTruthy();
    fireEvent.change(box, { target: { value: "It still doesn't show on farm 1." } });
    fireEvent.click(send);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls.filter((c) => c.path === "/api/help/support/t1").at(-1)!.body).toEqual({
      message: "It still doesn't show on farm 1.",
    });
    expect((box as HTMLTextAreaElement).value).toBe("");
  });

  it("says so when there are none, and offers to ask", () => {
    render(
      <>
        <MyMessages threads={paged([])} />
        <StillStuck from="/help/book-a-batch" />
        <StillStuck />
      </>,
    );
    expect(screen.getByText("No messages yet")).toBeTruthy();
    const contact = screen.getAllByRole("link", { name: /Contact us/ });
    expect(contact.map((l) => l.getAttribute("href"))).toEqual([
      "/help/contact?from=%2Fhelp%2Fbook-a-batch",
      "/help/contact",
    ]);
    expect(screen.getByRole("link", { name: /New message/ }).getAttribute("href")).toBe("/help/contact");
  });
});

it("waits for the contacts before offering them", async () => {
  serve();
  inBusiness(<ContactForm from="" />);
  await waitFor(() => expect(screen.getByRole("link", { name: /Email us/ })).toBeTruthy());
});
