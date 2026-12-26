import type { GuideInput } from "../catalog";

export const followABatch: GuideInput = {
  slug: "follow-a-batch",
  title: "See how a batch is doing",
  summary: "Each batch's birds, age, deaths, feed, health and costs, from the Batches page.",
  category: "getting-started",
  body: `[Batches](/batches) shows every group of chicks on the farm, youngest first, with how many birds are left.

![The Batches page, with two broiler batches in House 1 and House 2](/help/shots/batches.webp)

1. Open [Batches](/batches). Use **Show** to switch between **In the houses** and **Closed**.
2. Tap a batch to open it. The top shows **Live birds**, **Age** and **Mortality**.
3. Use the tabs along the top to see more (listed below).
4. Tap **Houses** to see how full each house is, or **How they're doing** to compare batches side by side.

## The tabs on a batch

- **Overview**: growth against the standard, feed per bird and FCR, and how close it is to its target. When your farm counts its feed, the feed comes from the store counts ("Feed from counts, last on 22 Dec"); since the last count it's **about** what birds of that age eat, until the next count.
- **Daily logs**: every day logged.
- **Health**: vaccines, drugs and vet visits.
- **Costs** and **Sales**: what it cost and what it sold for (if your role can see money). Feed and shavings shared from the counts say so under **Stock used**.

Owners and managers can tap the **…** button on a batch for **Edit batch** or **Start selling**.

## Closing a batch

When the birds are all gone, tap **Close batch**. It asks one thing: the day the house was emptied (**Today**, **Yesterday** or **Another day**). Then it says where every bird went, and you tap **Close batch**. The house starts its rest and the batch's logs lock.

If some birds aren't accounted for yet, it says how many and offers **Log the missing birds** first.

> **Tip:** Searching? Type a batch code, house or breed in **Search batches**.`,
  keywords: ["batch", "birds", "flock", "chicks", "mortality", "age", "fcr", "growth", "house", "broilers"],
  pages: ["/batches", "sheet:close-batch"],
  roles: [],
  order: 3,
};
