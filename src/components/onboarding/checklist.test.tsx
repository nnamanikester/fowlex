// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { Checklist } from "./checklist";
import type { Checklist as ChecklistData } from "@/lib/onboarding/checklist";
import { browseAs, browseAsComputer, UA } from "@/test/user-agents";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh, replace: vi.fn(), push: vi.fn() }) }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockReset();
  browseAsComputer();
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

  describe("Add Fowlex to your home screen", () => {
    const HOME = {
      key: "home-screen" as const,
      title: "Add Fowlex to your home screen",
      detail: "Opens like an app, one tap from your home screen, and keeps working with no signal.",
      href: "#home-screen",
      done: false,
    };
    const withHome = (done: boolean, rest = DATA.items.slice(1, 2)): ChecklistData => {
      const items = [...rest, { ...HOME, done }];
      return { items, done: items.filter((i) => i.done).length, total: items.length };
    };

    it("isn't on a computer, which has no home screen: the count leaves it out", () => {
      render(<Checklist data={withHome(false, DATA.items.slice(1))} />);
      expect(screen.queryByText("Add Fowlex to your home screen")).toBeNull();
      expect(screen.getByText("1 of 3 done. Next: log a day.")).toBeTruthy();
    });

    it("with only it left, the card is done on a computer", () => {
      render(<Checklist data={withHome(false)} />);
      expect(screen.queryByText("Get your farm going")).toBeNull();
    });

    it("on a phone, opens the steps for that phone", () => {
      browseAs(UA.iphone17);
      render(<Checklist data={withHome(false)} />);
      expect(screen.getByText("1 of 2 done. Next: add Fowlex to your home screen.")).toBeTruthy();
      fireEvent.click(screen.getByRole("button", { name: /Add Fowlex to your home screen/ }));
      expect(screen.getByRole("dialog")).toBeTruthy();
      expect(screen.getByText("In the bar at the bottom of the screen.")).toBeTruthy();
    });

    it("the next thing within thumb reach, on a phone", () => {
      browseAs(UA.iphone26);
      render(<Checklist data={withHome(false)} />);
      fireEvent.click(screen.getByRole("button", { name: "Put Fowlex on your home screen" }));
      expect(screen.getByText((_, el) => el?.textContent === "Tap ••• then Share")).toBeTruthy();
    });

    it("ticks itself from the recorded fact (opened from a home screen)", () => {
      browseAs(UA.iphone26);
      render(<Checklist data={withHome(true, DATA.items.slice(1, 3))} />);
      expect(screen.getByText("2 of 3 done. Next: log a day.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /Add Fowlex to your home screen/ })).toBeNull();
      expect(screen.getByText("Add Fowlex to your home screen")).toBeTruthy();
    });

    it("is done already on the phone it's open from the home screen of (being recorded now)", () => {
      browseAs(UA.homeScreenIos, { standalone: true });
      render(<Checklist data={withHome(false, DATA.items.slice(1, 3))} />);
      expect(screen.getByText("2 of 3 done. Next: log a day.")).toBeTruthy();
    });
  });
});
