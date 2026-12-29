import type { GuideInput } from "../catalog";

export const logTheDay: GuideInput = {
  slug: "log-the-day",
  title: "Log the day",
  summary: "One log for the whole farm: is everything alright, then only what happened.",
  category: "daily-log",
  body: `The daily log is the farm's, once a day, whoever logs it. It asks about the whole farm, and only then about what happened, so ten batches take as long as one.

![The daily log asking if everything is alright on the farm today](/help/shots/farm-day.webp)

1. Open [Daily log](/log).
2. **Is everything alright on the farm today?** Tap **Yes, all fine** when nobody died and the birds are eating and drinking as normal: every batch is logged as fine.
3. Tap **Something's wrong** instead, then **Which batches?**: tick each batch that isn't alright. For each one, say **How many died?**, **Any culled?** and **What do you see?** (not eating, coughing, droopy, loose droppings). **Add a photo or a note** if it helps. The batches you didn't tick are fine.
4. **Did any birds get medicine or a vaccine today?** Tap **No**, or **Yes**: choose what was given, tick the batches that got it, and say how much each got. A batch due a vaccine today is ticked already. It goes on each batch's health record with its withdrawal days, and comes off the store.
5. With layers, say the **Full trays**, **Loose eggs** and how many **cracked** for each laying batch.
6. **Anything from the store today?** Tap **A bag finished** and say which and how many: Fowlex shares it across the batches by what they eat. Tap **We bought more** to record the purchase right there, or **No**.
7. On a broiler batch's weigh day (once a week), weigh a few birds and type their average, or tap **Skip**.
8. Check the sentence, like "All 10 batches fine. 3 died in B-04. Gumboro vaccine to B-05 and B-06." and tap **Save**.

Already logged today? The log shows what was said, with **Change it**. To log a day you missed, tap **Logging an earlier day?** and choose the day.

> **Tip:** No network? Keep going. The day is **Saved on this phone** as one save and sends by itself when the signal is back.`,
  keywords: [
    "daily log",
    "record",
    "deaths",
    "mortality",
    "dead birds",
    "alright",
    "farm",
    "every batch",
    "today",
    "sick",
    "culls",
    "bag finished",
  ],
  pages: ["/log"],
  roles: ["owner", "manager", "staff"],
  order: 1,
  popular: true,
};
