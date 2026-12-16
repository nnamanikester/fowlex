// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { DetailLayout, Facts, readTab, tabHref } from "./detail-layout";
import { MetricCard } from "./metric-card";
import { done, UNDO_MS } from "./notify";
import { DetailSkeleton, PageSkeleton } from "./skeletons";
import { dayLabel, groupByDay, Timeline } from "./timeline";

const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
vi.mock("sonner", () => ({ toast }));
afterEach(cleanup);

const NOW = new Date("2026-12-16T10:00:00Z");

describe("a timeline", () => {
  const events = [
    {
      id: "1",
      at: "2026-12-16T08:05:00Z",
      title: "Plan changed to Growth",
      actor: "Ada Obi (Fowlex)",
      detail: "Agreed on a call",
    },
    { id: "2", at: "2026-12-15T09:00:00Z", title: "Payment of ₦25,000", tone: "success" as const },
    { id: "3", at: "2026-12-01T09:00:00Z", title: "Signed up" },
    { id: "4", at: "2026-12-16T09:30:00Z", title: "Paused" },
  ];

  it("groups by Lagos day, newest first, with who did it, the reason, and the exact time on hover", () => {
    render(<Timeline events={events} now={NOW} />);
    const days = screen.getAllByRole("heading").map((h) => h.textContent);
    expect(days).toEqual(["Today", "Yesterday", "Tue, 1 Dec 2026"]);
    const today = within(screen.getByRole("region", { name: "Today" }));
    expect(today.getAllByRole("listitem").map((li) => li.querySelector("p")?.textContent)).toEqual([
      "Paused",
      "Plan changed to Growth",
    ]);
    expect(today.getByText("Ada Obi (Fowlex)")).toBeTruthy();
    expect(today.getByText("Agreed on a call")).toBeTruthy();
    const time = today.getByText("09:05");
    expect(time.getAttribute("datetime")).toBe("2026-12-16T08:05:00Z");
    expect(time.getAttribute("title")).toMatch(/Wednesday, 16 December 2026 at 09:05/);
  });

  it("says when nothing has happened", () => {
    render(<Timeline events={[]} empty="No changes yet." />);
    expect(screen.getByText("No changes yet.")).toBeTruthy();
  });

  it("names days the Lagos way, across midnight", () => {
    // 23:30 UTC is 00:30 the next day in Lagos.
    expect(dayLabel("2026-12-15T23:30:00Z", NOW)).toBe("Today");
    expect(dayLabel("2026-12-15T22:30:00Z", NOW)).toBe("Yesterday");
    expect(groupByDay(events, NOW).map((g) => g.events.length)).toEqual([2, 1, 1]);
  });
});

describe("a record's page", () => {
  const tabs = [
    { id: "overview", label: "Overview" },
    { id: "billing", label: "Billing", count: 3 },
    { id: "timeline", label: "Timeline" },
  ];

  it("has a header, tabs in the address, the content and a facts rail", () => {
    render(
      <DetailLayout
        title="Harbour Birds"
        status={<span>Active</span>}
        meta={["Owner Chika Eze", "Joined 3 Mar 2026"]}
        actions={<button>Suspend</button>}
        tabs={tabs}
        tab="billing"
        path="/businesses/b1"
        query={{ period: "6m", tab: "billing" }}
        facts={
          <Facts
            title="Facts"
            items={[
              { label: "ID", value: null, copy: "b1" },
              { label: "Region", value: "Nigeria" },
              { label: "Phone", value: null },
            ]}
          />
        }
      >
        <p>Billing content</p>
      </DetailLayout>,
    );
    expect(screen.getByRole("heading", { level: 1, name: "Harbour Birds" })).toBeTruthy();
    expect(screen.getByText("Owner Chika Eze")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Suspend" })).toBeTruthy();
    const nav = within(screen.getByRole("navigation", { name: "Sections" }));
    expect(nav.getByRole("link", { name: "Overview" }).getAttribute("href")).toBe("/businesses/b1?period=6m");
    expect(nav.getByRole("link", { name: /^Billing/ }).getAttribute("aria-current")).toBe("page");
    expect(nav.getByRole("link", { name: "Timeline" }).getAttribute("href")).toBe(
      "/businesses/b1?period=6m&tab=timeline",
    );
    const rail = within(screen.getByRole("complementary", { name: "Facts" }));
    expect(rail.getByText("Nigeria")).toBeTruthy();
    expect(rail.getByText("Not set")).toBeTruthy();
    expect(rail.getByRole("button", { name: "Copy b1" })).toBeTruthy();
    expect(screen.getByText("Billing content")).toBeTruthy();
  });

  it("reads the tab from the address, the first when it's missing or unknown", () => {
    expect(readTab(tabs, "timeline")).toBe("timeline");
    expect(readTab(tabs, "nope")).toBe("overview");
    expect(readTab([], undefined)).toBe("");
    expect(tabHref("/x", tabs, "overview")).toBe("/x");
  });

  it("is a plain page without tabs or facts", () => {
    render(
      <DetailLayout title="Bola">
        <p>Body</p>
      </DetailLayout>,
    );
    expect(screen.queryByRole("navigation")).toBeNull();
    expect(screen.queryByRole("complementary")).toBeNull();
  });
});

describe("a metric card", () => {
  it("links to the trend it explains, marked when it's the one shown", () => {
    render(
      <MetricCard
        label="Monthly revenue"
        icon={<span />}
        value="₦1.2M"
        valueText="₦1,200,000"
        delta={{ value: "12%", direction: "up" }}
        comparedTo="vs last month"
        spark={[1, 2, 3]}
        href="/?metric=mrr"
        action="Show its trend"
        selected
      />,
    );
    const link = screen.getByRole("link");
    expect(link.getAttribute("aria-label")).toBe("Monthly revenue: ₦1,200,000. Show its trend");
    expect(link.getAttribute("aria-current")).toBe("true");
    expect(within(link).getByText("12%").className).toMatch(/success/);
  });

  it("is a plain card without a link; red when down is bad, green when down is good", () => {
    const { rerender } = render(
      <MetricCard label="Churn" icon={<span />} value="3" delta={{ value: "1", direction: "down" }} />,
    );
    expect(screen.queryByRole("link")).toBeNull();
    expect(screen.getByText("1").className).toMatch(/danger/);
    rerender(<MetricCard label="Churn" icon={<span />} value="3" delta={{ value: "1", direction: "down" }} invert />);
    expect(screen.getByText("1").className).toMatch(/success/);
  });
});

describe("loading and toasts", () => {
  it("draws the page's shape while it loads, announced once", () => {
    render(<PageSkeleton chart />);
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
    cleanup();
    render(<DetailSkeleton />);
    expect(screen.getByRole("status", { name: "Loading" })).toBeTruthy();
  });

  it("says a change is done, with Undo when it can be taken back", async () => {
    done("Note saved");
    expect(toast.success).toHaveBeenLastCalledWith("Note saved", {
      description: undefined,
      duration: undefined,
      action: undefined,
    });

    const undo = vi.fn(async () => undefined);
    done("Subscription paused", { undo, description: "Renewals stop until it's resumed." });
    const [, options] = toast.success.mock.calls.at(-1)!;
    expect(options.duration).toBe(UNDO_MS);
    expect(options.action.label).toBe("Undo");
    options.action.onClick();
    await waitFor(() => expect(toast.success).toHaveBeenLastCalledWith("Undone"));
    expect(undo).toHaveBeenCalled();

    done("Paused", { undo: () => Promise.reject(new Error("no")) });
    toast.success.mock.calls.at(-1)![1].action.onClick();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("That couldn't be undone. Try it from the page."));
  });
});

describe("a facts card", () => {
  it("is a named landmark", () => {
    render(<Facts title="Money" items={[{ label: "Wallet", value: "₦0.00" }]} />);
    fireEvent.click(screen.getByText("₦0.00"));
    expect(screen.getByRole("region", { name: "Money" })).toBeTruthy();
  });
});
