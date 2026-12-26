import type { GuideInput } from "../catalog";

export const planAndBilling: GuideInput = {
  slug: "plan-and-billing",
  title: "Manage your Fowlex plan and billing",
  summary: "See your plan and what you use, change plan, add a card and download your Fowlex invoices.",
  category: "billing",
  body: `Everything about what you pay Fowlex is in one place: Settings, then Billing. Only owners see it.

1. Go to [Settings](/settings) and tap **Billing**, or open [Billing](/settings/billing).
2. **Your subscription** shows your plan, its **Status**, when it renews or the trial ends, and the **Next charge**.
3. Under **Included**, see what your plan includes. The meters show how much of its limits you use: farms, team, houses and batches.
4. To change plan, go to **Plans** and choose **Monthly** or **Yearly** under **How often you pay**. On a plan, tap **Upgrade to …**, **Downgrade** or **Choose …**. Check **Due today** and tap **Confirm the change** (or **Pay ₦…**).
5. Tap **Add a card** so renewals are paid by themselves. Paystack checks it with ₦50 and gives it straight back.
6. **Payments** lists every payment to Fowlex. Download each invoice from there.

A smaller plan starts at your next renewal. A bigger one starts now, and you pay only for the days left.

> **Tip:** If a payment fails, Fowlex tries your card again. Everything you recorded is kept, even if the account becomes read-only.`,
  keywords: [
    "billing",
    "plan",
    "subscription",
    "pay fowlex",
    "card",
    "upgrade",
    "downgrade",
    "trial",
    "invoice",
    "price",
  ],
  pages: ["/settings/billing"],
  roles: ["owner"],
  order: 1,
};
