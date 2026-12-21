// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import PricingPage, { Plans } from "./page";
import type { PublicPlan } from "@/lib/plans/service";

const data = vi.hoisted(() => ({ plans: [] as PublicPlan[], vat: { vatOn: true, vatRate: 7.5 } }));
vi.mock("next/server", () => ({ connection: async () => {} }));
vi.mock("@/lib/site/pricing", () => ({ pricingPlans: async () => data }));

const plan = (
  p: Partial<PublicPlan> & Pick<PublicPlan, "key" | "name" | "monthlyKobo" | "yearlyKobo">,
): PublicPlan => ({
  description: `${p.name}, for farms.`,
  yearlySavingPercent: 17,
  farmsIncluded: 1,
  extraFarmKobo: null,
  limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
  features: ["broilers", "stock", "expenses", "sales", "invoices", "reports"],
  isDefault: false,
  trial: { days: 14, cardNeeded: false },
  ...p,
});
const STARTER = plan({
  key: "starter",
  name: "Starter",
  monthlyKobo: 2_500_000,
  yearlyKobo: 25_000_000,
  isDefault: true,
});
const GROWTH = plan({
  key: "growth",
  name: "Growth",
  monthlyKobo: 6_000_000,
  yearlyKobo: 60_000_000,
  features: [...STARTER.features, "payroll"],
});

const show = async (interval?: string) =>
  render(await Plans({ searchParams: Promise.resolve(interval ? { interval } : {}) } as never));

afterEach(() => {
  cleanup();
  vi.unstubAllEnvs();
});

describe("the pricing page", () => {
  it("prices each plan before VAT, with the total and what it adds, monthly to start", async () => {
    data.plans = [GROWTH, STARTER];
    await show();
    const cards = screen.getAllByRole("listitem").filter((li) => li.classList.contains("s-plan"));
    expect(cards.map((c) => within(c).getByRole("heading").textContent)).toEqual(["Starter", "Growth"]);
    expect(within(cards[0]).getByText("Recommended")).toBeTruthy();
    expect(within(cards[0]).getByText("₦25,000")).toBeTruthy();
    expect(within(cards[0]).getByText("₦26,875 a month with VAT")).toBeTruthy();
    expect(within(cards[1]).getByText("Everything in Starter, plus")).toBeTruthy();
    expect(within(cards[1]).getByText("Payroll")).toBeTruthy();
    expect((screen.getByLabelText("Monthly") as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText(/^Prices are before VAT\. VAT at 7\.5% is added at checkout/)).toBeTruthy();
  });

  it("opens sign-up with the plan and the interval chosen, for both intervals", async () => {
    vi.stubEnv("APP_URL", "https://app.fowlex.com");
    data.plans = [STARTER, GROWTH];
    await show();
    const hrefs = screen
      .getAllByRole("link", { name: "Start my 14-day free trial" })
      .map((a) => a.getAttribute("href"));
    expect(hrefs).toEqual([
      "https://app.fowlex.com/auth/signup?plan=starter&interval=monthly",
      "https://app.fowlex.com/auth/signup?plan=starter&interval=yearly",
      "https://app.fowlex.com/auth/signup?plan=growth&interval=monthly",
      "https://app.fowlex.com/auth/signup?plan=growth&interval=yearly",
    ]);
  });

  it("opens on yearly from the address, with the saving on the switch, and switches with a tap", async () => {
    data.plans = [STARTER];
    await show("yearly");
    const yearly = screen.getByLabelText(/^Yearly/) as HTMLInputElement;
    expect(yearly.checked).toBe(true);
    expect(within(yearly.labels![0]).getByText("2 months free")).toBeTruthy();
    fireEvent.click(screen.getByLabelText("Monthly"));
    expect(yearly.checked).toBe(false);
  });

  it("answers what farmers ask, VAT as Fowlex charges it", async () => {
    data.plans = [STARTER];
    data.vat = { vatOn: false, vatRate: 0 };
    await show();
    const questions = Array.from(document.querySelectorAll("summary")).map((s) => s.textContent);
    expect(questions).toEqual([
      "How does the free trial work?",
      "Is VAT included?",
      "Can I change plan later?",
      "What if I run more farms than a plan includes?",
      "How do my customers pay me?",
      "Can you help me move my records from a notebook or Excel?",
      "Is my money safe in the wallet?",
      "What happens if I stop paying?",
    ]);
    expect(screen.getByText(/There's no VAT to add today/)).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Every plan, side by side" })).toBeTruthy();
    data.vat = { vatOn: true, vatRate: 7.5 };
  });

  it("says prices are being set when the console has no public plans", async () => {
    data.plans = [];
    await show();
    expect(screen.getByText(/Prices are being set/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Talk to us" }).getAttribute("href")).toBe("/contact");
  });

  it("leads with what the page is for", () => {
    render(<PricingPage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("One clear price. Every record.");
  });
});

describe("how the pricing page sells", () => {
  afterEach(cleanup);

  it("says who each plan is for, then takes the risk out of trying", async () => {
    data.plans = [STARTER, GROWTH];
    data.vat = { vatOn: true, vatRate: 7.5 };
    await show();
    expect(screen.getByText("For one farm getting its records in order.")).toBeTruthy();
    expect(screen.getByText("For farms that sell on credit, get paid online and pay a team.")).toBeTruthy();
    const promises = screen.getByRole("heading", { name: "Try it before you trust it" }).closest("section")!;
    expect(
      within(promises)
        .getAllByRole("heading", { level: 3 })
        .map((h) => h.textContent),
    ).toEqual([
      "Try it with your own birds",
      "Leave whenever you like",
      "Your records stay yours",
      "We set it up with you",
    ]);
    expect(within(promises).getByRole("link", { name: "Book a free walkthrough" }).getAttribute("href")).toBe(
      "/contact#enquiry",
    );
  });

  it("sets a month of the cheapest plan beside one bag of feed, with its source, when it really is cheaper", async () => {
    data.plans = [STARTER, GROWTH];
    await show();
    const value = screen.getByRole("heading", { name: "What does not knowing cost?" }).closest("section")!;
    expect(within(value).getByText(/₦27,800 for one bag of feed/)).toBeTruthy();
    expect(within(value).getByText("₦26,875 for a month of Starter.")).toBeTruthy();
    expect(within(value).getByRole("link", { name: "Nairametrics" }).getAttribute("href")).toContain(
      "nairametrics.com/2025/02/09",
    );
    cleanup();
    // A plan dearer than a bag: no comparison it can't win.
    data.plans = [GROWTH];
    await show();
    expect(screen.queryByText(/for a month of Growth/)).toBeNull();
  });

  it("puts every plan side by side, and offers a deal for many farms", async () => {
    data.plans = [GROWTH, STARTER];
    data.vat = { vatOn: false, vatRate: 0 };
    await show();
    const table = screen.getByRole("table");
    expect(
      within(table.querySelector("thead")!)
        .getAllByRole("columnheader")
        .map((h) => h.textContent),
    ).toEqual(["What it includes", "Starter", "Growth"]);
    const payroll = within(table).getByRole("rowheader", { name: "Payroll" }).closest("tr")!;
    expect(within(payroll).getByLabelText("Not in Starter")).toBeTruthy();
    expect(within(payroll).getByLabelText("In Growth")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Talk to us about a deal" }).getAttribute("href")).toBe("/contact#enquiry");
  });
});
