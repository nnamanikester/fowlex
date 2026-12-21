// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SiteFooter } from "./site-footer";
import { SiteHeader } from "./site-header";
import { WhatsappButton } from "./whatsapp-button";

const contacts = vi.hoisted(() => ({ whatsapp: "", email: "" }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/help/support", () => ({ supportContacts: async () => contacts }));

beforeEach(() => vi.stubEnv("APP_URL", "https://app.fowlex.com"));
afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the site's header", () => {
  it("leads to the pages, to sign in and to sign up", () => {
    render(<SiteHeader />);
    const main = screen.getByRole("navigation", { name: "Main" });
    expect(
      within(main)
        .getAllByRole("link")
        .map((a) => [a.textContent, a.getAttribute("href")]),
    ).toEqual([
      ["Features", "/#day"],
      ["Pricing", "/pricing"],
      ["Help", "/contact"],
    ]);
    expect(screen.getByRole("link", { name: "Fowlex home" }).getAttribute("href")).toBe("/");
    expect(screen.getAllByRole("link", { name: "Sign in" })[0].getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/login",
    );
    expect(screen.getByRole("link", { name: "Start free" }).getAttribute("href")).toBe(
      "https://app.fowlex.com/auth/signup",
    );
  });

  it("folds the pages and Sign in into a menu on a phone, with no script", () => {
    const { container } = render(<SiteHeader />);
    const menu = container.querySelector("details")!;
    expect(menu.open).toBe(false);
    fireEvent.click(screen.getByLabelText("Menu", { selector: "summary" }));
    const panel = screen.getByRole("navigation", { name: "Menu" });
    expect(
      within(panel)
        .getAllByRole("link")
        .map((a) => a.textContent),
    ).toEqual(["Features", "Pricing", "Help", "Sign in"]);
  });
});

describe("the site's footer", () => {
  it("says who sells Fowlex and how prices and payments work, and links every page", () => {
    render(<SiteFooter />);
    expect(
      screen.getByText(/Fowlex Farms Ltd, RC 10042758, registered with the Corporate Affairs Commission/),
    ).toBeTruthy();
    expect(screen.getByText("Payments by Paystack. Prices in naira, with VAT added at checkout.")).toBeTruthy();
    const hrefs = screen.getAllByRole("link").map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual(["/#day", "/pricing", "/security", "/about", "/contact", "/terms", "/privacy"]);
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
