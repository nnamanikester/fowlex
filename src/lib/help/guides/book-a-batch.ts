import type { GuideInput } from "../catalog";

export const bookABatch: GuideInput = {
  slug: "book-a-batch",
  title: "Book a new batch of chicks",
  summary: "Book chicks from the hatchery, then put them in a house when you pick them up.",
  category: "getting-started",
  body: `A batch is one group of chicks, from booking them to selling the birds. Fowlex asks one question at a time, and starts from your last batch, so a batch like the last one takes a few taps.

1. Open [Batches](/batches) and tap **Book chicks**.
2. Choose the house they'll go into. Only empty houses show; tap **Show the houses with birds in them** if they'll share one. A new house? Tap **Add a new house** at the end: its name and how many birds it holds, and the booking carries on. With no signal, the house and the chicks are kept on the phone and send by themselves, the house first. If that name is taken, **Not sent** at the top says so: change the name, or use the house already there.
3. Say how many chicks you're booking. It starts at last time's number: tap **+** or **−**, or type it, then **Next**.
4. **Same as last time?** Tap **Yes** to buy from the same hatchery at the same price, or **No** to choose another hatchery and type the price for one chick.
5. Choose when you'll pick them up: **Tomorrow**, **In 2 days**, **In 3 days** or **Another day**.
6. Say how they're paid for: **Paid by transfer**, **Paid in cash**, **Paid by POS**, **Still owed**, or **Pay now with Paystack** when it's offered.
7. Read the sentence, and tap **Book chicks**.

![Book chicks asking “Same as last time?”, with last time's hatchery and price](/help/shots/book-chicks.webp)

What you paid is saved under Expenses as the batch's chicks. Your first batch also asks what the chicks are for (broilers or layers) and the breed.

## When the chicks arrive

1. On [Batches](/batches), find the booked batch and tap **Chicks picked up**.
2. Say how many came. Fewer than you paid for shows as the hatchery owing you the rest.
3. Choose the day they went in, then tap **Put … in**.

Dead on arrival, free extras and a different house are under **More detail** before you save.

## Chicks already on the farm

Tap **Chicks already here** instead (or **Chicks go in** on the [Daily log](/log) when there are no birds to log yet). It asks the same questions without the pick-up day. Under **More detail** you can change the breed, the targets, the day they arrived, dead on arrival and free extras. A layer flock kept with cocks for hatching uses **Use the full form** there.`,
  keywords: ["chicks", "doc", "day old", "birds", "flock", "batch", "hatchery", "placement", "book", "new batch"],
  pages: ["sheet:book-batch", "sheet:chicks-in", "sheet:pick-up"],
  roles: ["owner", "manager"],
  order: 2,
  popular: true,
};
