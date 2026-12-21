import { readFile } from "node:fs/promises";
import { afterEach, describe, expect, it, vi } from "vitest";

import { COMPANY, phoneForPeople, whatsappLink } from "./company";
import { legalDoc, versionDate } from "./legal";
import { appUrl, signUpUrl } from "./links";
import { PRIVACY_VERSION, TERMS_VERSION } from "@/lib/legal";

vi.mock("node:fs/promises", async (original) => {
  const actual = await original<typeof import("node:fs/promises")>();
  return { ...actual, readFile: vi.fn(actual.readFile) };
});

afterEach(() => vi.unstubAllEnvs());

describe("the site's way into the app", () => {
  it("leads to the app this deploy points at, else app.fowlex.com", () => {
    vi.stubEnv("APP_URL", "https://dev.fowlex.com/");
    expect(appUrl("/auth/login")).toBe("https://dev.fowlex.com/auth/login");
    expect(appUrl()).toBe("https://dev.fowlex.com/");
    vi.stubEnv("APP_URL", undefined);
    expect(appUrl("/auth/login")).toBe("https://app.fowlex.com/auth/login");
  });

  it("opens sign-up with the plan and interval chosen, or lets sign-up pick the plan", () => {
    vi.stubEnv("APP_URL", undefined);
    expect(signUpUrl({ plan: "growth", interval: "yearly" })).toBe(
      "https://app.fowlex.com/auth/signup?plan=growth&interval=yearly",
    );
    expect(signUpUrl()).toBe("https://app.fowlex.com/auth/signup");
  });
});

describe("who sells Fowlex", () => {
  it("is Fowlex Farms Ltd, with its CAC number and phone", () => {
    expect(COMPANY).toEqual({ name: "Fowlex Farms Ltd", rcNumber: "10042758", phone: "+2348101584839" });
    expect(phoneForPeople(COMPANY.phone)).toBe("+234 810 158 4839");
    // However it was typed, a Nigerian number reads the same; anything else is shown as it was given.
    expect(phoneForPeople("2348101584839")).toBe("+234 810 158 4839");
    expect(phoneForPeople("0801 234-5678")).toBe("+234 801 234 5678");
    expect(phoneForPeople("12345")).toBe("12345");
  });

  it("opens WhatsApp with the number however it was typed", () => {
    expect(whatsappLink("+234 810 158 4839")).toBe("https://wa.me/2348101584839");
    expect(whatsappLink("08101584839", "Hello Fowlex")).toBe("https://wa.me/2348101584839?text=Hello%20Fowlex");
  });
});

describe("the terms and the privacy policy", () => {
  it("show the very versions sign-up records", async () => {
    const terms = await legalDoc("terms");
    expect(terms.version).toBe(TERMS_VERSION);
    expect(terms.body).toMatch(/^These terms are the agreement/);
    expect(terms.body).toContain("Fowlex Farms Ltd (RC 10042758)");
    const privacy = await legalDoc("privacy");
    expect(privacy.version).toBe(PRIVACY_VERSION);
    expect(privacy.body).toContain("Nigeria Data Protection Act 2023");
  });

  it("refuse to show a document whose version isn't the one people agree to", async () => {
    vi.mocked(readFile).mockResolvedValueOnce("Version: 2020-01-01\n\nOld terms.");
    await expect(legalDoc("terms")).rejects.toThrow(/version 2020-01-01, but sign-up records/);
    vi.mocked(readFile).mockResolvedValueOnce("No version line\n\nTerms.");
    await expect(legalDoc("privacy")).rejects.toThrow(/version unknown/);
  });

  it("date their version as people read it", () => {
    expect(versionDate("2026-12-15")).toBe("15 December 2026");
  });
});
