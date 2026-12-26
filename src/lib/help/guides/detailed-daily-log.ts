import type { GuideInput } from "../catalog";

export const detailedDailyLog: GuideInput = {
  slug: "detailed-daily-log",
  title: "Change a day, or log more detail",
  summary: "Every number on one form: deaths, culls, feed in kg or bags, water, weight, drugs and stock used.",
  category: "daily-log",
  body: `The full form puts everything on one page: for changing a day already logged, or for what the daily log doesn't ask (water, egg sizes, a breeder flock's cocks, feed in kg).

![The detailed daily log form with deaths, feed and water](/help/shots/detailed-log.webp)

1. Open [Daily log](/log) and tap **Change a day, or log more detail** under the questions.
2. Choose the **Batch**.
3. Under **How long is this log for?**, choose **A day**, **A week** or **A month**. For a day, pick **Today**, **Yesterday** or **Other**.
4. Enter **Deaths**, **Fell sick** and **Culls**.
5. For feed, choose **In kg** or **In bags** under **Feed counted in**, pick the **Feed**, and enter how much was used.
6. Add **Water (litres)** and **Average weight (kg)** if you have them.
7. Under **Vaccines and medicine**, tick the doses given, or tap **Add a vaccine or medicine given**.
8. Under **Other things used**, tap **Add something used** for anything your farm logs every day. It comes off stock and is charged to the batch.
9. Tap **Save log for today**.

Feed shows here only when your farm logs it every day (in [Inventory](/inventory), **Log it in the daily log every day**); otherwise it's counted in the store and shared across the batches.

> **Tip:** Feed and drugs you choose come off the store by themselves, so your stock stays right.`,
  keywords: ["detailed log", "full log", "feed", "kg", "bags", "water", "weight", "culls", "week", "record"],
  pages: ["/log"],
  roles: ["owner", "manager", "staff"],
  order: 2,
};
