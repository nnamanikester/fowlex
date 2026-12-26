import type { GuideInput } from "../catalog";

export const sellNow: GuideInput = {
  slug: "sell-now",
  title: "Sell birds on the spot with Sell now",
  summary: "Someone buying at the farm gate? Sell to anyone in a few taps: cash, transfer or pay later.",
  category: "selling",
  body: `Sell now is for walk-in buyers. No customer details are needed: it asks one question at a time.

![Sell now's last step: one sentence saying how many birds were sold, to whom, for how much and how they paid](/help/shots/sell-now.webp)

1. Open [Sales](/sales) and tap **Sell now**.
2. If you have birds, eggs or chicks to sell, choose **What are they buying?**
3. Choose **How many** (or tap a quick amount), then **Next**.
4. Choose **Who is buying?**: **Someone walking in**, or one of your customers. The one you sold to last is marked **Usually this**. A regular buyer who isn't saved yet? Tap **Add a new customer** at the end of the list: Fowlex asks their name and phone, then carries on with the sale.
5. The price comes from their contract or your price list. You're only asked when there's a choice to make. Priced by the kg? Type their weight if you weighed them.
6. Choose how they pay (see below), check the sentence, and tap **Save**.

**More detail** under the sentence has the batch, the price, their name or phone, a delivery charge, a discount and a note.

The birds come off the batch and the sale is recorded with its invoice.

## How they pay

- **Cash now**: marked paid at once.
- **Transfer now**: Fowlex gives an account for this sale. Show them the screen or send the details. It's marked paid when the money lands.
- **They'll pay later**: the invoice waits until they pay.

> **Tip:** Fowlex shows the batch's **Break-even** price, so you know if a price is too low before you sell.`,
  keywords: ["sell", "sell now", "walk in", "buyer", "birds", "cash", "transfer", "pos", "money", "gate"],
  pages: ["sheet:sell-now"],
  roles: ["owner", "manager", "sales"],
  order: 1,
  popular: true,
};
