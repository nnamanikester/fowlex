// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { ADMIN_GROUPS, ADMIN_NAV, adminGroupsFor, adminNavFor, isActive, mayOpen, pageOf } from "./admin-nav";
import { AdminShell } from "./admin-shell";
import { useConsole } from "./console-context";
import { Crumb } from "./crumb";
import { ADMIN_ROLES, type AdminRole } from "@/lib/admin/permissions";

const path = vi.hoisted(() => ({ value: "/" }));
const push = vi.hoisted(() => vi.fn());
const setTheme = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({
  usePathname: () => path.value,
  useRouter: () => ({ replace: vi.fn(), push }),
}));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "light", setTheme }) }));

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
  path.value = "/";
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

const shell = (role: AdminRole, children: React.ReactNode = <p>Page</p>, mode: "test" | "live" = "test") =>
  render(
    <AdminShell admin={{ name: "Ada Obi", email: "ada@fowlex.com", role }} mode={mode}>
      {children}
    </AdminShell>,
  );
const pagesIn = (container: HTMLElement) =>
  within(within(container).getByRole("navigation", { name: "Pages" }))
    .getAllByRole("link")
    .map((a) => a.textContent?.replace(/G[A-Z]$/, ""));
const palette = () => screen.getByRole("dialog", { name: "Search or jump to" });
const options = () =>
  within(palette())
    .queryAllByRole("option")
    .map((o) => o.textContent);

describe("the admin shell's navigation, by permission", () => {
  const EXPECTED: Record<AdminRole, string[]> = {
    super_admin: [
      "Dashboard",
      "Businesses",
      "Subscriptions",
      "Deals",
      "Support",
      "Messages",
      "Help centre",
      "Treasury",
      "Withdrawals",
      "Plans",
      "Data requests",
      "Operations",
      "Feature usage",
      "Settings",
      "Staff",
      "Audit",
    ],
    treasury: ["Dashboard", "Businesses", "Subscriptions", "Treasury", "Withdrawals"],
    billing: ["Dashboard", "Businesses", "Subscriptions", "Deals", "Treasury", "Withdrawals", "Plans"],
    support: ["Dashboard", "Businesses", "Support", "Messages", "Help centre", "Settings"],
    sales: ["Dashboard", "Businesses", "Deals"],
    read_only: [
      "Dashboard",
      "Businesses",
      "Subscriptions",
      "Treasury",
      "Withdrawals",
      "Operations",
      "Feature usage",
      "Audit",
    ],
  };

  it.each(ADMIN_ROLES)("shows %s only the pages it may open", (role) => {
    shell(role);
    expect(pagesIn(screen.getByRole("complementary", { name: "Sidebar" }))).toEqual(EXPECTED[role]);
    expect(adminNavFor(role).map((i) => i.label)).toEqual(EXPECTED[role]);
  });

  it("groups the pages by job, leaving out a group the role has nothing in", () => {
    shell("super_admin");
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    for (const title of ["Overview", "Customers", "Money", "Platform", "Team"])
      expect(within(sidebar).getByText(title)).toBeTruthy();
    expect(adminGroupsFor("sales").map((g) => g.title)).toEqual(["Overview", "Customers"]);
    expect(adminGroupsFor("read_only").map((g) => g.title)).toEqual([
      "Overview",
      "Customers",
      "Money",
      "Platform",
      "Team",
    ]);
  });

  it("marks the page you're on, names it in the breadcrumb, and says who's signed in", () => {
    path.value = "/audit/anything";
    shell("super_admin", <Crumb label="One entry" />);
    const sidebar = screen.getByRole("complementary", { name: "Sidebar" });
    expect(
      within(sidebar)
        .getByRole("link", { name: /^Audit/ })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(sidebar)
        .getByRole("link", { name: /^Dashboard/ })
        .getAttribute("aria-current"),
    ).toBeNull();
    const crumbs = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(crumbs).getByRole("link", { name: "Audit" }).getAttribute("href")).toBe("/audit");
    expect(within(crumbs).getByText("One entry")).toBeTruthy();
    expect(within(sidebar).getAllByText("Admin").length).toBeGreaterThan(0);

    fireEvent.click(screen.getByRole("button", { name: "Account: Ada Obi" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByText("Super admin · ada@fowlex.com")).toBeTruthy();
    expect(within(menu).getByRole("radiogroup", { name: "Theme" })).toBeTruthy();
  });

  it("says whether the money is test or live", () => {
    shell("read_only");
    expect(screen.getAllByText(/^Test( mode)?$/).length).toBeGreaterThan(0);
    cleanup();
    shell("read_only", <p>Page</p>, "live");
    expect(screen.getAllByText("Live").length).toBeGreaterThan(0);
    expect(screen.queryByText("Test mode")).toBeNull();
  });

  it("folds the sidebar to a rail with [ and remembers it", () => {
    shell("super_admin");
    fireEvent.keyDown(document, { key: "[" });
    expect(screen.getByRole("button", { name: "Expand sidebar" })).toBeTruthy();
    expect(window.localStorage.getItem("fowlex_admin_nav_collapsed")).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: "Expand sidebar" }));
    expect(screen.getByRole("button", { name: "Collapse sidebar" })).toBeTruthy();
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

  it("jumps to a page with G then its letter, and lists every shortcut on ?", () => {
    shell("billing");
    fireEvent.keyDown(document, { key: "g" });
    fireEvent.keyDown(document, { key: "s" });
    expect(push).toHaveBeenCalledWith("/subscriptions");
    // A page the role can't open has no shortcut.
    push.mockClear();
    fireEvent.keyDown(document, { key: "g" });
    fireEvent.keyDown(document, { key: "m" });
    expect(push).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "?" });
    const sheet = screen.getByRole("dialog", { name: "Keyboard shortcuts" });
    expect(within(sheet).getByText("Subscriptions")).toBeTruthy();
    expect(within(sheet).queryByText("Staff")).toBeNull();
  });

  it("knows the active page and who may open each", () => {
    expect(isActive("/", "/")).toBe(true);
    expect(isActive("/audit", "/")).toBe(false);
    expect(isActive("/staff/1", "/staff")).toBe(true);
    expect(isActive("/staffing", "/staff")).toBe(false);
    expect(pageOf("/businesses/123")?.label).toBe("Businesses");
    expect(pageOf("/")?.label).toBe("Dashboard");
    expect(pageOf("/nowhere")).toBeNull();
    for (const item of ADMIN_NAV) expect(mayOpen("super_admin", item)).toBe(true);
    // Every shortcut letter is used once.
    const keys = ADMIN_NAV.map((i) => i.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(ADMIN_GROUPS.flatMap((g) => g.items)).toEqual(ADMIN_NAV);
    // Every page is built.
    expect(ADMIN_NAV.filter((i) => i.phase)).toEqual([]);
  });

  it("tells screens what the role may do, and why not", () => {
    function Probe() {
      const { can, why } = useConsole();
      return (
        <p>
          {String(can("refund.issue"))} {why("refund.issue")}
        </p>
      );
    }
    shell("support", <Probe />);
    expect(screen.getByText("false Super admin and Billing can do this. You're Support.")).toBeTruthy();
  });
});

describe("the console's command palette", () => {
  it("opens on ⌘K with the role's pages and actions, and goes where you choose", () => {
    shell("support");
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    expect(options()).toEqual(
      expect.arrayContaining(["DashboardG D", "SupportG U", "Answer support messages", "Write a help guide"]),
    );
    // Nothing the role can't do.
    expect(options().some((o) => o?.includes("Edit plans") || o?.includes("Treasury"))).toBe(false);

    fireEvent.change(within(palette()).getByRole("combobox"), { target: { value: "inbox" } });
    expect(options()[0]).toBe("SupportG U");
    fireEvent.keyDown(within(palette()).getByRole("combobox"), { key: "Enter" });
    expect(push).toHaveBeenCalledWith("/support");
  });

  it("finds businesses on the server as you type, and keeps the ones opened lately", async () => {
    const asked: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        asked.push(url);
        return new Response(
          JSON.stringify({
            results: [
              {
                kind: "business",
                id: "b1",
                label: "Harbour Birds",
                hint: "chika@harbour.ng · Growth",
                href: "/businesses/b1",
              },
              { kind: "staff", id: "s1", label: "Bola Ade", hint: "Billing · bola@fowlex.com", href: "/staff" },
            ],
          }),
        );
      }),
    );
    shell("super_admin");
    fireEvent.click(screen.getAllByRole("button", { name: "Search or jump to" })[0]);
    fireEvent.change(within(palette()).getByRole("combobox"), { target: { value: "harb" } });
    await waitFor(() => expect(options()).toContain("Harbour Birdschika@harbour.ng · Growth"));
    expect(asked).toEqual(["/api/search?q=harb"]);
    expect(within(palette()).getByText("Businesses")).toBeTruthy();
    expect(within(palette()).getByText("Staff")).toBeTruthy();

    fireEvent.click(within(palette()).getByText("Harbour Birds"));
    expect(push).toHaveBeenCalledWith("/businesses/b1");

    // Opened again, empty: it's under Recent.
    fireEvent.keyDown(document, { key: "k", ctrlKey: true });
    await waitFor(() => expect(within(palette()).getByText("Recent")).toBeTruthy());
    expect(options()[0]).toBe("Harbour Birdschika@harbour.ng · Growth");
  });

  it("says when nothing matches, and doesn't ask the server for one letter", async () => {
    const fetcher = vi.fn();
    vi.stubGlobal("fetch", fetcher);
    shell("sales");
    fireEvent.keyDown(document, { key: "/" });
    fireEvent.change(within(palette()).getByRole("combobox"), { target: { value: "z" } });
    await act(async () => new Promise((r) => setTimeout(r, 300)));
    expect(fetcher).not.toHaveBeenCalled();
    expect(within(palette()).getByText(/Nothing matches/)).toBeTruthy();
  });

  it("switches the theme and moves with the arrows", () => {
    shell("read_only");
    fireEvent.keyDown(document, { key: "k", metaKey: true });
    const box = within(palette()).getByRole("combobox");
    fireEvent.change(box, { target: { value: "dark theme" } });
    fireEvent.keyDown(box, { key: "ArrowDown" });
    fireEvent.keyDown(box, { key: "ArrowUp" });
    fireEvent.keyDown(box, { key: "Enter" });
    expect(setTheme).toHaveBeenCalledWith("dark");
  });
});
