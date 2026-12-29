import type { GuideInput } from "../catalog";

export const inviteYourTeam: GuideInput = {
  slug: "invite-your-team",
  title: "Invite your team and choose their roles",
  summary: "Bring in managers, finance, sales and farm hands. Each sees only what their work needs.",
  category: "team",
  body: `Each person signs in with their own email and password. What they do decides what they see.

![The Users page in Settings with the team and the Invite someone button](/help/shots/team.webp)

1. Go to [Settings](/settings) and tap **Users**.
2. Tap **Invite someone**. Fowlex asks one question at a time.
3. **What's their email?** Type it and tap **Next**.
4. **What do they do?** Tap **Farm hand**, **Manager**, **Sales**, **Accounts** or **Partner** (see below). What most of your team does is marked **Usually this**.
5. **Which farms do they work on?** Only asked when you have more than one farm: **Every farm**, or **Only some farms** and tick them.
6. Read the sentence, like "Invite musa@example.com as a farm hand, on every farm.", and tap **Send the invite**. The link works once, for seven days.

## What each one can do

- **Partner** (an owner): everything, including payouts, approvals, payroll runs and settings.
- **Manager**: runs the farm day to day: batches, stock, sales, expenses and payroll drafts.
- **Accounts**: keeps the books and sees everything about money.
- **Sales**: customers, contracts, sales and invoices.
- **Farm hand**: logs the daily numbers and sees batches and stock. No money.

To change someone later, tap the **…** next to them for **Make manager** (or another role), **Change farms** or **Turn off account**. Invites not yet used show under **Waiting to join**, where you can **Resend invite**.

> **Tip:** Farm hands without email can still be added to [People](/people) for payroll and attendance.`,
  keywords: ["team", "invite", "users", "staff", "manager", "roles", "access", "permissions", "workers", "login"],
  pages: ["/settings/users", "sheet:invite"],
  roles: ["owner"],
  order: 1,
  popular: true,
};
