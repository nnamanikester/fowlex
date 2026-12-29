import type { GuideInput } from "../catalog";

export const peopleAndAttendance: GuideInput = {
  slug: "people-and-attendance",
  title: "Add your workers and mark attendance",
  summary: "Keep who works on the farm, how they're paid and their bank account, and tick who came each day.",
  category: "payroll",
  body: `[People](/people) is everyone who works on the farm, whether or not they use Fowlex. Payroll pays them from here.

1. Open [People](/people) and tap **Add someone**.
2. Type their **name**, then tap their job, like **Farm hand** (or type it).
3. Type their pay and tap **A month**, **A day** or **A batch**. Paid per batch? Tap the batches they look after.
4. Type their **phone**, or tap **No phone, next**.
5. Check the sentence and tap **Add …** with their name. Open **More detail** first to add their **Bank account for their pay** (so payroll can pay them by transfer), **Email** (for payslips) and **Started on**.

## Attendance

For people paid by the day:

1. Open [People](/people) and tap **Attendance**.
2. Choose the day. Tap who came, or **Everyone came**.
3. Tap **Save attendance**.

Payroll counts the days ticked. Farm hands who sent the daily log are ticked as came.

> **Tip:** Someone left? Open them, tap **Edit details**, then **Left the farm**. Their history stays.`,
  keywords: [
    "people",
    "staff",
    "workers",
    "employees",
    "attendance",
    "register",
    "daily pay",
    "salary",
    "bank",
    "farm hand",
  ],
  pages: ["/people", "sheet:add-person"],
  roles: ["owner", "manager", "finance"],
  order: 2,
};
