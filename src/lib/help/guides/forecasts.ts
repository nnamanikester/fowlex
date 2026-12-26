import type { GuideInput } from "../catalog";

export const forecasts: GuideInput = {
  slug: "forecasts",
  title: "See what the coming months may bring",
  summary: "What the farm is likely to earn, from the batches growing now and the trend so far.",
  category: "reports",
  body: `[Forecasts](/forecasts) looks ahead: what the growing batches should sell for, and where income and profit are heading.

1. Open [Forecasts](/forecasts).
2. The top cards show **Income, next 3 months**, **Profit, next 3 months**, **Paid back** (when everything spent is earned back) and **Growing batches**.
3. **Profit added up** shows each month's profit added to the ones before, so far and ahead.
4. **Batches heading to sale** shows each growing batch, when it sells and what it should bring in.
5. **How the forecast did** checks each month's forecast against what really happened.
6. Tap **What if…** to try a plan before you commit, like a bigger batch or a higher feed price.

The forecast starts after your first whole month. Until there are six months behind it, it's marked **Low confidence**: a rough guide.

> **Tip:** Add your prices on [Sales](/sales) so Fowlex can work out what your growing batches will sell for.`,
  keywords: [
    "forecast",
    "prediction",
    "future",
    "projection",
    "what if",
    "plan",
    "profit",
    "income",
    "trend",
    "break even",
  ],
  pages: ["/forecasts"],
  roles: ["owner", "manager", "finance"],
  order: 3,
};
