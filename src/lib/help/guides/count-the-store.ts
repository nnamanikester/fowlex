import type { GuideInput } from "../catalog";

export const countTheStore: GuideInput = {
  slug: "count-the-store",
  title: "Count the store",
  summary:
    "Say what's left of the feed, shavings and charcoal, in bags, on one screen. What was used comes off by itself.",
  category: "stock",
  body: `Nobody measures feed or charcoal as they use it. Once a week, say what's left, and what was used comes off the store by itself.

![Count the store, asking how many bags of feed are on the shelf](/help/shots/store-count.webp)

1. Open [Inventory](/inventory) and tap **Count the store**, or go to [Count the store](/inventory/count).
2. Every counted thing is on one screen: feed, wood shavings, charcoal, disinfectant. For each, tap **+** for the full bags, then **+¼**, **+½** or **+¾** for the open bag. Nothing there? Tap **None left**.
3. Skip anything you can't count now: it stays **Not counted**.
4. Check the sentence ("Starter feed: 3 bags left. Charcoal: 1½ bags left.") and tap **Save the count**.

Less than the store showed is what was used: it comes off at once, nobody has to check it. More than the store showed waits for an owner or manager to say where it came from.

## Who used it

Fowlex shares what was used across the batches that had birds since the last count, so each batch's costs and profit include it:

- **Feed** by what each batch's birds eat for their age and number: a week-5 batch takes far more than week-1 chicks.
- **Charcoal** to the batches still brooding (their first three weeks).
- **Shavings, disinfectant and the rest** by the birds in each batch and the days they were there.

Bags the daily log said finished are already off the store and shared, so a count only puts right what wasn't said. While the daily log says bags are finishing, Fowlex doesn't remind you to count. Throw a count away and its shares go with it.

## When more went than the birds could eat

Sharing never hides feed that walked away. When a count says more feed went than the birds could eat (by more than 30% over what birds of their age eat), or charcoal went with no chicks brooding, Fowlex tells the owners and shows it on [Today](/today): "About 4 bags more feed went than the birds could eat this week. Check the store."

The owner opens it under **Check the store** in [Inventory](/inventory?view=stock) and chooses **Share it to the batches anyway**, or **Record the extra as lost** and says what happened. Lost, the batches keep only what their birds could eat. Owners choose how far over is too far at the foot of the count.

A phone reminder asks for the count once a week, on Sunday unless an owner or manager chooses another day at the bottom of the count. It only comes when nobody counted that week.

## Count one item

Open an item in [Inventory](/inventory) and tap **Count stock**. Say how many full bags there are and how full the open one is. If there are fewer than the store showed, they come off as used. If there are more, Fowlex asks where they came from: **Bought, and not recorded** (then what they all cost and whether it's paid) or **Miscounted before**.

## Putting the stock right

When a count found more than the store showed, an owner or manager opens [Inventory](/inventory), where it waits under **Store counts to check**. Tap it to see what differs, then **Put the stock right** or **Throw this count away** (what it already took off goes back). For anything more than the store showed, say where it came from: **Bought, and not recorded** (with what it all cost and how it was paid) or **Miscounted before**. Check the sentence and save.

> **Tip:** No signal in the store? The count is saved on the phone and sends by itself.`,
  keywords: [
    "count",
    "stock take",
    "stocktake",
    "bags",
    "sacks",
    "feed",
    "store",
    "shelves",
    "check",
    "missing",
    "left",
    "charcoal",
    "shavings",
    "reminder",
  ],
  pages: ["/inventory/count", "sheet:stock-count", "sheet:count-check"],
  roles: ["owner", "manager", "staff"],
  order: 2,
};
