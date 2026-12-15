// @vitest-environment jsdom
import { readFileSync } from "node:fs";

import * as React from "react";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { forgetHelpLinks, HelpLink, PathHelpLink } from "./help-link";
import { NAV, navFor } from "@/components/shell/nav";
import { HELP_ROLES, type HelpScreen } from "@/lib/help/catalog";
import { screenGuides, type ScreenGuides } from "@/lib/help/screens";
import { SEED_GUIDES } from "@/lib/help/seed-guides";

const pathname = vi.hoisted(() => ({ current: "/settings/users" }));
vi.mock("next/navigation", () => ({ usePathname: () => pathname.current }));

HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
  this.open = true;
};
HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
  this.open = false;
};

beforeEach(forgetHelpLinks);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

/** The app's help API, answered from the seeded guides as `role` would see them. */
function serve(map: ScreenGuides, { body = true }: { body?: boolean } = {}) {
  const asked: string[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      asked.push(url);
      if (url === "/api/help/screens") return new Response(JSON.stringify({ screens: map }), { status: 200 });
      const slug = decodeURIComponent(url.split("/").pop()!);
      const guide = SEED_GUIDES.find((g) => g.slug === slug);
      return body && guide
        ? new Response(JSON.stringify({ guide: { body: guide.body } }), { status: 200 })
        : new Response("{}", { status: 404 });
    }),
  );
  return asked;
}

/** Where a page of the sidebar is drawn: its page file (Settings: its layout, for every settings page). */
const pageFile = (href: string) =>
  href === "/settings"
    ? "src/app/(dashboard)/settings/layout.tsx"
    : `src/app/(dashboard)${href === "/" ? "" : href}/page.tsx`;

describe("How this works", () => {
  it("every main page has a guide link that opens a real, published guide (the plan's check)", async () => {
    const pages = NAV.flatMap((g) => g.items);
    // Each page's header asks for its own guide.
    for (const { href } of pages) {
      const source = readFileSync(pageFile(href), "utf8");
      expect(source, href).toMatch(href === "/settings" ? /help=\{<PathHelpLink/ : new RegExp(`help="${href}"`));
    }
    // And for everyone who can open it, a seeded guide explains it, and the link opens it.
    for (const role of HELP_ROLES) {
      const map = screenGuides(
        SEED_GUIDES.map((g) => ({ ...g, roles: g.roles })),
        role,
      );
      for (const { href } of navFor(role).flatMap((g) => g.items)) {
        const guide = map[href as HelpScreen];
        expect(guide, `${role} on ${href}`).toBeTruthy();
        forgetHelpLinks();
        serve(map);
        render(<HelpLink screen={href as HelpScreen} />);
        fireEvent.click(await screen.findByRole("button", { name: "How this works" }));
        const sheet = within(screen.getByRole("dialog", { name: guide!.title }));
        await waitFor(() => expect(sheet.queryAllByRole("list").length).toBeGreaterThan(0));
        expect(sheet.getByRole("link", { name: "Open full guide" }).getAttribute("href")).toBe(`/help/${guide!.slug}`);
        expect(sheet.getByRole("link", { name: /Contact us/ })).toBeTruthy();
        cleanup();
      }
    }
  }, 60_000);

  it("asks for the screens once, and isn't there when no guide explains the screen", async () => {
    const asked = serve({ "/log": { slug: "log-the-day", title: "Log the day", summary: "" } });
    render(
      <>
        <HelpLink screen="/log" />
        <HelpLink screen="/wallet" />
      </>,
    );
    expect(await screen.findAllByRole("button", { name: "How this works" })).toHaveLength(1);
    expect(asked.filter((u) => u === "/api/help/screens")).toHaveLength(1);
  });

  it("says so when the guide didn't load, and shows no link when the screens can't be asked", async () => {
    serve({ "/log": { slug: "missing", title: "Log the day", summary: "One line" } }, { body: false });
    render(<HelpLink screen="/log" />);
    fireEvent.click(await screen.findByRole("button", { name: "How this works" }));
    expect(await screen.findByText(/The guide didn't load/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    cleanup();

    forgetHelpLinks();
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 500 })),
    );
    render(<HelpLink screen="/log" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "How this works" })).toBeNull();
  });

  it("follows the path in a layout over several pages, like Settings", async () => {
    serve({
      "/settings": { slug: "business-settings", title: "Settings", summary: "" },
      "/settings/users": { slug: "invite-your-team", title: "Invite your team", summary: "" },
    });
    render(<PathHelpLink />);
    fireEvent.click(await screen.findByRole("button", { name: "How this works" }));
    expect(screen.getByRole("dialog", { name: "Invite your team" })).toBeTruthy();
    cleanup();
    pathname.current = "/nowhere";
    render(<PathHelpLink />);
    await new Promise((r) => setTimeout(r, 20));
    expect(screen.queryByRole("button", { name: "How this works" })).toBeNull();
  });
});
