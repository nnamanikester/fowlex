import type { GuideInput } from "../catalog";

export const customerPortal: GuideInput = {
  slug: "customer-portal",
  title: "Invite customers to the portal",
  summary: "Customers sign in to see their invoices, orders and statements, and pay what they owe.",
  category: "invoices",
  body: `The customer portal lets your regular buyers see their own account. They see their invoices, orders, contracts and statement, and can pay from there. They never see anything else on your farm.

1. Open [Customers](/customers) and tap the customer.
2. Make sure they have an **Email**. If not, tap **Edit details** and add it.
3. Tap **Invite to the portal**.
4. They get an email with a link to set a password.

## What your customer sees

- What they owe, and **Nothing to pay. Thank you.** when they're up to date.
- Each invoice, with **Pay by card, bank app or USSD** or **Pay now by transfer** if you take payments online.
- Your bank account to transfer to, if it's on your invoices.
- Their **Statement** for any period, as a PDF.

The customer's page shows **Invited to the portal**, then **Uses the portal** once they've signed in.

> **Tip:** Invite expired or lost? Tap **Send the invite again** on their page.`,
  keywords: ["portal", "customer login", "invite", "statement", "invoices", "pay online", "account", "buyers"],
  pages: [],
  roles: ["owner", "manager", "sales"],
  order: 2,
};
