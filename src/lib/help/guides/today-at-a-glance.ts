import type { GuideInput } from "../catalog";

export const todayAtAGlance: GuideInput = {
  slug: "today-at-a-glance",
  title: "See today at a glance",
  summary: "The farm in one look: birds, the day's log, feed, sales, who owes you and what needs you.",
  category: "getting-started",
  body: `**Today** shows the farm in one look. Each tile is one number. Tap it to open the full screen behind it.

1. Open [Today](/today). **Needs you** comes first: houses not logged yet, vaccines due, stock running low and invoices overdue. Tap one to deal with it. Stock running low opens **Spend money** right there, the item chosen already when it's one, and you're back on Today once it's saved.
2. **Birds alive** counts the birds in your batches now, and how many died today.
3. **Logged today** shows how many houses have today's log in. A week's log counts for every day it covers.
4. **Feed left** shows how many days your feed will last at the rate you've used it this past week, and what was used today.
5. **Eggs today** shows the eggs collected, if you keep layers.
6. **Sold, 7 days** and **Owed to you** show money, for people who look after sales and invoices.

You only see the parts your role can open. A farm hand sees the birds, the log and the feed.

> **Tip:** Want a nudge when the day isn't logged? Turn on phone notifications in [My account](/account).`,
  keywords: ["today", "summary", "glance", "home", "birds", "deaths", "feed", "eggs", "sales", "owe", "needs"],
  pages: ["/today"],
  roles: [],
  order: 3,
};
