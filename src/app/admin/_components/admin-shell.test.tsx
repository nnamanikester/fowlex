// @vitest-environment jsdom
import * as React from "react";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ADMIN_NAV, adminNavFor, isActive, mayOpen } from "./admin-nav";
import { AdminShell } from "./admin-shell";
import { ADMIN_ROLES, type AdminRole } from "@/lib/admin/permissions";

const path = vi.hoisted(() => ({ value: "/" }));
vi.mock("next/navigation", () => ({ usePathname: () => path.value, useRouter: () => ({ replace: vi.fn() }) }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme: vi.fn() }) }));

afterEach(() => {
  cleanup();
  path.value = "/";
});

const shell = (role: AdminRole) =>
  render(
    <AdminShell admin={{ name: "Ada Obi", email: "ada@fowlex.com", role }}>
      <p>Page</p>
    </AdminShell>,
  );
const pagesIn = (container: HTMLElement) =>
  within(within(container).getByRole("navigation", { name: "Pages" }))
    .getAllByRole("link")
    .map((a) => a.textContent);

describe("the admin shell's navigation, by permission", () => {
  const EXPECTED: Record<AdminRole, string[]> = {
    super_admin: [
      "Dashboard",
      "Businesses",
      "Subscriptions",
      "Plans",
      "Deals",
      "Treasury",
      "Withdrawals",
      "Support",
      "Help",
      "Operations",
      "Settings",
      "Staff",
      "Audit",
    ],
    treasury: ["Dashboard", "Businesses", "Subscriptions", "Treasury", "Withdrawals"],
    billing: ["Dashboard", "Businesses", "Subscriptions", "Plans", "Deals", "Treasury", "Withdrawals"],
    support: ["Dashboard", "Businesses", "Support", "Help", "Settings"],
    sales: ["Dashboard", "Businesses", "Deals"],
    read_only: ["Dashboard", "Businesses", "Subscriptions", "Treasury", "Withdrawals", "Operations", "Audit"],
  };

  it.each(ADMIN_ROLES)("shows %s only the pages it may open", (role) => {
    shell(role);
    expect(pagesIn(screen.getByRole("complementary", { name: "Sidebar" }))).toEqual(EXPECTED[role]);
    expect(adminNavFor(role).map((i) => i.label)).toEqual(EXPECTED[role]);
  });

  it("marks the page you're on, and says who's signed in, as what", () => {
    path.value = "/audit/anything";
    shell("super_admin");
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(within(sidebar).getByRole("link", { name: "Audit" }).getAttribute("aria-current")).toBe("page");
    expect(within(sidebar).getByRole("link", { name: "Dashboard" }).getAttribute("aria-current")).toBeNull();
    expect(within(sidebar).getByText("Super admin · ada@fowlex.com")).toBeTruthy();
    expect(within(sidebar).getAllByText("Admin").length).toBeGreaterThan(0);
    expect(screen.getByText("Page")).toBeTruthy();
  });

  it("opens the menu as a drawer on a phone, and closes it", () => {
    shell("sales");
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    const drawer = screen.getByRole("complementary", { name: "Menu" });
    expect(pagesIn(drawer)).toEqual(["Dashboard", "Businesses", "Deals"]);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(screen.queryByRole("complementary", { name: "Menu" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Open menu" }));
    fireEvent.click(screen.getByRole("button", { name: "Close menu" }));
    expect(screen.queryByRole("complementary", { name: "Menu" })).toBeNull();
  });

  it("knows the active page and who may open each", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/audit", "/")).toBe(false);
    expect(isActive("/staff/1", "/staff")).toBe(true);
    expect(isActive("/staffing", "/staff")).toBe(false);
    for (const item of ADMIN_NAV) expect(mayOpen("super_admin", item)).toBe(true);
    // Every page not built yet says which phase builds it.
    expect(
      ADMIN_NAV.filter(
        (i) =>
          ![
            "/staff",
            "/audit",
            "/businesses",
            "/plans",
            "/settings",
            "/deals",
            "/subscriptions",
            "/treasury",
            "/withdrawals",
            "/help",
            "/support",
          ].includes(i.href),
      ).every((i) => i.phase),
    ).toBe(true);
  });
});
