import type { GuideInput } from "../catalog";

export const recordAnExpense: GuideInput = {
  slug: "record-an-expense",
  title: "Record money you spend",
  summary: "Record stock you buy and every other cost, paid or owed, with a receipt if you have one.",
  category: "reports",
  body: `Every naira the farm spends goes in [Expenses](/expenses): feed, drugs, fuel, transport, repairs. Then your profit is right.

![The Spend money sheet with what kind of spending, amount and how it's paid](/help/shots/spend-money.webp)

1. Open [Expenses](/expenses) and tap **Spend money**.
2. Under **What kind of spending**, choose **Buy stock** (it goes into the store) or **Other expense**.
3. For stock, add each item, **How many** and the price. For anything else, tap a category under **What for**, then enter the **Amount** and **For** (like Feed from Ibadan).
4. Choose who was paid, and a batch under **For batch** if it's for one batch only.
5. Under **How is it paid?**, choose **Already paid** (cash, your own transfer or POS), **Pay later** or **Pay now with Paystack**.
6. Add a photo of the **Receipt** if you have one. Tap **Save**.

Tick **Repeats every month** for rent or salaries that come every month.

You don't have to go to Expenses first. On a batch's **Costs**, tap **Record an expense**: it's for that batch already. Or search for **Record an expense** from any page. Either way you're back where you were once it's saved.

## Approvals

Expenses above your approval limit wait under **Waiting for your approval** until an owner taps **Approve**.

> **Tip:** **Categories and budgets** lets you set a monthly budget for each category and see how you're doing against it.`,
  keywords: ["expense", "spend", "cost", "receipt", "money", "cash", "transfer", "pos", "fuel", "transport"],
  pages: ["/expenses", "sheet:expense"],
  roles: ["owner", "manager", "finance"],
  order: 1,
};
