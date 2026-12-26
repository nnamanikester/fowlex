import type { GuideInput } from "../catalog";

export const logTheDay: GuideInput = {
  slug: "log-the-day",
  title: "Log the day",
  summary: "One question at a time: deaths, medicine and weight, in about a minute a day.",
  category: "daily-log",
  body: `The daily log asks one question at a time, so anyone on the farm can fill it in.

![The simple daily log asking which batch you are logging](/help/shots/simple-log.webp)

1. Open [Daily log](/log).
2. **Which batch?** Tap the batch you're logging.
3. **Which days are you logging?** Tap **Today**, **Yesterday**, **Last week** or **Last month**.
4. **Was everything normal?** Tap **Yes, all fine**, or **No, something happened** and enter **How many fell sick?** and **How many died?**
5. Say whether each vaccine that was due was given, and whether the birds got any medicine.
6. Say if you weighed any birds, and how much was used of anything your farm logs every day.
7. Check **Is this right?** and tap **Save**.

Tap **Log another batch** to do the next house.

Feed, wood shavings, charcoal and disinfectant aren't asked for: nobody measures them as they use them. They're counted in the store (say what's left), and what was used is shared across the batches. If your farm would rather log a feed every day, open it in [Inventory](/inventory) and turn on **Log it in the daily log every day**: the log then asks for it, by the bags opened and how full the open bag is.

> **Tip:** No network? Keep going. The log is **Saved on this phone** and sends by itself when the signal is back.`,
  keywords: ["daily log", "record", "deaths", "mortality", "dead birds", "feed", "bags", "today", "sick", "culls"],
  pages: ["/log"],
  roles: ["owner", "manager", "staff"],
  order: 1,
  popular: true,
};
