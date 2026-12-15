// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Checklist } from "./checklist";
import type { Checklist as ChecklistData } from "@/lib/onboarding/checklist";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn() }) }));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
});

const DATA: ChecklistData = {
  done: 1,
  total: 4,
  items: [
    {
      key: "email",
      title: "Confirm your email",
      detail: "Then you can invite your team.",
      href: "#confirm-email",
      done: false,
    },
    {
      key: "batch",
      title: "Book your first batch",
      detail: "The chicks you're placing.",
      href: "/batches?new=1",
      done: true,
    },
    { key: "log", title: "Log a day", detail: "A minute a day.", href: "/log", done: false },
    { key: "team", title: "Invite someone", detail: "A farm hand.", href: "/settings/users", done: false },
  ],
};

function serve(reply: (url: string) => { status?: number; body?: unknown } = () => ({})) {
  const calls: { url: string; method: string; body: unknown }[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      calls.push({ url, method: init?.method ?? "GET", body: init?.body ? JSON.parse(String(init.body)) : undefined });
      const r = reply(url);
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
    }),
  );
  return calls;
}

describe("the getting-started card", () => {
  it("shows how far along they are, each item opening its screen, done ones ticked", () => {
    render(<Checklist data={DATA} />);
    expect(screen.getByText("1 of 4 done. Next: confirm your email.")).toBeTruthy();
    expect(screen.getByRole("progressbar").getAttribute("aria-valuenow")).toBe("1");
    expect(screen.getByRole("link", { name: /Log a day/ }).getAttribute("href")).toBe("/log");
    expect(screen.getByRole("link", { name: /Invite someone/ }).getAttribute("href")).toBe("/settings/users");
    // Done: no link, ticked, said so.
    expect(screen.queryByRole("link", { name: /Book your first batch/ })).toBeNull();
    expect(screen.getByText("Done")).toBeTruthy();
  });

  it("confirms the email right there with the code", async () => {
    const calls = serve();
    render(<Checklist data={DATA} />);
    fireEvent.click(screen.getByRole("button", { name: /Confirm your email/ }));
    await waitFor(() => expect(calls.map((c) => c.url)).toEqual(["/api/auth/signup/code"]));
    fireEvent.change(screen.getByLabelText("The 6-digit code"), { target: { value: "123456" } });
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls.at(-1)).toEqual({ url: "/api/auth/signup/confirm", method: "POST", body: { code: "123456" } });
  });

  it("says when the code is wrong", async () => {
    serve((url) =>
      url.endsWith("/confirm")
        ? { status: 400, body: { error: { code: "wrong_code", message: "That code isn't right." } } }
        : {},
    );
    render(<Checklist data={DATA} />);
    fireEvent.click(screen.getByRole("button", { name: /Confirm your email/ }));
    fireEvent.change(await screen.findByLabelText("The 6-digit code"), { target: { value: "000000" } });
    expect(await screen.findByText("That code isn't right.")).toBeTruthy();
  });

  it("can be closed", async () => {
    const calls = serve();
    render(<Checklist data={{ ...DATA, items: DATA.items.slice(1), total: 3 }} />);
    // The next thing, as a button within thumb reach on a phone.
    expect(screen.getAllByRole("link", { name: /Log a day/ }).map((l) => l.getAttribute("href"))).toEqual([
      "/log",
      "/log",
    ]);
    fireEvent.click(screen.getByRole("button", { name: "Close getting started" }));
    expect(screen.queryByText("Get your farm going")).toBeNull();
    await waitFor(() => expect(calls).toEqual([{ url: "/api/setup/checklist", method: "DELETE", body: undefined }]));
  });
});
