import type { GuideInput } from "../catalog";

export const suppliers: GuideInput = {
  slug: "suppliers",
  title: "Add suppliers and pay them",
  summary: "Keep your hatcheries, feed mills and vets in one list, see what you owe and pay them.",
  category: "stock",
  body: `[Suppliers](/suppliers) are the people you buy from: hatcheries, feed mills, vets, transport. Each has a page with what you bought and what you owe.

1. Open [Suppliers](/suppliers) and tap **Add a supplier**. It asks one question at a time.
2. Type their **name** and tap **Next**.
3. Type their **phone number**, or leave it empty. Check the sentence and tap **Add** with their name.

**More detail**, under the sentence, has what they supply (like **Day-old chicks**, **Feed** or **Drugs and vaccines**), their **bank account** to pay them through Paystack (choose the bank and type the number; the bank fills in the name), email, contact person, address and notes. You can add these later on their page too.

Spending money and they aren't on the list? On **Who was paid?** (or **Who did you buy it from?**), tap **Add a new supplier** at the end. You add them there, and the spending carries on with them chosen.

## Buying and paying

1. Open the supplier and tap **Buy from …**.
2. Add what you bought, then choose how it's paid: **Already paid** (cash, your own transfer or POS), **Pay later** (shows as owed) or **Pay now with Paystack**.
3. Tap **Save**, or **Save as owed**.

The **Analytics** view shows **Owed to suppliers**, your biggest suppliers and how prices are moving.

> **Tip:** Only owners send money through Paystack. Anyone else can record a purchase as owed for an owner to pay.

**No signal?** A supplier you add while spending is kept on the phone with the spending, and both send by themselves when the signal is back, the supplier first. Paying through Paystack waits for a signal.`,
  keywords: ["suppliers", "vendors", "feed mill", "hatchery", "vet", "owe", "pay", "money", "transfer", "cash"],
  pages: ["/suppliers", "sheet:supplier"],
  roles: ["owner", "manager", "finance"],
  order: 3,
};
