// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { HelpBoard } from "./help-board";
import { HelpEditor } from "./help-editor";
import type { ArticleRow } from "@/lib/help/admin";

const replace = vi.fn();
const push = vi.fn();
const nav = vi.hoisted(() => ({ query: "" }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace, push, refresh: vi.fn() }),
  usePathname: () => "/help",
  useSearchParams: () => new URLSearchParams(nav.query),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  replace.mockReset();
  push.mockReset();
  nav.query = "";
});
HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};
Element.prototype.scrollIntoView ??= function () {};

const row = (fields: Partial<ArticleRow>): ArticleRow => ({
  id: "a1",
  slug: "feed-and-stock",
  title: "Feed and stock",
  summary: "Keep the store right.",
  category: "stock",
  body: "1. Open **Inventory**.",
  keywords: ["bags"],
  pages: ["/inventory"],
  roles: [],
  order: 1,
  popular: false,
  status: "published",
  helpful: { yes: 4, no: 1 },
  updatedAt: "2026-12-10T10:00:00.000Z",
  updatedByName: "Sade",
  publishedAt: "2026-12-10T10:00:00.000Z",
  ...fields,
});

type Call = { method: string; path: string; body: unknown };
function serve(routes: (call: Call) => unknown) {
  const calls: Call[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (path: string, init?: RequestInit) => {
      const body = init?.body instanceof FormData ? "form" : init?.body ? JSON.parse(String(init.body)) : undefined;
      const call = { method: init?.method ?? "GET", path, body };
      calls.push(call);
      const reply = routes(call);
      return reply instanceof Response ? reply : new Response(JSON.stringify(reply ?? {}), { status: 200 });
    }),
  );
  return calls;
}

const ARTICLES = [
  row({}),
  row({ id: "a2", slug: "count-the-store", title: "Count the store", order: 2, status: "draft", pages: [] }),
  row({ id: "a3", slug: "book-a-batch", title: "Book a batch", category: "getting-started", popular: true }),
];

const listed = (rows: ArticleRow[], over: Record<string, unknown> = {}) => ({
  rows: rows.map((r, i) => ({
    ...r,
    first: i === 0 || rows[i - 1].category !== r.category,
    last: i === rows.length - 1 || rows[i + 1].category !== r.category,
  })),
  total: rows.length,
  page: 1,
  size: 50,
  counts: { all: 3, published: 2, draft: 1 },
  ...over,
});
const BOARD = [ARTICLES[2], ARTICLES[0], ARTICLES[1]];

describe("the console's help list", () => {
  it("lists guides by topic with their status and votes, and keeps filters and search in the address", async () => {
    const calls = serve(() => listed(BOARD));
    render(<HelpBoard />);
    const stock = await screen.findByRole("region", { name: "Feed and stock" });
    expect(
      within(stock)
        .getAllByRole("link")
        .map((l) => l.textContent),
    ).toEqual(["Feed and stock", "Count the store"]);
    expect(within(stock).getByText("Draft")).toBeTruthy();
    expect(within(stock).getByText("On no screen")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Book a batch" }).getAttribute("href")).toBe("/help/a3");
    expect(screen.getByRole("link", { name: /New guide/ }).getAttribute("href")).toBe("/help/new");
    expect(calls[0].path).toBe("/api/help?page=1&size=50");
    // The counts by status are on the filter.
    expect(screen.getByRole("radio", { name: "Drafts 1" })).toBeTruthy();

    fireEvent.click(screen.getByRole("radio", { name: "Drafts 1" }));
    expect(replace).toHaveBeenLastCalledWith("/help?status=draft", { scroll: false });
    fireEvent.click(screen.getByRole("combobox", { name: "Topic" }));
    fireEvent.click(await screen.findByRole("option", { name: "Feed and stock" }));
    expect(replace).toHaveBeenLastCalledWith("/help?category=stock", { scroll: false });
    fireEvent.change(screen.getByRole("searchbox", { name: "Search guides" }), { target: { value: "bags" } });
    await waitFor(() => expect(replace).toHaveBeenLastCalledWith("/help?q=bags", { scroll: false }));
  });

  it("asks the server for the address's page and filters, and pages", async () => {
    nav.query = "q=feed&category=stock&status=draft&page=2";
    const calls = serve(() => listed([ARTICLES[1]], { total: 80, page: 2 }));
    render(<HelpBoard />);
    await screen.findByRole("region", { name: "Feed and stock" });
    expect(calls[0].path).toBe("/api/help?page=2&size=50&q=feed&category=stock&status=draft");
    // A search shows no arrows: the order is the topic's, not the search's.
    expect(screen.queryByRole("button", { name: /Move/ })).toBeNull();
    expect(screen.getByText("51–80")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Previous/ }));
    expect(replace).toHaveBeenLastCalledWith("/help?q=feed&category=stock&status=draft", { scroll: false });
  });

  it("says when nothing matches, and when there are no guides yet", async () => {
    nav.query = "q=zzzz";
    serve(() => listed([], { counts: { all: 0, published: 0, draft: 0 } }));
    render(<HelpBoard />);
    expect(await screen.findByText("No guide matches")).toBeTruthy();
    cleanup();
    nav.query = "";
    serve(() => listed([], { counts: { all: 0, published: 0, draft: 0 } }));
    render(<HelpBoard />);
    expect(await screen.findByText("No guides yet")).toBeTruthy();
  });

  it("moves a guide within its topic, and reads the list again", async () => {
    let moved = false;
    const calls = serve((c) => {
      if (c.path === "/api/help/order") {
        moved = true;
        return new Response(null, { status: 204 });
      }
      return listed(moved ? [ARTICLES[2], ARTICLES[1], ARTICLES[0]] : BOARD);
    });
    render(<HelpBoard />);
    const up = await screen.findByRole("button", { name: "Move Count the store up" });
    expect((screen.getByRole("button", { name: "Move Feed and stock up" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(up);
    await waitFor(() =>
      expect(calls.find((c) => c.method === "POST")).toEqual({
        method: "POST",
        path: "/api/help/order",
        body: { id: "a2", by: -1 },
      }),
    );
    await waitFor(() =>
      expect((screen.getByRole("button", { name: "Move Feed and stock up" }) as HTMLButtonElement).disabled).toBe(
        false,
      ),
    );
  });

  it("says when a guide couldn't move", async () => {
    serve((c) =>
      c.path === "/api/help/order"
        ? new Response(JSON.stringify({ error: { code: "not_found", message: "That guide isn't here." } }), {
            status: 404,
          })
        : listed(BOARD),
    );
    render(<HelpBoard />);
    fireEvent.click(await screen.findByRole("button", { name: "Move Feed and stock down" }));
    expect(await screen.findByText("That guide isn't here.")).toBeTruthy();
  });

  it("says when the guides couldn't load", async () => {
    serve(
      () =>
        new Response(JSON.stringify({ error: { code: "forbidden", message: "Your role can't do this." } }), {
          status: 403,
        }),
    );
    render(<HelpBoard />);
    expect(await screen.findByText("Your role can't do this.")).toBeTruthy();
  });
});

describe("the console's guide editor", () => {
  it("writes a new guide with a live preview, and saves it as a draft", async () => {
    const calls = serve((c) =>
      c.method === "POST" ? { article: row({ id: "n1", status: "draft", title: "Sell now" }) } : {},
    );
    render(<HelpEditor id="new" />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Sell now" } });
    fireEvent.change(screen.getByLabelText("One line"), { target: { value: "Sell birds at the gate." } });
    fireEvent.change(screen.getByLabelText("Markdown"), { target: { value: "1. Tap **Sell now**." } });
    fireEvent.change(screen.getByLabelText("Words, with commas between"), { target: { value: "sell, gate , " } });
    fireEvent.click(screen.getByLabelText("Sales"));
    fireEvent.click(screen.getByLabelText("Sell now (sheet)"));
    // The preview shows what the app will.
    const preview = within(screen.getByRole("region", { name: "Preview" }));
    expect(preview.getByRole("heading", { name: "Sell now" })).toBeTruthy();
    expect(preview.getByText("Sell now", { selector: "strong" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/help/n1"));
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/api/help",
      body: {
        title: "Sell now",
        summary: "Sell birds at the gate.",
        keywords: ["sell", "gate"],
        roles: ["sales"],
        pages: ["sheet:sell-now"],
        category: "getting-started",
      },
    });
    expect(screen.getByText("Saved as a draft.")).toBeTruthy();
  });

  it("edits a published guide, shows the change is live, and can make it a draft", async () => {
    const calls = serve((c) => {
      if (c.method === "GET") return { article: row({}) };
      if (c.method === "PATCH") return { article: row({ body: "1. Changed." }) };
      return { article: row({ status: (c.body as { status: "draft" }).status, body: "1. Changed." }) };
    });
    render(<HelpEditor id="a1" />);
    const body = await screen.findByLabelText("Markdown");
    expect(screen.getByText("Published")).toBeTruthy();
    expect((screen.getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(body, { target: { value: "1. Changed." } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Saved. It shows in the app now.")).toBeTruthy();
    expect(calls[1]).toMatchObject({ method: "PATCH", path: "/api/help/a1" });

    fireEvent.click(screen.getByRole("button", { name: "Make draft" }));
    expect(await screen.findByText("Made a draft. It's gone from the app.")).toBeTruthy();
    expect(calls[2]).toEqual({ method: "POST", path: "/api/help/a1/status", body: { status: "draft" } });
    expect(screen.getByRole("button", { name: "Publish" })).toBeTruthy();
  });

  it("saves unsaved changes before publishing, shows refusals by their field, and deletes a draft", async () => {
    const calls = serve((c) => {
      if (c.method === "GET") return { article: row({ status: "draft" }) };
      if (c.method === "PATCH") return { article: row({ status: "draft", title: "New title" }) };
      if (c.method === "DELETE") return { ok: true };
      return new Response(
        JSON.stringify({ error: { code: "invalid", message: "Write the guide before publishing it.", field: "body" } }),
        { status: 400 },
      );
    });
    render(<HelpEditor id="a1" />);
    fireEvent.change(await screen.findByLabelText("Title"), { target: { value: "New title" } });
    fireEvent.click(screen.getByRole("button", { name: "Publish" }));
    expect(await screen.findByText("Write the guide before publishing it.")).toBeTruthy();
    expect(calls.map((c) => c.method)).toEqual(["GET", "PATCH", "POST"]);

    fireEvent.click(screen.getByRole("button", { name: "Delete" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete draft" }));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/help"));
    expect(calls.at(-1)).toMatchObject({ method: "DELETE", path: "/api/help/a1" });
  });

  it("uploads a picture into the steps and asks for its words", async () => {
    serve((c) =>
      c.path === "/api/help/images" ? { url: "/api/help/images/abc" } : { article: row({ body: "Intro" }) },
    );
    render(<HelpEditor id="a1" />);
    await screen.findByLabelText("Markdown");
    fireEvent.change(screen.getByLabelText("Picture to add"), {
      target: { files: [new File([new Uint8Array([1])], "a.png", { type: "image/png" })] },
    });
    await waitFor(() =>
      expect((screen.getByLabelText("Markdown") as HTMLTextAreaElement).value).toContain(
        "![Describe what the picture shows](/api/help/images/abc)",
      ),
    );
    expect(screen.getByText(/A picture needs words/)).toBeTruthy();
  });

  it("says when a guide couldn't be found", async () => {
    serve(
      () =>
        new Response(JSON.stringify({ error: { code: "not_found", message: "That guide isn't here." } }), {
          status: 404,
        }),
    );
    render(<HelpEditor id="zz" />);
    expect(await screen.findByText("That guide isn't here.")).toBeTruthy();
  });
});
