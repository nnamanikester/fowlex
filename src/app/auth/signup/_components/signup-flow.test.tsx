// @vitest-environment jsdom
import * as React from "react";
import { act, cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { SignupFlow } from "./signup-flow";
import type { SignupView } from "@/lib/onboarding/signup";
import { CORE_FEATURES } from "@/lib/plans/features";
import type { PublicPlan } from "@/lib/plans/service";

const replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace, refresh: vi.fn(), push: vi.fn() }) }));
vi.mock("next/image", () => ({ default: (p: { alt: string }) => <span>{p.alt}</span> }));

type Call = { url: string; method: string; body: unknown };
let calls: Call[] = [];
/** Answers each request with what `reply` says for its path (200 with `{}` when it says nothing). */
function serve(
  reply: (url: string, body: unknown) => { status?: number; body?: unknown } | undefined = () => undefined,
) {
  calls = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : undefined;
      calls.push({ url, method: init?.method ?? "GET", body });
      const r = reply(url, body) ?? {};
      return new Response(JSON.stringify(r.body ?? {}), { status: r.status ?? 200 });
    }),
  );
}

const VIEW: SignupView = {
  name: "Ada Obi",
  phone: "+2348031234567",
  email: "ada@gmail.com",
  emailConfirmed: false,
  answers: { businessName: "", keeps: [], farms: null, plan: "growth", interval: "monthly" },
  step: "code",
  businessMade: false,
};

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  replace.mockReset();
});

const next = (name = /^(Continue|Start)$/) => fireEvent.click(screen.getByRole("button", { name }));
const heading = () => screen.getByRole("heading", { level: 1 }).textContent;

describe("signing up", () => {
  it("asks one thing a screen, checks it in words, and makes the account with the plan the link chose", async () => {
    serve((url) => (url === "/api/auth/signup" ? { status: 201, body: { ...VIEW } } : undefined));
    render(<SignupFlow view={null} plan="growth" interval="yearly" source={{ utm_source: "whatsapp" }} />);
    expect(heading()).toBe("Let's set up your farm business");
    next();
    expect(heading()).toBe("What's your name?");
    // Nothing typed: it says what to do, and stays.
    next();
    expect(screen.getByText("Enter your full name, like Ada Obi.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Ada Obi" } });
    next();
    expect(heading()).toBe("What's your phone number, Ada?");
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "0803 123" } });
    next();
    expect(screen.getByText(/Enter a phone number with 11 digits/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "0803 123 4567" } });
    next();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: " ada@gmail.com " } });
    next();
    await waitFor(() => expect(heading()).toBe("Make a password"));
    expect(calls).toEqual([{ url: "/api/auth/signup/email", method: "POST", body: { email: "ada@gmail.com" } }]);
    // Back keeps what was typed.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    expect((screen.getByLabelText("Email") as HTMLInputElement).value).toBe("ada@gmail.com");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await waitFor(() => expect(heading()).toBe("Make a password"));

    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "short" } });
    next(/Create my account/);
    expect(screen.getByText("Use at least 8 characters.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Password"), { target: { value: "sunrise-poultry-1" } });
    next(/Create my account/);
    expect(screen.getByText("Tick the box to agree, then carry on.")).toBeTruthy();
    fireEvent.click(screen.getByRole("checkbox"));
    next(/Create my account/);
    await waitFor(() => expect(heading()).toBe("Check your email"));
    expect(calls.at(-1)).toEqual({
      url: "/api/auth/signup",
      method: "POST",
      body: {
        name: "Ada Obi",
        phone: "0803 123 4567",
        email: "ada@gmail.com",
        password: "sunrise-poultry-1",
        terms: true,
        plan: "growth",
        interval: "yearly",
        source: { utm_source: "whatsapp" },
      },
    });
    // The account exists: there's no going back to its screens.
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    // And the phone forgets what it kept.
    expect(localStorage.getItem("fowlex.signup")).toBeNull();
  });

  it("says when the email already has an account, with the way to sign in", async () => {
    serve(() => ({
      status: 409,
      body: {
        error: {
          code: "email_taken",
          field: "email",
          message: "There's already a Fowlex account with this email. Sign in instead.",
        },
      },
    }));
    render(<SignupFlow view={null} />);
    next();
    fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Ada Obi" } });
    next();
    fireEvent.change(screen.getByLabelText("Phone number"), { target: { value: "08031234567" } });
    next();
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada@gmail.com" } });
    next();
    expect(await screen.findByRole("link", { name: "Go to sign in" })).toHaveProperty(
      "href",
      expect.stringContaining("/auth/login?email=ada%40gmail.com"),
    );
  });

  it("picks up what was typed on this phone after a reload", () => {
    serve();
    localStorage.setItem(
      "fowlex.signup",
      JSON.stringify({ name: "Ada Obi", phone: "0803", email: "", screen: "phone" }),
    );
    render(<SignupFlow view={null} />);
    expect(heading()).toBe("What's your phone number, Ada?");
    expect((screen.getByLabelText("Phone number") as HTMLInputElement).value).toBe("0803");
  });

  it("confirms the code as soon as six digits are in, sends again after the wait, or leaves it for later", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serve((url) =>
      url === "/api/auth/signup/confirm"
        ? { status: 400, body: { error: { code: "wrong_code", field: "code", message: "That code isn't right." } } }
        : url === "/api/auth/signup"
          ? { body: { ...VIEW, step: "business" } }
          : undefined,
    );
    render(<SignupFlow view={VIEW} />);
    expect(heading()).toBe("Check your email");
    expect(screen.getByText("ada@gmail.com")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("The 6-digit code"), { target: { value: "12 34 56" } });
    expect(await screen.findByText("That code isn't right.")).toBeTruthy();
    expect(calls).toContainEqual({ url: "/api/auth/signup/confirm", method: "POST", body: { code: "123456" } });

    // Back another day: a new code can go at once, then not again for 30 seconds.
    fireEvent.click(screen.getByRole("button", { name: "Send the code again" }));
    await waitFor(() => expect(calls.some((c) => c.url === "/api/auth/signup/code")).toBe(true));
    const again = await screen.findByRole("button", { name: /Send again in/ });
    expect((again as HTMLButtonElement).disabled).toBe(true);
    for (let s = 0; s < 31; s++)
      await act(async () => {
        vi.advanceTimersByTime(1_000);
      });
    expect(screen.getByRole("button", { name: "Send the code again" })).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Do this later" }));
    expect(heading()).toBe("What's your business called?");
    expect(calls.at(-1)).toEqual({ url: "/api/auth/signup", method: "PATCH", body: { step: "business" } });
  });

  it("fixes a wrong email and sends the code there", async () => {
    serve((url) => (url === "/api/auth/signup/change-email" ? { body: { sentTo: "ada.obi@gmail.com" } } : undefined));
    render(<SignupFlow view={VIEW} />);
    fireEvent.click(screen.getByRole("button", { name: "Wrong email?" }));
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "ada.obi@gmail.com" } });
    fireEvent.click(screen.getByRole("button", { name: "Send the code" }));
    expect(await screen.findByText("ada.obi@gmail.com")).toBeTruthy();
    expect(calls).toEqual([
      { url: "/api/auth/signup/change-email", method: "POST", body: { email: "ada.obi@gmail.com" } },
    ]);
  });

  it("names the business, says what it keeps and how many farms, then makes it and opens it", async () => {
    serve((url, body) =>
      url === "/api/auth/signup/business"
        ? { status: 201, body: { home: "/" } }
        : url === "/api/auth/signup"
          ? { body: { ...VIEW, emailConfirmed: true, ...(body as object) } }
          : undefined,
    );
    render(<SignupFlow view={{ ...VIEW, emailConfirmed: true, step: "business" }} />);
    // A confirmed email: nothing to go back to.
    expect(screen.queryByRole("button", { name: "Back" })).toBeNull();
    fireEvent.change(screen.getByLabelText("Business name"), { target: { value: "Sunrise Poultry" } });
    next();
    await waitFor(() => expect(heading()).toBe("What do you keep?"));
    next();
    expect(screen.getByText("Choose at least one.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Layers/ }));
    fireEvent.click(screen.getByRole("button", { name: /Broilers/ }));
    expect(screen.getByRole("button", { name: /Broilers/ }).getAttribute("aria-pressed")).toBe("true");
    next();
    await waitFor(() => expect(heading()).toBe("How many farms do you run?"));
    next();
    expect(screen.getByText("Choose one.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Two farms/ }));
    next();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["PATCH", "/api/auth/signup", { businessName: "Sunrise Poultry", step: "keeps" }],
      ["PATCH", "/api/auth/signup", { keeps: ["broilers", "layers"], step: "farms" }],
      ["PATCH", "/api/auth/signup", { farms: "2" }],
      ["POST", "/api/auth/signup/business", undefined],
    ]);
  });
});

const N = (naira: number) => naira * 100;
const PLAN = (key: string, monthly: number, extra: Partial<PublicPlan> = {}): PublicPlan => ({
  key,
  name: key[0].toUpperCase() + key.slice(1),
  description: "",
  monthlyKobo: N(monthly),
  yearlyKobo: N(monthly * 10),
  yearlySavingPercent: 17,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { farms: 1, team: 5, houses: 4, active_batches: 4 },
  features: [...CORE_FEATURES],
  isDefault: false,
  trial: { days: 14, cardNeeded: false },
  ...extra,
});
const STARTER = PLAN("starter", 25_000);
const GROWTH = PLAN("growth", 60_000, {
  features: [...CORE_FEATURES, "layers", "online_payments"],
  limits: { farms: 3, team: 10, houses: 20, active_batches: 20 },
});
const VAT = { vatOn: true, vatRate: 7.5 };
const AT_PLAN: SignupView = {
  ...VIEW,
  emailConfirmed: true,
  step: "plan",
  answers: {
    businessName: "Sunrise Poultry",
    keeps: ["broilers", "layers"],
    farms: "1",
    plan: null,
    interval: "monthly",
  },
};

describe("choosing a plan", () => {
  it("offers the plans with the one that fits first, marked and chosen, and starts its free trial", async () => {
    serve((url) => (url === "/api/auth/signup/business" ? { status: 201, body: { home: "/" } } : undefined));
    render(<SignupFlow view={AT_PLAN} plans={[STARTER, GROWTH]} vat={VAT} />);
    expect(heading()).toBe("Choose your plan");
    // Layers need Growth: it's first, marked, and chosen.
    const cards = within(screen.getByRole("radiogroup", { name: "Plans" })).getAllByRole("radio");
    expect(cards[0].textContent).toContain("Best for you");
    expect(cards[0].getAttribute("aria-checked")).toBe("true");
    expect(screen.getByText("Has everything for your layers.")).toBeTruthy();
    // Yearly shows the year's price.
    fireEvent.click(screen.getByRole("radio", { name: "Yearly, save 17%" }));
    expect(screen.getByText("₦600,000")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start my 14-day free trial" }));
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
    expect(calls.map((c) => [c.method, c.url, c.body])).toEqual([
      ["PATCH", "/api/auth/signup", { plan: "growth", interval: "yearly" }],
      ["POST", "/api/auth/signup/business", undefined],
    ]);
  });

  it("shows Pay instead of Start free trial when a plan's trial is off, and goes to Paystack for it", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    serve((url) =>
      url === "/api/auth/signup/business"
        ? { status: 201, body: { home: "/" } }
        : url === "/api/billing/checkout"
          ? { body: { url: "https://checkout.paystack.com/x" } }
          : undefined,
    );
    render(
      <SignupFlow
        view={{ ...AT_PLAN, answers: { ...AT_PLAN.answers, keeps: ["broilers"], plan: "starter" } }}
        plans={[{ ...STARTER, trial: null }, GROWTH]}
        vat={VAT}
      />,
    );
    expect(screen.queryByRole("button", { name: /free trial/ })).toBeNull();
    expect(screen.getByText("Pay to start: no free trial")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Pay ₦26,875" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/x"));
    expect(calls.at(-1)).toEqual({
      url: "/api/billing/checkout",
      method: "POST",
      body: { plan: "starter", interval: "monthly", farms: 1, returnTo: "/" },
    });
  });

  it("checks the card first for a trial that needs one", async () => {
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, assign });
    serve((url) =>
      url === "/api/auth/signup/business"
        ? { status: 201, body: { home: "/" } }
        : url === "/api/billing/card"
          ? { body: { url: "https://checkout.paystack.com/card" } }
          : undefined,
    );
    render(
      <SignupFlow
        view={{ ...AT_PLAN, answers: { ...AT_PLAN.answers, plan: "growth" } }}
        plans={[STARTER, { ...GROWTH, trial: { days: 7, cardNeeded: true } }]}
        vat={VAT}
      />,
    );
    expect(screen.getByText(/We check your card with ₦50/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Add my card and start 7 days free" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("https://checkout.paystack.com/card"));
  });

  it("goes from how many farms to the plans, and makes the business at once when there are none", async () => {
    serve((url, body) =>
      url === "/api/auth/signup/business"
        ? { status: 201, body: { home: "/" } }
        : { body: { ...AT_PLAN, ...(body as object) } },
    );
    const { unmount } = render(<SignupFlow view={{ ...AT_PLAN, step: "farms" }} plans={[STARTER, GROWTH]} vat={VAT} />);
    fireEvent.click(screen.getByRole("button", { name: /One farm/ }));
    next();
    await waitFor(() => expect(heading()).toBe("Choose your plan"));
    unmount();
    render(<SignupFlow view={{ ...AT_PLAN, step: "farms" }} />);
    fireEvent.click(screen.getByRole("button", { name: /One farm/ }));
    next();
    await waitFor(() => expect(replace).toHaveBeenCalledWith("/"));
  });
});
