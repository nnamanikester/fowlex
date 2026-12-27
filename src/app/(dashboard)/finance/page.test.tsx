import { beforeEach, describe, expect, it, vi } from "vitest";

import FinancePage from "./page";
import { streamPage } from "@/test/stream";

const user = { role: "owner", businessId: "b1", farmId: "f1", allFarms: false };
vi.mock("@/lib/auth/current-user", () => ({ requireUser: async () => user }));
vi.mock("@/components/help/help-link", () => ({ HelpLink: () => null }));
vi.mock("@/lib/page-data", () => ({
  requestToday: async () => "2026-12-21",
  loadEntitlements: async () => ({ features: ["online_payments"], paused: [] }),
}));
vi.mock("@/lib/plans/entitlements", () => ({ allows: () => true }));
vi.mock("@/lib/farms/service", () => ({ moneyScopeOf: async () => ({ businessId: "b1", farmId: null }) }));
vi.mock("@/lib/finance/analytics", () => ({ financeAnalytics: async () => ({ period: {} }) }));
vi.mock("@/lib/reports/build", () => ({ reportFarm: async () => "Green Acres" }));
const settle = vi.hoisted(() => vi.fn());
vi.mock("@/lib/wallets/jobs", () => ({ settleWallets: settle }));
const summary = vi.hoisted(() => vi.fn());
vi.mock("@/lib/wallets/service", () => ({ walletSummary: summary }));
// Each part's drawing is tested on its own; here, only what shows when.
vi.mock("./_components/finance-board", () => ({ FinanceBoard: () => <p>Profit and loss</p> }));
vi.mock("@/components/wallet/wallet-panel", () => ({ WalletPanel: () => <p>The wallet card</p> }));
vi.mock("@/components/wallet/wallet-promo", () => ({ WalletPromo: () => <p>Wallet promo</p> }));

beforeEach(() => {
  settle.mockImplementation(async () => undefined);
  summary.mockImplementation(async () => ({ balance: 0 }));
});

describe("Finance, part by part (17.8)", () => {
  it("draws profit and loss and the wallet card, each in its own place", async () => {
    settle.mockImplementation(() => new Promise((resolve) => setTimeout(resolve, 30)));
    const { html } = await streamPage(<FinancePage searchParams={Promise.resolve({})} params={Promise.resolve({})} />);
    expect(html).toContain("Profit and loss");
    expect(html).toContain("The wallet card");
    // Each in its own boundary: the board never waits on the wallet's check with Paystack.
    expect(html.match(/<!--\$/g)!.length).toBeGreaterThanOrEqual(3);
  });

  it("keeps profit and loss when the wallet fails", async () => {
    summary.mockImplementation(async () => {
      throw new Error("away");
    });
    const { html, errors } = await streamPage(
      <FinancePage searchParams={Promise.resolve({})} params={Promise.resolve({})} />,
    );
    expect(html).toContain("Profit and loss");
    expect(html).not.toContain("The wallet card");
    expect(errors).toHaveLength(1);
  });
});
