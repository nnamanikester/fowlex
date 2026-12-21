// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { WhatsappButton } from "./whatsapp-button";
import { JOBS } from "@/lib/site/jobs";

const contacts = vi.hoisted(() => ({ whatsapp: "", email: "" }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/help/support", () => ({ supportContacts: async () => contacts }));

beforeEach(() => vi.stubEnv("APP_URL", "https://app.fowlex.com"));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the site's header", () => {
  it("leads to every job from the Features menu, to the pages, to sign in and to sign up", () => {
    render(<SiteHeader />);
    const main = screen.getByRole("navigation", { name: "Main" });
    const features = within(main).getByRole("button", { name: "Features" });
    expect(features.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(features);
    expect(features.getAttribute("aria-expanded")).toBe("true");
    const panel = document.getElementById(features.getAttribute("aria-controls")!)!;
    expect(panel.hidden).toBe(false);
    expect(
      within(panel)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual([...JOBS.map((j) => `/features/${j.slug}`), "/features", "/pricing"]);
    expect(
      within(main)
        .getAllByRole("link")
        .filter((a) => !panel.contains(a))
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/pricing", "/security", "/about", "/contact"]);
    expect(screen.getByRole("link", { name: "Fowlex home" }).getAttribute("href")).toBe("/");
    expect(screen.getAllByRole("link", { name: "Sign in" })[0].getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/login",
    );
    expect(screen.getByRole("link", { name: "Start free" }).getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/signup",
    );
  });

  it("closes the Features menu on Escape, a click outside, or following a link", () => {
    render(<SiteHeader />);
    const features = screen.getByRole("button", { name: "Features" });
    const panel = () => document.getElementById(features.getAttribute("aria-controls")!)!;
    fireEvent.click(features);
    fireEvent.keyDown(document, { key: "Escape" });
    expect(panel().hidden).toBe(true);
    expect(document.activeElement).toBe(features);
    fireEvent.click(features);
    fireEvent.pointerDown(document.body);
    expect(panel().hidden).toBe(true);
    fireEvent.click(features);
    fireEvent.click(within(panel()).getByRole("link", { name: /^Hatchery/ }));
    expect(panel().hidden).toBe(true);
    // Another key leaves it open.
    fireEvent.click(features);
    fireEvent.keyDown(document, { key: "Tab" });
    expect(panel().hidden).toBe(false);
  });

  it("folds everything into a menu on a phone, with no script", () => {
    const { container } = render(<SiteHeader />);
    const menu = container.querySelector("details")!;
    expect(menu.open).toBe(false);
    const panel = screen.getByRole("navigation", { name: "Menu" });
    expect(
      within(panel)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual([...JOBS.map((j) => j.name), "Pricing", "Security", "About", "Contact", "Sign in"]);
  });
});

describe("the site's footer", () => {
  it("says who sells Fowlex and how prices and payments work, and links every job and page", () => {
    render(<SiteFooter />);
    expect(
      screen.getByText(/Fowlex Farms Ltd, RC 10042758, registered with the Corporate Affairs Commission/),
    ).toBeTruthy();
    expect(screen.getByText("Payments by Paystack. Prices in naira, with VAT added at checkout.")).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      ...JOBS.map((j) => `/features/${j.slug}`),
      "/features",
      "/pricing",
      "/security",
      "/about",
      "/contact",
      "/terms",
      "/privacy",
    ]);
  });
});

describe("the WhatsApp button", () => {
  it("opens a chat with Fowlex's WhatsApp, as set in the console", async () => {
    contacts.whatsapp = "0810 158 4839";
    render(await WhatsappButton());
    const link = screen.getByRole("link", { name: "Chat with Fowlex on WhatsApp" });
    expect(link.getAttribute("href")).toBe(
      "https://wa.me/2348101584839?text=Hello%20Fowlex%2C%20I%20have%20a%20question.",
    );
    expect(link.getAttribute("target")).toBe("_blank");
  });

  it("isn't there when no WhatsApp is set", async () => {
    contacts.whatsapp = "";
    expect(await WhatsappButton()).toBeNull();
  });
});
