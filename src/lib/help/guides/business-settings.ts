import type { GuideInput } from "../catalog";

export const businessSettings: GuideInput = {
  slug: "business-settings",
  title: "Change your business details",
  summary: "Your business name, invoice numbering, VAT, bank account, approval limit and houses.",
  category: "settings",
  body: `[Settings](/settings) holds the details that appear across Fowlex: on invoices, receipts, payslips and reports. Only owners can change them.

1. Open [Settings](/settings). You land on **General**: your answers in small groups (**Business**, **Invoices**, **Approvals and pricing**, **Houses and biosecurity**).
2. Tap the one to change, like **Days customers have to pay** or **VAT**. Fowlex asks just that question.
3. Answer it and tap **Save**. Nothing else changes.
4. **Bank account customers pay into** asks three short questions: the bank, the account number, and whose name is on it (your business's, unless you say).

## Add a farm or a house

- **Farms** → **Add farm**: its name, the state it's in (where your other farms are, to start with), and where it is. Read the sentence and tap **Add**.
- **Houses** → **Add house**: its name (tap the next number, like **House 3**), how many birds it holds, and how they're kept. Ventilation, the floor area and notes are under **More detail**.
- Tap a farm or a house to see its answers; tap one to change it.

## Other settings

- **Brand**: tap **Change your colours**, then choose Fowlex's own, a ready theme or your own colours, and see how they look before you save.
- **Payments**: how customers pay you.
- **Users** and **Billing**: your team and your Fowlex plan.

> **Tip:** **Audit log** shows who changed what and when, record by record.`,
  keywords: [
    "settings",
    "business name",
    "invoice number",
    "vat",
    "bank account",
    "houses",
    "farms",
    "logo",
    "brand",
    "details",
  ],
  pages: ["/settings", "sheet:farm", "sheet:house"],
  roles: ["owner"],
  order: 1,
};
