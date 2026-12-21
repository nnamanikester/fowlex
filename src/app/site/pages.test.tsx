// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import AboutPage from "./about/page";
import ContactPage, { ContactWays } from "./contact/page";
import PrivacyPage from "./privacy/page";
import SecurityPage from "./security/page";
import TermsPage from "./terms/page";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal";
import { versionDate } from "@/lib/site/legal";

const contacts = vi.hoisted(() => ({ whatsapp: "", email: "" }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/help/support", () => ({ supportContacts: async () => contacts }));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

const hrefOf = (name: string | RegExp) => screen.getByRole("link", { name }).getAttribute("href");

describe("the contact page", () => {
  it("offers WhatsApp, the phone and email as set in the console, and help in the app", async () => {
    vi.stubEnv("APP_URL", "https://app.fowlex.com");
    contacts.whatsapp = "+2348101584839";
    contacts.email = "support@fowlex.com";
    render(await ContactWays());
    expect(hrefOf(/^WhatsApp/)).toBe("https://wa.me/2348101584839?text=Hello%20Fowlex%2C%20I%20have%20a%20question.");
    expect(hrefOf(/^Call/)).toBe("tel:+2348101584839");
    expect(screen.getByText("+234 810 158 4839")).toBeTruthy();
    expect(hrefOf(/^Email/)).toBe("mailto:support@fowlex.com");
    cleanup();
    // The page around them: the phone while they load, and help inside the app.
    render(<ContactPage />);
    expect(hrefOf(/^Call/)).toBe("tel:+2348101584839");
    expect(hrefOf(/^Already using Fowlex/)).toBe("https://app.fowlex.com/help");
  });

  it("still gives the phone when no WhatsApp or email is set", async () => {
    contacts.whatsapp = "";
    contacts.email = "";
    render(await ContactWays());
    expect(hrefOf(/^Call/)).toBe("tel:+2348101584839");
    expect(screen.queryByRole("link", { name: /^WhatsApp/ })).toBeNull();
    expect(screen.queryByRole("link", { name: /^Email/ })).toBeNull();
  });
});

describe("the about page", () => {
  it("says who makes Fowlex, with its CAC number, and leads to sign-up", () => {
    vi.stubEnv("APP_URL", "https://app.fowlex.com");
    render(<AboutPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Built on a farm, for farms");
    expect(screen.getByText(/made and sold by Fowlex Farms Ltd, RC 10042758/)).toBeTruthy();
    expect(hrefOf("Start free")).toBe("https://app.fowlex.com/auth/signup");
  });
});

describe("the security page", () => {
  it("explains payments, withdrawals, sign-in and who sees what", () => {
    render(<SecurityPage />);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Payments",
      "Withdrawals",
      "Signing in",
      "Who sees what",
      "Your records",
      "Found a problem?",
    ]);
    expect(screen.getByText(/needs the person's own PIN and a code/)).toBeTruthy();
  });
});

describe("the legal pages", () => {
  it("show the terms at the version sign-up records, dated", async () => {
    render(await TermsPage());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Terms of service");
    expect(screen.getByText(versionDate(TERMS_VERSION)).getAttribute("dateTime")).toBe(TERMS_VERSION);
    expect(screen.getByRole("heading", { name: "Cancelling" })).toBeTruthy();
    // The version line is the page's date, never part of the text.
    expect(screen.queryByText(/^Version: /)).toBeNull();
  });

  it("show the privacy policy at the version sign-up records, dated", async () => {
    render(await PrivacyPage());
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Privacy policy");
    expect(screen.getByText(versionDate(PRIVACY_VERSION)).getAttribute("dateTime")).toBe(PRIVACY_VERSION);
    expect(screen.getByRole("heading", { name: "Your rights" })).toBeTruthy();
    expect(screen.getAllByRole("listitem").length).toBeGreaterThan(5);
  });
});
