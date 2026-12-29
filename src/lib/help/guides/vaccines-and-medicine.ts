import type { GuideInput } from "../catalog";

export const vaccinesAndMedicine: GuideInput = {
  slug: "vaccines-and-medicine",
  title: "Record vaccines and medicine",
  summary: "Follow the vaccination programme and record every drug, vaccine and vet visit on a batch.",
  category: "daily-log",
  body: `Each batch has a vaccination programme for Newcastle and Gumboro, on the days most broiler farms use. Fowlex shows what's due, given or overdue.

![A batch's Health tab, with the vaccination programme and health record](/help/shots/health-tab.webp)

1. Open [Batches](/batches) and tap the batch.
2. Tap the **Health** tab.
3. Under **Vaccination programme**, find a dose marked due or **Overdue** and tap **Record**.
4. To record a drug or a vet visit, tap **Add** on **Health record**.
5. In **Record health**, choose **What happened**: **Vaccination**, **Medication** or **Vet visit**.
6. Under **Where it came from**, choose **From your stock** (it comes off the store) or **Bought for this**.
7. Fill in the **Method** (drinking water, eye drop, injection…), **Dose** and **Date**.
8. If the label has one, enter **Withdrawal (days)**. Fowlex warns until birds can be sold for meat again.
9. Tap **Save**.

You can also say it in the daily log: **Did any birds get medicine or a vaccine today?**, then tick the batches that got it. A batch due a vaccine today is ticked already.

Drugs and vaccines are always recorded on one batch like this, never counted and shared like feed, so the dose and the days before the birds can be sold are kept.

> **Tip:** Set the withdrawal days once on the drug in [Inventory](/inventory), and every dose given warns you by itself.`,
  keywords: [
    "vaccine",
    "vaccination",
    "drugs",
    "medicine",
    "treatment",
    "gumboro",
    "newcastle",
    "lasota",
    "vet",
    "antibiotics",
  ],
  pages: ["sheet:health"],
  roles: ["owner", "manager", "staff"],
  order: 3,
};
