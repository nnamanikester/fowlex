import type { GuideInput } from "../catalog";

export const sendAnInvoice: GuideInput = {
  slug: "send-an-invoice",
  title: "Send an invoice and get paid",
  summary: "Bill a customer for delivered orders, send it, and record the money when it comes in.",
  category: "invoices",
  body: `An invoice bills a customer for orders you've delivered. Sell now makes its own invoice for you.

![Billing a customer: their delivered orders all ticked, and one sentence saying what's billed and where it's emailed](/help/shots/new-invoice.webp)

## Send an invoice

1. Open [Invoices](/invoices) and tap **New invoice**.
2. **Who are you billing?** Only customers with delivered orders not yet billed are listed, with what's waiting. Tap one.
3. Their orders are all ticked already. Untick any to bill later, check the sentence, and tap **Send the invoice**. It's emailed to the customer with a PDF.

From a customer's page, tap **Write an invoice**: they're chosen already, and you're back on their page with the invoice listed. You can also search for **Write an invoice** from any page.

**More detail** has a **Discount**, the **Invoice date**, a **Note on the invoice**, and **Save it to check first, without sending**. A customer with no email yet? Tap **Save the invoice**, then add their email on their page and send it, or share the PDF.

## When they pay

1. Open the invoice and tap **Record a payment**. All that's left to pay is chosen already.
2. Choose how it came: **Bank transfer**, **Cash** or **POS**. Paid only part? Tap **They paid only part of it** and type how much.
3. Check the sentence and tap **Save**. **More detail** has the day it came and the bank's **Reference**.

The invoice shows what's left to pay.

If you take payments online, tap **Pay by transfer** for an account just for this invoice, or **Send pay link** so they pay by card, bank app or USSD. It's marked paid by itself.

> **Tip:** No email on the customer yet? Add it on their page, then tap **Send**.`,
  keywords: ["invoice", "bill", "receipt", "send", "paid", "payment", "money", "cash", "transfer", "pos"],
  pages: ["/invoices", "sheet:new-invoice", "sheet:payment"],
  roles: ["owner", "manager", "finance", "sales"],
  order: 1,
  popular: true,
};
