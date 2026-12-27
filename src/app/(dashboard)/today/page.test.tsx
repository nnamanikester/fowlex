import { beforeEach, describe, expect, it, vi } from "vitest";

import TodayPage from "./page";
import { slowly, streamPage } from "@/test/stream";

vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a>,
}));
const user = vi.hoisted(() => ({ current: { role: "owner", allFarms: false } as Record<string, unknown> }));
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user.current }));
vi.mock("@/lib/page-data", () => ({ requestToday: async () => "2026-12-21" }));
const parts = vi.hoisted(() => ({
  todayNeeds: vi.fn(),
  todayFarm: vi.fn(),
  todayFeed: vi.fn(),
  todaySales: vi.fn(),
  todayOwed: vi.fn(),
  weekOf: (day: string) => ({ from: "2026-12-15", to: day }),
}));
vi.mock("@/lib/today/service", () => parts);
vi.mock("./_components/need-row", () => ({ NeedRow: ({ need }: { need: { text: string } }) => <p>{need.text}</p> }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));

beforeEach(() => {
  user.current = { role: "owner", allFarms: false };
  parts.todayNeeds.mockResolvedValue([{ key: "log", text: "House 2 not logged today", href: "/log" }]);
  parts.todayFarm.mockResolvedValue({ birds: { alive: 9_412, diedToday: 0 }, logged: null, eggs: null });
  parts.todayFeed.mockResolvedValue({ usedTodayKg: 120, daysLeft: 5.5 });
  parts.todaySales.mockResolvedValue({ kobo: 1_250_000_00, birds: 400 });
  parts.todayOwed.mockResolvedValue({ kobo: 300_000_00, overdue: 0, overdueKobo: 0 });
});

describe("Today, part by part (17.2)", () => {
  it("shows the header, what needs doing and the farm while slow sales keep their outline", async () => {
    parts.todaySales.mockReturnValue(slowly({ kobo: 1_250_000_00, birds: 400 }, 80));
    const { when } = await streamPage(<TodayPage />);
    const sales = when("Sold, 7 days");
    expect(sales).toBeGreaterThan(0);
    for (const part of ["Today", "House 2 not logged today", "Birds alive", "Feed left", "Owed to you"])
      expect(when(part), part).toBeLessThan(sales);
  });

  it("keeps the rest of the board when one part fails", async () => {
    parts.todayOwed.mockRejectedValue(new Error("the database is away"));
    const { html, errors } = await streamPage(<TodayPage />);
    expect(html).not.toContain("Owed to you");
    for (const part of ["House 2 not logged today", "Birds alive", "Feed left", "Sold, 7 days"])
      expect(html).toContain(part);
    expect(errors).toHaveLength(1);
  });

  it("asks only for the parts the person may open", async () => {
    user.current = { role: "staff", allFarms: false };
    const { html } = await streamPage(<TodayPage />);
    expect(html).toContain("Feed left");
    expect(parts.todaySales).not.toHaveBeenCalled();
    expect(parts.todayOwed).not.toHaveBeenCalled();
  });

  it("is for those who see the farm", async () => {
    user.current = { role: "customer", allFarms: false };
    const { errors } = await streamPage(<TodayPage />);
    expect(String(errors[0])).toContain("redirect /portal");
  });
});
