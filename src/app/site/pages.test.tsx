// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import AboutPage from "./about/page";
import ContactPage, { DirectLines, HOURS } from "./contact/page";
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
  it("promises a reply the same working day, offers three doors and says what happens next", () => {
    vi.stubEnv("APP_URL", "https://app.fowlex.com");
    render(<ContactPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Talk to the people who build Fowlex");
    expect(screen.getByText(/We reply the same working day\./).closest("p")!.textContent).toContain(HOURS);
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Thinking of using Fowlex?",
      "Already using Fowlex?",
      "Partners and press",
      "Tell us about your farm",
    ]);
    expect(hrefOf(/Book a walkthrough/)).toBe("#enquiry");
    expect(hrefOf(/Open Help in the app/)).toBe("https://app.fowlex.com/help");
    expect(
      screen
        .getAllByRole("listitem")
        .filter((li) => li.closest("ol"))
        .map((li) => li.textContent),
    ).toEqual([
      "You send this. It takes a minute.",
      "We call or WhatsApp you the same working day, at a time that suits the farm.",
      "We set up your first farm together, with your own houses, batches and prices, so you start on real numbers.",
    ]);
    // The phone while the console's lines load.
    expect(hrefOf(/^Call/)).toBe("tel:+2348101584839");
  });

  it("lists WhatsApp and email as set in the console, the phone always, read as people read them", async () => {
    contacts.whatsapp = "2348101584839";
    contacts.email = "support@fowlex.com";
    render(await DirectLines());
    expect(hrefOf(/^WhatsApp/)).toBe("https://wa.me/2348101584839?text=Hello%20Fowlex%2C%20I%20have%20a%20question.");
    expect(screen.getByRole("link", { name: /^WhatsApp/ }).textContent).toBe("WhatsApp +234 810 158 4839");
    expect(hrefOf(/^Call/)).toBe("tel:+2348101584839");
    expect(hrefOf("support@fowlex.com")).toBe("mailto:support@fowlex.com");
    expect(screen.getByText(/Fowlex Farms Ltd, RC 10042758/)).toBeTruthy();
    cleanup();
    contacts.whatsapp = "";
    contacts.email = "";
    render(await DirectLines());
    expect(screen.queryByRole("link", { name: /^WhatsApp/ })).toBeNull();
    expect(hrefOf(/^Call/)).toBe("tel:+2348101584839");
  });
});

describe("the about page", () => {
  it("tells the story, what we believe and never do, and who the company is", () => {
    vi.stubEnv("APP_URL", "https://app.fowlex.com");
    render(<AboutPage />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("We built the record book we couldn't find");
    expect(screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)).toEqual([
      "Why we built it",
      "What we believe",
      "What we'll never do",
      "A farm, and a company you can hold to its word",
    ]);
    // Its one figure from outside, with where it came from.
    expect(hrefOf("Nairametrics")).toMatch(/^https:\/\/nairametrics\.com\/2024\/01\/26\//);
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
