import type { GuideInput } from "../catalog";

export const detailedDailyLog: GuideInput = {
  slug: "detailed-daily-log",
  title: "Change a day, or log one you missed",
  summary: "Open the farm's day again to change it, or log an earlier day.",
  category: "daily-log",
  body: `Every day's log is the farm's. To put one right, open it again: every answer is there as it was said.

1. Open [Daily log](/log). When today is logged, it shows what was said.
2. Tap **Change it**. The questions open with your answers; change what's wrong and tap **Save**.
3. To log a day nobody logged, tap **Logging an earlier day?** (or **Log an earlier day**), choose **Yesterday** or **Another day**, and answer as usual. A day already logged opens as it was, to change.

A batch logged on its own before the farm's day came in stays as it is, and the farm's day says so.

> **Tip:** If someone logged the same day on another phone a moment before you, Fowlex opens what they saved, so you can change it rather than log it twice.`,
  keywords: ["change", "edit", "fix", "wrong", "missed", "yesterday", "earlier day", "correct"],
  pages: ["/log"],
  roles: ["owner", "manager", "staff"],
  order: 2,
};
