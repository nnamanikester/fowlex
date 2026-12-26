// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { fromLagosInput, lagosInput, MessageEditor } from "./message-editor";
import { MessagesDesk } from "./messages-desk";
import type { MessageDetail, MessageRow } from "@/lib/messages/service";

const nav = vi.hoisted(() => ({ query: "", replace: vi.fn(), push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: nav.push, replace: nav.replace }),
  usePathname: () => "/messages",
  useSearchParams: () => new URLSearchParams(nav.query),
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
vi.mock("@/lib/upload-client", () => ({ shrinkImage: async (f: File) => f }));
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};
beforeEach(() => window.localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  nav.query = "";
  nav.replace.mockReset();
  nav.push.mockReset();
  toast.success.mockReset();
});

const PIC = "/api/public/messages/images/00000001-0000-0000-0000-000000000000";
const row = (f: Partial<MessageRow> & { id: string; title: string }): MessageRow => ({
  kind: "news",
  state: "live",
  audience: "Every business, everyone on the team",
  startsAt: "2026-12-16T09:00:00.000Z",
  endsAt: null,
  email: true,
  stats: { seen: 120, dismissed: 80, clicked: 12, emailedTo: 200, emailsOpened: 90 },
  byName: "Sade",
  updatedAt: "2026-12-16T09:00:00.000Z",
  ...f,
});
const DESK = {
  rows: [
    row({ id: "m1", title: "December's new things" }),
    row({ id: "m2", title: "Paystack is slow", kind: "notice", state: "draft", email: false, endsAt: null }),
    row({
      id: "m3",
      title: "Ended one",
      state: "ended",
      endsAt: "2026-12-18T09:00:00.000Z",
      stats: { seen: 0, dismissed: 0, clicked: 0, emailedTo: 0, emailsOpened: 0 },
    }),
  ],
  page: 1,
  size: 25,
  total: 3,
  counts: { all: 3, draft: 1, scheduled: 0, live: 1, ended: 1 },
  choices: {
    plans: [
      { key: "growth", name: "Growth" },
      { key: "pro", name: "Pro" },
    ],
    states: ["Lagos", "Oyo"],
  },
};
const detail = (f: Partial<MessageDetail> = {}): MessageDetail => ({
  id: "m1",
  kind: "news",
  title: "December's new things",
  body: "",
  slides: [
    { image: { url: PIC, alt: "Reports" }, title: "Reports by house", body: "Each house's numbers." },
    { image: null, title: "Faster daily log", body: "" },
  ],
  image: null,
  link: null,
  state: "live",
  audience: {
    kind: "everyone",
    planKeys: [],
    states: [],
    businesses: [],
    people: "everyone",
    words: "Every business, everyone on the team",
  },
  startsAt: "2026-12-16T09:00:00.000Z",
  endsAt: null,
  endedAt: null,
  publishedAt: "2026-12-16T09:00:00.000Z",
  email: true,
  emailedAt: "2026-12-16T09:00:00.000Z",
  reach: { businesses: 12, people: 40 },
  stats: { seen: 30, dismissed: 20, clicked: 4, emailedTo: 12, emailsOpened: 7 },
  byName: "Sade",
  ...f,
});

type Call = { path: string; method: string; body?: unknown };
function api(handle: (c: Call) => unknown = () => undefined) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init: RequestInit = {}) => {
      const body = init.body instanceof FormData ? "form" : init.body ? JSON.parse(String(init.body)) : undefined;
      const c = { path, method: init.method ?? "GET", body };
      calls.push(c);
      const own = handle(c);
      if (own instanceof Response) return own;
      const out =
        own ??
        (path === "/api/announcements/images"
          ? { url: PIC }
          : path === "/api/announcements/audience"
            ? { businesses: 3, people: 7 }
            : path.startsWith("/api/announcements?")
              ? DESK
              : path.endsWith("/duplicate")
                ? { message: detail({ id: "m9", state: "draft" }) }
                : c.method === "DELETE"
                  ? null
                  : path.startsWith("/api/businesses?q=")
                    ? { businesses: [{ id: "b1", name: "Harbour Birds" }] }
                    : {
                        message: detail(
                          c.method === "POST" && path === "/api/announcements"
                            ? { id: "new1", state: (body as { publish?: boolean })?.publish ? "live" : "draft" }
                            : {},
                        ),
                      });
      return out === null ? new Response(null, { status: 204 }) : new Response(JSON.stringify(out));
    }),
  );
  return calls;
}

describe("the Messages desk (the messages redo)", () => {
  it("lists messages in views with counts, what people did, and opens one", async () => {
    const calls = api();
    render(<MessagesDesk />);
    const table = within(await screen.findByRole("table", { name: "Messages" }));
    expect(calls[0].path).toBe("/api/announcements?view=all&page=1&size=25");
    expect(table.getByText("of 200 · 45%")).toBeTruthy();
    expect(table.getAllByText("Not emailed").length).toBe(1);
    expect(table.getByText(/^Edited/)).toBeTruthy();
    expect(table.getByText(/– 18 Dec/)).toBeTruthy();
    expect(within(screen.getByRole("button", { name: /^Drafts/ })).getByText("1")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Live/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/messages?view=live", { scroll: false });
    fireEvent.click(table.getByLabelText("Open Paystack is slow"));
    expect(nav.push).toHaveBeenCalledWith("/messages/m2");
    fireEvent.change(screen.getByLabelText("Search messages"), { target: { value: "dec" } });
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/messages?q=dec", { scroll: false }));
    expect(screen.getByRole("link", { name: /New message/ }).getAttribute("href")).toBe("/messages/new");
  });

  it("sorts by each column and exports what's shown", async () => {
    const files: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      files.push(this.download);
    });
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    api();
    render(<MessagesDesk />);
    const table = within(await screen.findByRole("table", { name: "Messages" }));
    for (const name of ["Message", "State", "When", "Seen", "Clicked", "Emails opened"])
      fireEvent.click(table.getByRole("button", { name: new RegExp(`^${name}`) }));
    fireEvent.click(screen.getByRole("button", { name: "More for messages" }));
    fireEvent.click(screen.getByRole("menuitem", { name: "Export CSV" }));
    expect(files).toEqual(["fowlex-messages.csv"]);
  });

  it("is calm when empty, pages, and says when it can't load", async () => {
    api((c) => (c.path.startsWith("/api/announcements?") ? { ...DESK, rows: [], total: 60 } : undefined));
    render(<MessagesDesk />);
    expect(await screen.findByText("No messages here")).toBeTruthy();
    fireEvent.click(within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Next/ }));
    expect(nav.replace).toHaveBeenLastCalledWith("/messages?page=2", { scroll: false });
    cleanup();

    // From the address: a view, a page and a search, kept as the rest changes.
    nav.query = "view=live&page=3&q=paystack";
    const calls = api((c) => (c.path.startsWith("/api/announcements?") ? { ...DESK, page: 3, total: 80 } : undefined));
    render(<MessagesDesk />);
    expect(((await screen.findByRole("searchbox", { name: "Search messages" })) as HTMLInputElement).value).toBe(
      "paystack",
    );
    expect(calls[0].path).toBe("/api/announcements?view=live&page=3&size=25&q=paystack");
    fireEvent.click(
      within(screen.getByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Previous/ }),
    );
    expect(nav.replace).toHaveBeenLastCalledWith("/messages?view=live&page=2&q=paystack", { scroll: false });
    nav.replace.mockReset();
    fireEvent.change(screen.getByRole("searchbox", { name: "Search messages" }), { target: { value: "  " } });
    await waitFor(() => expect(nav.replace).toHaveBeenLastCalledWith("/messages?view=live", { scroll: false }));
    cleanup();
    nav.query = "page=2";
    api((c) => (c.path.startsWith("/api/announcements?") ? { ...DESK, page: 2, total: 40 } : undefined));
    render(<MessagesDesk />);
    fireEvent.click(
      within(await screen.findByRole("navigation", { name: "Pages" })).getByRole("button", { name: /Previous/ }),
    );
    expect(nav.replace).toHaveBeenLastCalledWith("/messages", { scroll: false });
    cleanup();
    api(() => new Response(JSON.stringify({ error: { code: "forbidden", message: "Not for you." } }), { status: 403 }));
    render(<MessagesDesk />);
    expect(await screen.findByText("Not for you.")).toBeTruthy();
  });
});

describe("the message editor (7.11)", () => {
  it("fits a phone: its columns shrink to the screen, so the 390px preview never widens the page", () => {
    api();
    render(<MessageEditor id={null} />);
    // The form and the preview share one grid: a single shrinkable column below xl, never a
    // column as wide as its widest child.
    const layout = screen.getByLabelText("Title").closest("fieldset")!.parentElement!;
    expect(layout.className).toMatch(/(^| )grid-cols-1( |$)/);
    const preview = screen.getByRole("region", { name: "Preview" }).parentElement!;
    expect(preview.parentElement).toBe(layout);
    expect(preview.className).toMatch(/(^| )min-w-0( |$)/);
    // Who it's for: four choices stay inside their card.
    expect(screen.getByRole("radiogroup", { name: "Businesses" }).className).toContain("max-w-full");
  });
  it("writes a What's new: uploads pictures, adds, moves and removes slides, aims it, counts it, previews it, and saves a draft", async () => {
    const calls = api();
    render(<MessageEditor id={null} />);
    expect(screen.getByRole("heading", { name: "New What's new" })).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "December's new things" } });
    const slides = within(screen.getByRole("list", { name: "Slides" }));
    fireEvent.change(slides.getByLabelText("Slide title"), { target: { value: "Reports by house" } });
    fireEvent.change(slides.getByLabelText("A line or two"), { target: { value: "Each house's numbers." } });
    // Upload a picture, say what it shows.
    fireEvent.change(slides.getByLabelText("Picture"), {
      target: { files: [new File([new Uint8Array([1])], "r.png", { type: "image/png" })] },
    });
    fireEvent.change(await slides.findByLabelText("What the picture shows"), { target: { value: "The report" } });
    // Two more slides; move the last up; remove the middle one.
    fireEvent.click(screen.getByRole("button", { name: /Add a slide/ }));
    fireEvent.click(screen.getByRole("button", { name: /Add a slide/ }));
    const titles = () => slides.getAllByLabelText("Slide title") as HTMLInputElement[];
    fireEvent.change(titles()[1], { target: { value: "Second" } });
    fireEvent.change(titles()[2], { target: { value: "Third" } });
    fireEvent.click(slides.getByRole("button", { name: "Move slide 3 up" }));
    expect(titles().map((t) => t.value)).toEqual(["Reports by house", "Third", "Second"]);
    fireEvent.click(slides.getByRole("button", { name: "Move slide 2 down" }));
    fireEvent.click(slides.getByRole("button", { name: "Remove slide 3" }));
    expect(titles().map((t) => t.value)).toEqual(["Reports by house", "Second"]);
    expect(slides.getByRole("button", { name: "Move slide 1 up" }).hasAttribute("disabled")).toBe(true);

    // The phone preview is the app's own card, as typed; the email preview renders the real email.
    const preview = within(screen.getByRole("region", { name: "Preview" }));
    expect(preview.getByRole("region", { name: "What's new: December's new things" })).toBeTruthy();
    expect(preview.getAllByRole("tab", { name: /^Slide/ })).toHaveLength(2);
    fireEvent.click(preview.getByRole("tab", { name: /Computer/ }));
    expect(preview.getByText("Reports by house")).toBeTruthy();
    fireEvent.click(preview.getByRole("tab", { name: /Email/ }));
    expect(preview.getByText(/Not emailed: turn on Email/)).toBeTruthy();
    expect(preview.getByTitle("The email").getAttribute("srcdoc")).toContain("Reports by house");

    // Aim at plans: the count updates.
    fireEvent.click(screen.getByRole("radio", { name: "Plans" }));
    fireEvent.click(screen.getByRole("button", { name: "Growth" }));
    fireEvent.click(screen.getByRole("radio", { name: "Owners only" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toBe("Reaches 7 people in 3 businesses now."));
    expect(calls.filter((c) => c.path === "/api/announcements/audience").at(-1)!.body).toEqual({
      kind: "plans",
      planKeys: ["growth"],
      states: [],
      businessIds: [],
      people: "owners",
    });

    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Draft saved", expect.anything()));
    expect(calls.find((c) => c.path === "/api/announcements" && c.method === "POST")!.body).toEqual({
      kind: "news",
      title: "December's new things",
      slides: [
        { image: { url: PIC, alt: "The report" }, title: "Reports by house", body: "Each house's numbers." },
        { image: null, title: "Second", body: "" },
      ],
      audience: { kind: "plans", planKeys: ["growth"], states: [], businessIds: [], people: "owners" },
      startsAt: null,
      endsAt: null,
      email: false,
      publish: false,
    });
    expect(nav.replace).toHaveBeenCalledWith("/messages/new1");
  });

  it("writes a notice with a picture and a link, aims at states and named businesses, schedules it with an email", async () => {
    const calls = api();
    render(<MessageEditor id={null} />);
    fireEvent.click(screen.getByRole("radio", { name: "Notice" }));
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Paystack is slow" } });
    fireEvent.change(screen.getByLabelText("The notice"), { target: { value: "Transfers may take an hour." } });
    fireEvent.change(screen.getByLabelText("Picture"), {
      target: { files: [new File([new Uint8Array([1])], "n.png", { type: "image/png" })] },
    });
    await screen.findByLabelText("What the picture shows");
    fireEvent.click(screen.getByRole("button", { name: /Remove picture/ }));
    fireEvent.change(screen.getByLabelText("Picture"), {
      target: { files: [new File([new Uint8Array([1])], "n.png", { type: "image/png" })] },
    });
    await screen.findByRole("button", { name: "Replace" });
    fireEvent.click(screen.getByRole("radio", { name: "A screen in the app" }));
    fireEvent.change(screen.getByLabelText("Screen"), { target: { value: "/wallet" } });
    fireEvent.change(screen.getByLabelText("Link words"), { target: { value: "See your wallet" } });
    const preview = within(screen.getByRole("region", { name: "Preview" }));
    expect(preview.getByRole("link", { name: /See your wallet/ }).getAttribute("href")).toBe("/wallet");
    fireEvent.click(screen.getByRole("radio", { name: "No link" }));
    expect(screen.queryByLabelText("Link words")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "A web address" }));
    fireEvent.change(screen.getByLabelText("Link words"), { target: { value: "See your wallet" } });
    fireEvent.change(screen.getByLabelText("Web address"), { target: { value: "https://fowlex.com/status" } });

    fireEvent.click(screen.getByRole("radio", { name: "States" }));
    fireEvent.click(screen.getByRole("button", { name: "Lagos" }));
    fireEvent.click(screen.getByRole("button", { name: "Oyo" }));
    fireEvent.click(screen.getByRole("button", { name: "Oyo" }));
    fireEvent.click(screen.getByRole("radio", { name: "Businesses" }));
    fireEvent.change(screen.getByLabelText("Add a business"), { target: { value: "harb" } });
    fireEvent.click(await screen.findByRole("button", { name: "Harbour Birds" }, { timeout: 2000 }));
    expect(within(screen.getByRole("list", { name: "Chosen businesses" })).getByText("Harbour Birds")).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "At a time" }));
    fireEvent.change(screen.getByLabelText("Starts (Lagos time)"), { target: { value: "2027-01-05T09:00" } });
    fireEvent.change(screen.getByLabelText("Ends (Lagos time)"), { target: { value: "2027-01-06T18:00" } });
    fireEvent.click(screen.getByRole("switch", { name: "Also email them when it starts" }));
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalled());
    expect(calls.find((c) => c.path === "/api/announcements" && c.method === "POST")!.body).toMatchObject({
      kind: "notice",
      body: "Transfers may take an hour.",
      image: { url: PIC, alt: "" },
      link: { label: "See your wallet", href: "https://fowlex.com/status" },
      audience: { kind: "businesses", businessIds: ["b1"], states: ["Lagos"] },
      startsAt: "2027-01-05T08:00:00.000Z",
      endsAt: "2027-01-06T17:00:00.000Z",
      email: true,
      publish: true,
    });
  });

  it("opens a live message: what people did, save changes, take it down with a reason, duplicate", async () => {
    const calls = api();
    render(<MessageEditor id="m1" />);
    const did = within(await screen.findByRole("region", { name: "What people did" }));
    expect(did.getByText("Reaches").parentElement!.textContent).toContain("40");
    expect(did.getByText("Emails opened").parentElement!.textContent).toContain("7");
    expect(screen.getByText("Emailed to 12 people.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Publish/ })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Changes saved", expect.anything()));
    expect(calls.find((c) => c.method === "PATCH")!.path).toBe("/api/announcements/m1");

    fireEvent.click(screen.getByRole("button", { name: "Take it down" }));
    const sheet = within(screen.getByRole("dialog", { name: /Take down/ }));
    expect(sheet.getByText(/30 seen, 4 clicked/)).toBeTruthy();
    fireEvent.change(sheet.getByLabelText("Why"), { target: { value: "A slide had a mistake" } });
    fireEvent.click(sheet.getByRole("button", { name: "Take it down" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Taken down", expect.anything()));
    expect(calls.find((c) => c.path === "/api/announcements/m1/end")!.body).toEqual({
      reason: "A slide had a mistake",
    });

    fireEvent.click(screen.getByRole("button", { name: /Duplicate/ }));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/messages/m9"));
  });

  it("deletes a draft, shows an ended one read-only, refusals beside their field, and loading errors", async () => {
    api((c) =>
      c.path === "/api/announcements/m2" && c.method === "GET"
        ? {
            message: detail({
              id: "m2",
              state: "draft",
              publishedAt: null,
              email: false,
              emailedAt: null,
              startsAt: "2030-01-01T09:00:00.000Z",
            }),
          }
        : c.path === "/api/announcements/m2" && c.method === "PATCH"
          ? new Response(
              JSON.stringify({
                error: { code: "invalid", message: "Give each slide a short title.", field: "slides.1.title" },
              }),
              { status: 400 },
            )
          : undefined,
    );
    const { unmount } = render(<MessageEditor id="m2" />);
    expect(await screen.findByLabelText("Starts (Lagos time)")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    expect(await screen.findByText("Give each slide a short title.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Delete draft/ }));
    fireEvent.click(
      within(screen.getByRole("dialog", { name: "Delete this draft" })).getByRole("button", { name: "Delete it" }),
    );
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/messages"));
    unmount();

    api((c) =>
      c.path === "/api/announcements/m3"
        ? { message: detail({ id: "m3", state: "ended", endedAt: "2026-12-18T09:00:00.000Z" }) }
        : undefined,
    );
    const ended = render(<MessageEditor id="m3" />);
    expect(await screen.findByText(/It has ended, so it can't change/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save changes" })).toBeNull();
    ended.unmount();

    api(
      () =>
        new Response(JSON.stringify({ error: { code: "not_found", message: "That message isn't here." } }), {
          status: 404,
        }),
    );
    render(<MessageEditor id="gone" />);
    expect(await screen.findByText("That message isn't here.")).toBeTruthy();
  });

  it("schedules a draft for plans with none to choose yet, counts one person, and shows refusals where they belong", async () => {
    let refusal: { message: string; field?: string } | null = null;
    api((c) =>
      c.path === "/api/announcements?size=5"
        ? { ...DESK, choices: { plans: [], states: [] } }
        : c.path === "/api/announcements/audience"
          ? { businesses: 1, people: 1 }
          : c.path === "/api/announcements/m4" && c.method === "GET"
            ? {
                message: detail({
                  id: "m4",
                  state: "draft",
                  publishedAt: null,
                  email: false,
                  emailedAt: null,
                  slides: [],
                  startsAt: "2030-01-01T09:00:00.000Z",
                  audience: {
                    ...detail().audience,
                    kind: "plans",
                    planKeys: ["growth"],
                    words: "Businesses on Growth",
                  },
                }),
              }
            : c.path === "/api/announcements/m4" && c.method === "PATCH"
              ? refusal
                ? new Response(JSON.stringify({ error: { code: "invalid", ...refusal } }), { status: 400 })
                : { message: detail({ id: "m4", state: "scheduled" }) }
              : undefined,
    );
    render(<MessageEditor id="m4" />);
    expect(await screen.findByText("None to choose from yet.")).toBeTruthy();
    expect(await screen.findByText("Reaches 1 person in 1 business now.")).toBeTruthy();
    // A message with no slides yet starts with one to fill in.
    expect(screen.getAllByLabelText(/Slide 1/).length).toBeGreaterThan(0);
    for (const [r, shown] of [
      [{ message: "Something went wrong." }, "Something went wrong."],
      [{ message: "Give it 1 to 5 slides.", field: "slides" }, "Give it 1 to 5 slides."],
      [{ message: "Choose at least one plan.", field: "planKeys" }, "Choose at least one plan."],
    ] as const) {
      refusal = r;
      fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
      expect(await screen.findByText(shown)).toBeTruthy();
    }
    refusal = null;
    fireEvent.click(screen.getByRole("button", { name: "Schedule" }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Scheduled", expect.anything()));
    cleanup();

    // Live, not emailed: the stats say so.
    api((c) => (c.path === "/api/announcements/m5" ? { message: detail({ id: "m5", email: false }) } : undefined));
    render(<MessageEditor id="m5" />);
    expect(await screen.findByText("Not emailed")).toBeTruthy();
  });

  it("says when a picture won't upload, and reads Lagos time both ways", async () => {
    api((c) =>
      c.path === "/api/announcements/images"
        ? new Response(JSON.stringify({ error: { message: "Attach a picture (JPEG, PNG or WebP)." } }), { status: 400 })
        : c.path === "/api/announcements/audience"
          ? new Response("{}", { status: 500 })
          : undefined,
    );
    render(<MessageEditor id={null} />);
    fireEvent.change(screen.getByLabelText("Picture"), {
      target: { files: [new File([new Uint8Array([1])], "x.gif", { type: "image/gif" })] },
    });
    expect(await screen.findByText("Attach a picture (JPEG, PNG or WebP).")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toBe("Choose who it's for to see how many it reaches.");
    expect(lagosInput("2027-01-05T08:00:00.000Z")).toBe("2027-01-05T09:00");
    expect(lagosInput(null)).toBe("");
    expect(fromLagosInput("2027-01-05T09:00")).toBe("2027-01-05T08:00:00.000Z");
    expect(fromLagosInput("")).toBeNull();
  });
});
