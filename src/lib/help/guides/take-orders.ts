import type { GuideInput } from "../catalog";

export const takeOrders: GuideInput = {
  slug: "take-orders",
  title: "Take orders and share your order link",
  summary: "Book what a customer is buying, mark it delivered, and let buyers order from a link.",
  category: "selling",
  body: `An order is what a customer is buying: which batch, how many birds and the day it goes. When it's delivered, the birds come off the batch.

![A new order's last step: one sentence saying the birds, the batch, the customer, the day it goes and the total](/help/shots/new-order.webp)

1. Open [Sales](/sales) and tap **New order**. It asks one question at a time.
2. Choose **Who is the order for?**, what they're buying, the batch and how many. Not on the list? Type their name in the search, or tap **Add a new customer** at the end: you add them without leaving the order, and it carries on for them.
3. Choose **When does it go?**: **Today**, **Tomorrow** or another day.
4. The price comes from their contract or your price list; you're only asked when there's a choice. Check the sentence (it says what they already owe against their limit) and tap **Book the order**.
5. **More detail** has a delivery charge and notes. Birds from several batches? Tap **Use the full form**.
6. On the day, open the order and tap **Delivered**, enter the **Total weight (kg)** if you weighed them, then **Mark delivered**.

## Your order link

Under the orders list, **Let customers order online** gives you a link to share on WhatsApp. Buyers see the birds you have ready and order without an account.

1. Set your prices (like Live bird, ₦7,000 a bird) and tap **Turn on my order page**.
2. Tap **Share**, **WhatsApp** or **Copy the order link**.

You get an email for each order.

> **Tip:** Tap **See it as customers do** to check the page before you share it.`,
  keywords: [
    "order",
    "orders",
    "delivery",
    "customer",
    "price list",
    "order link",
    "whatsapp",
    "birds",
    "sell",
    "book",
  ],
  pages: ["/sales", "sheet:order"],
  roles: ["owner", "manager", "finance", "sales"],
  order: 2,
};
