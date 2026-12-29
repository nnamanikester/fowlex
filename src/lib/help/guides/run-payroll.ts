import type { GuideInput } from "../catalog";

export const runPayroll: GuideInput = {
  slug: "run-payroll",
  title: "Pay your staff each month",
  summary: "Work out everyone's pay from salary, attendance, batches and advances, approve it and pay.",
  category: "payroll",
  body: `Payroll works out each month's pay for you, from what each person earns, the days they came and any advances.

![The Payroll page with the button to work out this month's pay](/help/shots/payroll.webp)

1. Open [Payroll](/payroll) and tap **Work out December's pay** (or the month you need).
2. Fowlex asks **Pay everyone as usual?** and shows each person's pay and the total.
3. All as usual? Tap **Yes, pay everyone as usual**. Someone's pay is different? Tap **No**, tap the person, and choose **A bonus**, **Take something off** (with what it's for) or **Not paid this month**. Tap **That's everyone, next** when done.
4. Check the sentence and tap **Approve ₦…**. Only an owner approves pay.
5. With online payments, Fowlex then shows who gets paid and the charges. Tap **Send ₦…**: each person gets one transfer from the wallet.

Anyone with **No bank account: pay in cash** is paid by hand. Payslips are emailed when paid.

## Advances

1. Open [People](/people) and tap the person, then **Give an advance**. Or tap **Give an advance** on People and choose who; someone not added yet is **Add a new person** at the end (their name, job and pay). With no signal, they and the advance are kept on the phone and send by themselves; their bank account and Paystack wait for a signal.
2. Type **How much**, then choose how they got it: **Cash**, **Transfer**, or **Send it now with Paystack**.
3. Choose how many months it's paid back over, and from which month's pay.
4. Check the sentence and tap **Save**. The day and what it's for are under **More detail**.

Payroll takes it back from their pay by itself.

> **Tip:** If the wallet doesn't cover everyone, top it up first. Everyone stays owed until then.`,
  keywords: ["payroll", "salary", "wages", "pay staff", "payslip", "advance", "loan", "money", "transfer", "workers"],
  pages: ["/payroll", "sheet:pay-run", "sheet:advance"],
  roles: ["owner", "manager", "finance"],
  order: 1,
};
