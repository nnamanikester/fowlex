import "server-only";

import { onboardingOfBusiness } from "./signup";
import type { CurrentUser } from "@/lib/auth/current-user";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { paymentsOverview } from "@/lib/payments/online";
import { farmPrices } from "@/lib/shop/service";
import { AccountModel, emailConfirmed } from "@/models/account";
import { BatchModel } from "@/models/batch";
import { CustomerModel } from "@/models/customer";
import { DailyLogModel } from "@/models/daily-log";
import { InventoryItemModel } from "@/models/inventory-item";
import { InviteModel } from "@/models/invite";
import { InvoiceModel } from "@/models/invoice";
import { OnboardingModel } from "@/models/onboarding";
import { UserModel } from "@/models/user";

/**
 * The getting-started checklist (6.6): a card on the Overview for a business that signed up, with
 * the first real things to do and anything setup skipped. Each item ticks itself from what's in
 * the books (a batch booked, a day logged), never from a click, and opens the screen that does it.
 * Gone once everything is done, or when the owner closes it.
 */

export type ChecklistKey =
  | "setup"
  | "email"
  | "batch"
  | "log"
  | "home-screen"
  | "customer"
  | "invoice"
  | "payments"
  | "farm-bank"
  | "team"
  | "stock"
  | "prices";

export type ChecklistItem = { key: ChecklistKey; title: string; detail: string; href: string; done: boolean };
export type Checklist = { items: ChecklistItem[]; done: number; total: number };

/** The owner's checklist, or null: a business that didn't sign up, a closed card, or all of it done. */
export async function checklistFor(user: CurrentUser): Promise<Checklist | null> {
  if (user.role !== "owner") return null;
  await connectDb();
  const onboarding = await onboardingOfBusiness(user.businessId);
  if (!onboarding?.doneAt || onboarding.checklistDismissedAt) return null;
  const businessId = user.businessId;
  const skipped = new Set(onboarding.skipped ?? []);
  const has = (model: { exists: (f: object) => PromiseLike<unknown> }, filter: object = {}) =>
    Promise.resolve(model.exists({ businessId, ...filter })).then(Boolean);
  const [account, batch, log, customer, invoice, payments, members, invites, stocked, prices] = await Promise.all([
    AccountModel.findById(user.accountId, { emailConfirmedAt: 1, homeScreenAt: 1 }).lean(),
    has(BatchModel),
    has(DailyLogModel),
    has(CustomerModel),
    has(InvoiceModel, { sentAt: { $ne: null } }),
    paymentsOverview(user),
    UserModel.countDocuments({ businessId, role: { $ne: "customer" } }),
    has(InviteModel, { role: { $ne: "customer" }, revokedAt: null }),
    has(InventoryItemModel),
    farmPrices(businessId).then((p) => p.length > 0),
  ]);

  // Setup itself counts: the list starts already moving.
  const items: ChecklistItem[] = [
    {
      key: "setup",
      title: "Set up your farm",
      detail: "Your farm, houses and how you get paid.",
      href: "/settings",
      done: true,
    },
  ];
  if (account && !emailConfirmed(account))
    items.push({
      key: "email",
      title: "Confirm your email",
      detail: "Then you can take payments online and invite your team.",
      href: "#confirm-email",
      done: false,
    });
  items.push(
    {
      key: "batch",
      title: "Book your first batch",
      detail: "The chicks you're placing: when, which house, how many.",
      href: "/batches?new=1",
      done: batch,
    },
    { key: "log", title: "Log a day", detail: "Deaths, feed and water: a minute a day.", href: "/log", done: log },
    // Ticked the first time they open Fowlex from a phone's home screen (the app reports it). The
    // card leaves it out on a computer, where there's no home screen to put it on.
    {
      key: "home-screen",
      title: "Add Fowlex to your home screen",
      detail: "Opens like an app, one tap from your home screen, and keeps working with no signal.",
      href: "#home-screen",
      done: !!account?.homeScreenAt,
    },
    { key: "customer", title: "Add a customer", detail: "Who buys from you.", href: "/customers", done: customer },
    { key: "invoice", title: "Send an invoice", detail: "Get paid for a sale.", href: "/invoices", done: invoice },
  );
  if (payments.choice === "online" && (!payments.bank || !payments.pinSet))
    items.push({
      key: "payments",
      title: "Finish online payments",
      detail: "Add the bank account withdrawals go to, and your PIN.",
      href: "/wallet",
      done: false,
    });
  if (payments.choice === "manual" && skipped.has("farm-bank"))
    items.push({
      key: "farm-bank",
      title: "Put your bank account on invoices",
      detail: "So customers know where to send money.",
      href: "/settings",
      done: !!payments.farmBank,
    });
  if (skipped.has("team"))
    items.push({
      key: "team",
      title: "Invite someone",
      detail: "A farm hand, manager or partner.",
      href: "/settings/users",
      done: members > 1 || invites,
    });
  if (skipped.has("stock"))
    items.push({
      key: "stock",
      title: "Add your stock items",
      detail: "Feed, drugs and the rest.",
      href: "/inventory",
      done: stocked,
    });
  if (skipped.has("prices"))
    items.push({
      key: "prices",
      title: "Set your prices",
      detail: "What you sell your birds at.",
      href: "/sales",
      done: prices,
    });

  const done = items.filter((i) => i.done).length;
  return done === items.length ? null : { items, done, total: items.length };
}

/** Closes the card for good (the owner's choice); everything on it stays a click away in the app. */
export async function dismissChecklist(user: CurrentUser) {
  if (user.role !== "owner") throw new HttpError(403, "forbidden", "Only an owner can close this.");
  await connectDb();
  await OnboardingModel.updateOne({ businessId: user.businessId }, { $set: { checklistDismissedAt: new Date() } });
}
