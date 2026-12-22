// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import SiteHome, { DAY, PAINS, PlansTeaser } from "./page";
import { PAYROLL } from "@/lib/site/kit-data";
import type { PublicPlan } from "@/lib/plans/service";

vi.mock("next/server", () => ({ connection: async () => {} }));
const data = vi.hoisted(() => ({ plans: [] as unknown[], vat: { vatOn: true, vatRate: 7.5 } }));
vi.mock("@/lib/site/pricing", () => ({ pricingPlans: async () => data }));

describe("the site's home", () => {
  afterEach(() => {
    cleanup();
    vi.unstubAllEnvs();
  });

  it("leads with what Fowlex is, on the real product, for farms anywhere", () => {
    render(<SiteHome />);
    // Written for poultry farmers anywhere: no country in the copy.
    expect(document.body.textContent).not.toMatch(/Nigeria|Lagos|naira/i);
    expect(screen.getByRole("heading", { level: 1 }).textContent).toBe("Know where every bird, bag and payment went.");
    // The product itself, drawn: the farm hand's phone and the owner's laptop, named for screen readers.
    expect(screen.getByRole("img", { name: /^The owner's overview on a laptop/ })).toBeTruthy();
    expect(screen.getByRole("img", { name: /^Musa's phone: today's log saved/ })).toBeTruthy();
  });

  it("shows the hero's story finished before any script runs: the log saved and the overview moved by it", async () => {
    const { heroLog, LOG } = await import("@/lib/site/kit-data");
    const h = heroLog();
    render(<SiteHome />);
    const hero = document.getElementById("hero")!;
    expect(hero.getAttribute("aria-labelledby")).toBe("hero-title");
    expect(hero.querySelector('[data-layer="saved"]')!.textContent).toContain(`${LOG.bags} bags of feed`);
    // Every counted figure shows its finished value, which is the log's effect on the batch and the store.
    const shown = [...hero.querySelectorAll<HTMLElement>("[data-stats] [data-tick]")].map((t) => [
      Number(t.dataset.from),
      Number(t.dataset.to),
    ]);
    expect(shown).toEqual([
      [h.alive.before, h.alive.after],
      [h.feedPerBird.before, h.feedPerBird.after],
      [h.bags.before, h.bags.after],
    ]);
    expect(hero.querySelector("[data-toast]")!.textContent).toContain(`${LOG.deaths} died, ${LOG.bags} bags`);
  });

  it("names the farmer's own problems, each with what Fowlex changes", () => {
    render(<SiteHome />);
    const pains = screen
      .getByRole("heading", { name: "You know what you spent. Do you know what you made?" })
      .closest("section")!;
    const items = within(pains).getAllByRole("listitem");
    expect(items).toHaveLength(PAINS.length);
    expect(items[0].textContent).toBe(`“${PAINS[0].pain}”${PAINS[0].fix}`);
    // Finished before any script: each problem struck through, its answer ticked.
    for (const item of items) {
      expect(item.querySelector(".s-strike path")).toBeTruthy();
      expect(item.querySelector(".s-pain-tick")).toBeTruthy();
    }
    expect(
      screen.getByRole("heading", { name: "Your farm is your livelihood. Run it on numbers you can trust." }),
    ).toBeTruthy();
  });

  it("tours every job with tabs that work without script, each leading to its page", () => {
    render(<SiteHome />);
    const tour = screen.getByRole("heading", { name: "Everything the farm does, in one place" }).closest("section")!;
    const tabs = within(tour).getAllByRole("radio") as HTMLInputElement[];
    expect(tabs.map((t) => t.value)).toEqual([
      "broilers",
      "stock-feed",
      "sales-invoices",
      "payments-wallet",
      "reports",
      "staff-payroll",
    ]);
    expect(tabs[0].checked).toBe(true);
    fireEvent.click(within(tour).getByLabelText("Reports and finance"));
    expect(tabs[4].checked).toBe(true);
    expect(
      within(tour)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(tabs.map((t) => `/features/${t.value}`));
    // Each job shows Fowlex's own screen, drawn: Sell now with its invoice, the pay run with its total.
    const panel = (slug: string) => tour.querySelector(`[data-tab="${slug}"]`)!;
    expect(screen.getByRole("img", { name: /^Sell now on a phone/ })).toBeTruthy();
    expect(panel("sales-invoices").textContent).toContain("INV-2026-0142");
    expect(panel("staff-payroll").textContent).toContain(`Pay ${PAYROLL.people.length} people`);
    expect(panel("payments-wallet").textContent).toContain("In the wallet");
  });

  it("walks a day on the farm in order, each hour its person on their own phone, finished before any script", () => {
    render(<SiteHome />);
    const day = screen.getByRole("heading", { name: "A day on the farm, kept for you" }).closest("section")!;
    expect(day.id).toBe("day");
    expect(Array.from(day.querySelectorAll("time")).map((t) => t.textContent)).toEqual([
      "6:30",
      "11:00",
      "15:00",
      "20:00",
    ]);
    // Each hour's phone is a picture named by what it shows, and whose it is.
    expect(
      within(day)
        .getAllByRole("img")
        .map((i) => i.getAttribute("aria-label")),
    ).toEqual(DAY.map((d) => d.label));
    expect([...day.querySelectorAll("[data-who]")].map((w) => w.textContent)).toEqual(
      DAY.map((d) => `${d.who.name[0]}${d.who.name}, ${d.who.role}`),
    );
    // The sky: the sun's path with a mark for each hour, the sun set at its end.
    expect(day.querySelectorAll(".d-mark")).toHaveLength(DAY.length);
    expect(day.querySelector("[data-arc]")).toBeTruthy();
    expect(day.querySelector("[data-sun]")).toBeTruthy();
  });

  it("follows one sale into everything it records, and the wallet through its day, finished before any script", async () => {
    const { BIG_SALE, PAYMENT, PAYOUT, WALLET_DAY } = await import("@/lib/site/kit-data");
    const { formatTick } = await import("@/lib/site/motion");
    render(<SiteHome />);
    const chain = screen.getByRole("heading", { name: "Do it once. Fowlex records the rest." }).closest("section")!;
    const cards = [...chain.querySelectorAll("[data-dest]")];
    expect(cards.map((c) => c.querySelector(".c-what")!.textContent)).toEqual([
      "The flock goes down by 200.",
      "The invoice is made and sent.",
      "The payment lands in your wallet.",
      "This month's profit is up to date.",
    ]);
    expect(cards.map((c) => c.querySelector("[data-tick]")!.textContent)).toEqual([
      formatTick(BIG_SALE.alive.after),
      formatTick(BIG_SALE.totalKobo, "naira"),
      formatTick(BIG_SALE.payment.net, "naira"),
      formatTick(BIG_SALE.income.after, "naira"),
    ]);
    expect(chain.querySelectorAll("[data-branch]")).toHaveLength(4);
    const wallet = screen.getByRole("img", { name: /^The wallet: Harbour Grill's payment lands/ });
    expect(wallet.querySelector("[data-balance]")!.textContent).toBe(formatTick(WALLET_DAY.end, "naira"));
    for (const l of [...PAYMENT.lines, ...PAYOUT.lines])
      expect(wallet.textContent).toContain(`${l.label}: ${formatTick(l.amount, "naira")}`);
  });

  it("leads into the app's sign-up, the features, the prices and the security page", () => {
    vi.stubEnv("APP_URL", "https://dev.fowlex.com/");
    render(<SiteHome />);
    const starts = screen.getAllByRole("link", { name: "Start free" });
    expect(starts).toHaveLength(2);
    for (const link of starts) expect(link.getAttribute("href")).toBe("https://dev.fowlex.com/auth/signup");
    expect(screen.getByRole("link", { name: "See what it does" }).getAttribute("href")).toBe("/features");
    expect(screen.getByRole("link", { name: /How we keep it safe/ }).getAttribute("href")).toBe("/security");
    const farms = screen.getByRole("heading", { name: "Made for the farm you run" }).closest("section")!;
    expect(
      within(farms)
        .getAllByRole("link")
        .map((a) => a.getAttribute("href")),
    ).toEqual(["/features/broilers", "/features/layers", "/features/hatchery", "/features/reports"]);
  });
});

describe("the home's plans in brief", () => {
  afterEach(cleanup);

  it("shows each public plan's price monthly or yearly, before VAT, leading to sign-up and the full prices", async () => {
    data.plans = [
      {
        key: "starter",
        name: "Starter",
        description: "One farm.",
        monthlyKobo: 2_500_000,
        yearlyKobo: 25_000_000,
        yearlySavingPercent: 17,
        farmsIncluded: 1,
        extraFarmKobo: null,
        limits: { farms: 1, team: 5, houses: 10, active_batches: 10 },
        features: ["broilers"],
        isDefault: true,
        trial: { days: 14, cardNeeded: false },
      },
    ] as PublicPlan[];
    render((await PlansTeaser())!);
    expect(screen.getByText("₦25,000")).toBeTruthy();
    // The switch is two radios (no script needed); the yearly price and its link are there to show.
    expect((screen.getByLabelText("Monthly") as HTMLInputElement).checked).toBe(true);
    fireEvent.click(screen.getByLabelText(/^Yearly/));
    expect((screen.getByLabelText(/^Yearly/) as HTMLInputElement).checked).toBe(true);
    expect(screen.getByText("₦250,000")).toBeTruthy();
    expect(
      screen.getAllByRole("link", { name: /Start my 14-day free trial/ }).map((a) => a.getAttribute("href")),
    ).toEqual([expect.stringContaining("interval=monthly"), expect.stringContaining("interval=yearly")]);
    expect(screen.getByText("Before VAT at 7.5%. Monthly or yearly, and yearly costs less.")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Compare plans/ }).getAttribute("href")).toBe("/pricing");
    data.plans = [];
    expect(await PlansTeaser()).toBeNull();
  });
});
