// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Notices } from "./notices";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const NOTICES = [
  {
    id: "n1",
    kind: "news",
    title: "Payroll is here",
    body: "Pay your staff.\n\nOpen People.",
    at: "2026-12-16T09:00:00Z",
  },
  {
    id: "n2",
    kind: "notice",
    title: "Paystack is slow",
    body: "Payments may take an hour.",
    at: "2026-12-15T09:00:00Z",
  },
];

describe("Fowlex's messages in the app (plan step 7.8)", () => {
  it("shows each until it's put away, and says so to Fowlex", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string, init: RequestInit = {}) => {
        calls.push(`${init.method ?? "GET"} ${path}`);
        return new Response(JSON.stringify(path === "/api/announcements" ? { notices: NOTICES } : { dismissed: true }));
      }),
    );
    render(<Notices />);
    const news = await screen.findByRole("article", { name: "Payroll is here" });
    expect(news.textContent).toContain("New in Fowlex");
    expect(screen.getByText("Open People.")).toBeTruthy();
    expect(screen.getByRole("article", { name: "Paystack is slow" }).textContent).toContain("From Fowlex");

    fireEvent.click(screen.getAllByRole("button", { name: "Got it" })[0]);
    expect(screen.queryByRole("article", { name: "Payroll is here" })).toBeNull();
    await waitFor(() => expect(calls).toContain("POST /api/announcements/n1/dismiss"));
    fireEvent.click(screen.getByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("region", { name: "From Fowlex" })).toBeNull();
  });

  it("shows nothing when there's nothing to say, or it can't ask, and hides even if putting away fails", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ notices: [] }))),
    );
    const { container } = render(<Notices />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.innerHTML).toBe("");
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    const second = render(<Notices />);
    await new Promise((r) => setTimeout(r, 20));
    expect(second.container.innerHTML).toBe("");
    cleanup();

    vi.stubGlobal(
      "fetch",
      vi.fn(async (path: string) =>
        path === "/api/announcements"
          ? new Response(JSON.stringify({ notices: [NOTICES[1]] }))
          : new Response(JSON.stringify({ error: { code: "visit_read_only", message: "No" } }), { status: 403 }),
      ),
    );
    render(<Notices />);
    fireEvent.click(await screen.findByRole("button", { name: "Got it" }));
    expect(screen.queryByRole("article")).toBeNull();
  });
});
