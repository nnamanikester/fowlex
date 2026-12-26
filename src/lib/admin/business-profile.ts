import "server-only";

import { Types } from "mongoose";

import { adminAction } from "./audit";
import { currentAdmin } from "./context";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { SUPPORT_TOPICS, type SupportTopic } from "@/lib/help/support-topics";
import { workOutEntitlements } from "@/lib/plans/entitlements";
import { LIMIT_KEYS, LIMITS } from "@/lib/plans/features";
import { countOf } from "@/lib/plans/guard";
import { asPlatform } from "@/lib/tenancy/context";
import { transactionsOf } from "@/lib/wallets/ledger";
import { available, businessWallet } from "@/lib/wallets/service";
import { AdminAuditModel } from "@/models/admin-audit";
import { BillingInvoiceModel } from "@/models/billing-invoice";
import { BillingPaymentModel } from "@/models/billing-payment";
import { BusinessModel } from "@/models/business";
import { BusinessNoteModel } from "@/models/business-note";
import { FarmModel } from "@/models/farm";
import { HouseModel } from "@/models/house";
import { SupportRequestModel } from "@/models/support-request";
import { UserModel } from "@/models/user";
import { AccountModel } from "@/models/account";
import { businessHabits } from "./metrics";
import { twoStepOn } from "./two-step-reset";
import { WalletSecurityModel } from "@/models/wallet-security";

/**
 * Everything the console shows about one business (plan step 7.3), beyond its billing (which
 * src/lib/billing/console.ts gives): its farms and houses, people and roles, usage against its
 * plan's limits, wallet and its latest lines, withdrawal settings and any freeze, support messages,
 * Fowlex's private notes and its invoices, how often its farms are logged and its owners open Fowlex; and a timeline of everything that happened to it.
 */

const iso = (d: Date | null | undefined) => (d ? new Date(d).toISOString() : null);

async function businessOrNotFound(id: string) {
  const business = Types.ObjectId.isValid(id)
    ? await BusinessModel.findOne(
        { _id: id },
        { name: 1, slug: 1, status: 1, createdAt: 1, countryCode: 1, currency: 1, suspension: 1 },
      ).lean()
    : null;
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  return business;
}

export async function businessProfile(id: string) {
  await connectDb();
  return asPlatform(async () => {
    const business = await businessOrNotFound(id);
    const businessId = String(business._id);
    const [people, farms, houses, support, notes, invoices, security, entitlements, wallet] = await Promise.all([
      UserModel.find(
        { businessId, role: { $ne: "customer" } },
        { name: 1, email: 1, role: 1, status: 1, createdAt: 1, accountId: 1 },
      )
        .sort({ createdAt: 1 })
        .lean(),
      FarmModel.find({ businessId }, { name: 1, status: 1, createdAt: 1 }).sort({ createdAt: 1 }).lean(),
      HouseModel.find({ businessId, status: { $ne: "retired" } }, { farmId: 1 }).lean(),
      SupportRequestModel.find(
        { businessId },
        { number: 1, topic: 1, status: 1, name: 1, lastMessageAt: 1, createdAt: 1 },
      )
        .sort({ lastMessageAt: -1 })
        .limit(20)
        .lean(),
      BusinessNoteModel.find({ businessId }).sort({ createdAt: -1 }).limit(50).lean(),
      BillingInvoiceModel.find({ businessId }, { number: 1, totalKobo: 1, issuedAt: 1, planName: 1 })
        .sort({ issuedAt: -1 })
        .limit(24)
        .lean(),
      WalletSecurityModel.findOne(
        { businessId },
        { frozen: 1, financeMayWithdraw: 1, approvalAboveKobo: 1, bank: 1 },
      ).lean(),
      workOutEntitlements(businessId),
      businessWallet(businessId),
    ]);
    const [lines, twoStep, withPhotos, habits] = await Promise.all([
      transactionsOf(wallet._id, 20),
      twoStepOn(people.map((p) => p.accountId)),
      AccountModel.find(
        { _id: { $in: people.map((p) => p.accountId) }, photoAt: { $ne: null } },
        { photoAt: 1 },
      ).lean(),
      // How often its farms are logged and its owners open Fowlex (12.5).
      businessHabits(businessId),
    ]);
    const photos = new Map(withPhotos.map((a) => [String(a._id), a.photoAt as Date]));
    const housesOf = new Map<string, number>();
    for (const h of houses) housesOf.set(String(h.farmId), (housesOf.get(String(h.farmId)) ?? 0) + 1);
    const usage = await Promise.all(
      LIMIT_KEYS.map(async (key) => ({
        key,
        label: LIMITS[key].label,
        used: await countOf(key, businessId),
        limit: entitlements.limits[key] ?? null,
      })),
    );
    return {
      business: {
        id: businessId,
        name: business.name,
        slug: business.slug,
        status: business.status,
        createdAt: iso(business.createdAt),
        countryCode: business.countryCode,
        currency: business.currency,
        suspension: business.suspension
          ? {
              at: business.suspension.at.toISOString(),
              byName: business.suspension.byName,
              reason: business.suspension.reason,
            }
          : null,
      },
      people: people.map((p) => ({
        id: String(p._id),
        name: p.name,
        email: p.email,
        role: p.role,
        status: p.status,
        since: iso(p.createdAt),
        twoStep: twoStep.has(String(p.accountId)),
        photo: photos.get(String(p.accountId))
          ? `/api/businesses/${businessId}/people/${String(p._id)}/photo?v=${photos.get(String(p.accountId))!.getTime()}`
          : null,
      })),
      farms: farms.map((f) => ({
        id: String(f._id),
        name: f.name,
        status: f.status,
        houses: housesOf.get(String(f._id)) ?? 0,
      })),
      usage,
      habits,
      plan: entitlements.plan ? { name: entitlements.plan.name, version: entitlements.plan.version } : null,
      wallet: {
        currency: wallet.currency,
        mode: wallet.mode,
        balance: wallet.balance,
        held: wallet.held,
        available: available(wallet),
        lines: lines.map((l) => ({
          id: String(l._id),
          at: iso(l.createdAt)!,
          direction: l.direction,
          amount: l.amount,
          charge: l.charge,
          category: l.category,
          status: l.status,
          reference: l.reference,
          purpose: l.purpose,
        })),
      },
      withdrawals: {
        frozen: security?.frozen
          ? { at: iso(security.frozen.at)!, byName: security.frozen.byName, reason: security.frozen.reason }
          : null,
        financeMayWithdraw: !!security?.financeMayWithdraw,
        approvalAboveKobo: security?.approvalAboveKobo ?? null,
        bank: security?.bank
          ? `${security.bank.bankName} ${security.bank.accountNumber.slice(-4).padStart(10, "•")}`
          : null,
      },
      support: support.map((s) => ({
        id: String(s._id),
        number: s.number,
        topic: SUPPORT_TOPICS[s.topic as SupportTopic],
        status: s.status,
        from: s.name,
        lastMessageAt: iso(s.lastMessageAt),
      })),
      notes: notes.map((n) => ({ id: String(n._id), text: n.text, byName: n.byName, at: iso(n.createdAt)! })),
      invoices: invoices.map((i) => ({
        id: String(i._id),
        number: i.number,
        totalKobo: i.totalKobo,
        issuedAt: iso(i.issuedAt),
        planName: i.planName,
      })),
    };
  });
}

export type BusinessProfile = Awaited<ReturnType<typeof businessProfile>>;

/** The longest a private note may be. */
export const NOTE_MAX = 2000;

/** A private note on a business (notes.write), in the admin audit log too. */
export async function addNote(id: string, input: Record<string, unknown>) {
  const text = typeof input.text === "string" ? input.text.trim() : "";
  if (!text) throw new HttpError(400, "invalid", "Write the note first.", "text");
  if (text.length > NOTE_MAX) throw new HttpError(400, "invalid", `Keep a note under ${NOTE_MAX} characters.`, "text");
  await connectDb();
  return asPlatform(async () => {
    const business = await businessOrNotFound(id);
    const admin = currentAdmin();
    return adminAction(
      { action: "notes.write", target: { businessId: business._id, type: "note" }, after: { text } },
      async (session) => {
        const [note] = await BusinessNoteModel.create(
          // adminAction has checked someone is signed in.
          [{ businessId: business._id, text, byId: admin!.id, byName: admin!.name }],
          { session },
        );
        return { id: String(note._id), text: note.text, byName: note.byName, at: note.createdAt.toISOString() };
      },
    );
  });
}

// ---------------------------------------------------------------------------------------------
// The timeline

export type TimelineEntry = {
  id: string;
  at: string;
  title: string;
  detail: string;
  actor: string;
  tone: "neutral" | "brand" | "success" | "warning" | "danger" | "info";
  kind: "console" | "payment" | "invoice" | "support" | "business";
};

const SUBSCRIPTION_KINDS: Record<string, string> = {
  plan: "Plan, interval or farms changed",
  dates: "Trial end or next charge moved",
  free_months: "Free months given",
  pause: "Renewals paused",
  resume: "Renewals resumed",
  cancel: "Subscription cancelled",
};
const DEAL_KINDS: Record<string, string> = { create: "Deal agreed", replace: "Deal replaced", end: "Deal ended" };

/** What a console change to a business reads as on its timeline. */
export function consoleTitle(action: string, kind: string | null) {
  switch (action) {
    case "subscription.change":
      return SUBSCRIPTION_KINDS[kind ?? ""] ?? "Subscription changed";
    case "deal.create":
      return DEAL_KINDS[kind ?? ""] ?? "Deal changed";
    case "refund.issue":
      return "Payment refunded";
    case "features.override":
      return "Feature or limit switched";
    case "notes.write":
      return "Private note added";
    case "business.suspend":
      return kind === "restore" ? "Business restored" : "Business suspended";
    case "data.delete":
      return "Data deletion changed";
    case "withdrawals.freeze":
      return "Withdrawals frozen or unfrozen";
    case "wallet.correct":
      return "Wallet corrected";
    case "impersonate":
      return "Fowlex looked as the business";
    default:
      return action;
  }
}

const TONES: Record<string, TimelineEntry["tone"]> = {
  "refund.issue": "warning",
  "business.suspend": "danger",
  "data.delete": "danger",
  "withdrawals.freeze": "warning",
  "notes.write": "neutral",
  "deal.create": "brand",
};

/**
 * A page of everything that happened to a business, newest first, with the total: every change
 * Fowlex's staff made in the console (with who and why), its payments to Fowlex (paid, failed,
 * refunded), its invoices, its support messages, and its sign-up. Each source is read newest first
 * only as far as the page reaches, and the four are merged.
 */
export async function businessTimeline(id: string, ask: Partial<PageAsk> = {}): Promise<Paged<TimelineEntry>> {
  await connectDb();
  const want = { page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE };
  // The newest rows of each source that could be on this page.
  const reach = skipOf(want) + want.size;
  return asPlatform(async () => {
    const business = await businessOrNotFound(id);
    const businessId = business._id;
    const paid = { businessId, kind: "subscription" as const, status: { $ne: "pending" as const } };
    const [audits, payments, invoices, support, ...counts] = await Promise.all([
      AdminAuditModel.find({ "target.businessId": businessId }).sort({ at: -1, _id: -1 }).limit(reach).lean(),
      BillingPaymentModel.find(paid).sort({ createdAt: -1, _id: -1 }).limit(reach).lean(),
      BillingInvoiceModel.find({ businessId }, { number: 1, totalKobo: 1, issuedAt: 1 })
        .sort({ issuedAt: -1, _id: -1 })
        .limit(reach)
        .lean(),
      SupportRequestModel.find({ businessId }, { number: 1, topic: 1, name: 1, createdAt: 1 })
        .sort({ createdAt: -1, _id: -1 })
        .limit(reach)
        .lean(),
      AdminAuditModel.countDocuments({ "target.businessId": businessId }),
      BillingPaymentModel.countDocuments(paid),
      BillingInvoiceModel.countDocuments({ businessId }),
      SupportRequestModel.countDocuments({ businessId }),
    ]);
    const naira = (kobo: number) => `₦${(kobo / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
    const entries: TimelineEntry[] = [
      ...audits.map((a) => ({
        id: `audit-${String(a._id)}`,
        at: new Date(a.at).toISOString(),
        title: consoleTitle(a.action, a.kind ?? null),
        detail: a.reason,
        actor: `${a.adminName} (Fowlex)`,
        tone: TONES[a.action] ?? "info",
        kind: "console" as const,
      })),
      ...payments.map((p) => ({
        id: `payment-${String(p._id)}`,
        at: new Date(p.paidAt ?? p.createdAt).toISOString(),
        title:
          p.status === "failed"
            ? `Charge of ${naira(p.amountKobo)} failed`
            : p.status === "refunded"
              ? `Payment of ${naira(p.amountKobo)}, refunded`
              : `Paid ${naira(p.amountKobo)}`,
        detail: p.status === "failed" ? p.failure : p.reference,
        actor: "Paystack",
        tone: (p.status === "failed"
          ? "danger"
          : p.status === "refunded"
            ? "warning"
            : "success") as TimelineEntry["tone"],
        kind: "payment" as const,
      })),
      ...invoices.map((i) => ({
        id: `invoice-${String(i._id)}`,
        at: new Date(i.issuedAt).toISOString(),
        title: `Invoice ${i.number} issued`,
        detail: naira(i.totalKobo),
        actor: "Fowlex",
        tone: "neutral" as const,
        kind: "invoice" as const,
      })),
      ...support.map((s) => ({
        id: `support-${String(s._id)}`,
        at: new Date(s.createdAt).toISOString(),
        title: `Wrote to Fowlex (${s.number})`,
        detail: SUPPORT_TOPICS[s.topic as SupportTopic],
        actor: s.name,
        tone: "brand" as const,
        kind: "support" as const,
      })),
      // When it signed up (older records may not say).
      ...(business.createdAt
        ? [
            {
              id: `business-${String(businessId)}`,
              at: new Date(business.createdAt).toISOString(),
              title: "Signed up",
              detail: "",
              actor: "",
              tone: "success" as const,
              kind: "business" as const,
            },
          ]
        : []),
    ];
    const total = counts.reduce((n, c) => n + c, 0) + (business.createdAt ? 1 : 0);
    const sorted = entries.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    return pagedOf(sorted.slice(skipOf(want), reach), total, want);
  });
}
