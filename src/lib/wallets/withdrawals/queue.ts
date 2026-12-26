import "server-only";

import { Types } from "mongoose";

import { currentAdmin } from "@/lib/admin/context";
import { canAdmin } from "@/lib/admin/permissions";
import { connectDb } from "@/lib/db";
import { PAGE_SIZE, type PageAsk, type Paged, pagedOf, skipOf } from "@/lib/paging";
import { asPlatform } from "@/lib/tenancy/context";
import { BusinessModel } from "@/models/business";
import { WalletSecurityModel } from "@/models/wallet-security";
import { WithdrawalModel } from "@/models/withdrawal";

import { type WithdrawalRules, allWithdrawalRules, platformSettings } from "./rules";
import { type Lean, type WithdrawalView, withdrawalView } from "./views";

// ——— Fowlex's console ———

export type QueueRow = WithdrawalView & { businessId: string; businessName: string; frozen: boolean };

export type FrozenBusiness = { businessId: string; businessName: string; at: string; byName: string; reason: string };
export type WithdrawalQueue = {
  /** What waits for review, oldest first. */
  review: Paged<QueueRow>;
  /** The latest decided or on their way, newest first. */
  recent: Paged<QueueRow>;
  frozenAll: { at: string; byName: string; reason: string } | null;
  /** Businesses frozen one by one, the latest first. */
  frozenBusinesses: Paged<FrozenBusiness>;
  rules: WithdrawalRules[];
  can: { review: boolean; freeze: boolean };
};
/** Which page of each of the Withdrawals page's lists. */
export type QueueAsk = { review?: Partial<PageAsk>; recent?: Partial<PageAsk>; frozen?: Partial<PageAsk> };

async function namesOf(ids: string[]) {
  const businesses = await asPlatform(() =>
    BusinessModel.find({ _id: { $in: ids.map((id) => new Types.ObjectId(id)) } }, { name: 1 }).lean(),
  );
  return new Map(businesses.map((b) => [String(b._id), b.name]));
}

const FROZEN = { "frozen.at": { $exists: true } };
const asked = (ask: Partial<PageAsk> = {}): PageAsk => ({ page: ask.page ?? 1, size: ask.size ?? PAGE_SIZE });

/**
 * The console's Withdrawals page: a page each of what waits for review, the latest and the
 * businesses frozen, each with its total; whether every business is frozen; and the rules.
 */
export async function withdrawalQueue(ask: QueueAsk = {}): Promise<WithdrawalQueue> {
  await connectDb();
  const want = { review: asked(ask.review), recent: asked(ask.recent), frozen: asked(ask.frozen) };
  const waiting = { status: "review" as const };
  const decided = { status: { $ne: "review" as const } };
  const [review, reviewTotal, recent, recentTotal, settings, frozen, frozenTotal] = await asPlatform(() =>
    Promise.all([
      WithdrawalModel.find(waiting)
        .sort({ createdAt: 1, _id: 1 })
        .skip(skipOf(want.review))
        .limit(want.review.size)
        .lean<Lean[]>(),
      WithdrawalModel.countDocuments(waiting),
      WithdrawalModel.find(decided)
        .sort({ createdAt: -1, _id: -1 })
        .skip(skipOf(want.recent))
        .limit(want.recent.size)
        .lean<Lean[]>(),
      WithdrawalModel.countDocuments(decided),
      platformSettings(),
      WalletSecurityModel.find(FROZEN, { businessId: 1, frozen: 1 })
        .sort({ "frozen.at": -1, _id: -1 })
        .skip(skipOf(want.frozen))
        .limit(want.frozen.size)
        .lean(),
      WalletSecurityModel.countDocuments(FROZEN),
    ]),
  );
  const onPage = [...new Set([...review, ...recent].map((w) => String(w.businessId)))];
  const [names, frozenNow] = await Promise.all([
    namesOf([...new Set([...onPage, ...frozen.map((f) => String(f.businessId))])]),
    // Which of the withdrawals' businesses are frozen, wherever they are in the frozen list.
    asPlatform(() =>
      WalletSecurityModel.find(
        { businessId: { $in: onPage.map((id) => new Types.ObjectId(id)) }, ...FROZEN },
        { businessId: 1 },
      ).lean(),
    ),
  ]);
  const frozenIds = new Set(frozenNow.map((f) => String(f.businessId)));
  const row = (w: Lean): QueueRow => ({
    ...withdrawalView(w),
    businessId: String(w.businessId),
    businessName: names.get(String(w.businessId)) ?? "",
    frozen: frozenIds.has(String(w.businessId)),
  });
  const admin = currentAdmin();
  const all = settings?.withdrawalsFrozen;
  return {
    review: pagedOf(review.map(row), reviewTotal, want.review),
    recent: pagedOf(recent.map(row), recentTotal, want.recent),
    frozenAll: all ? { at: all.at.toISOString(), byName: all.byName as string, reason: all.reason as string } : null,
    frozenBusinesses: pagedOf(
      frozen.map((f) => ({
        businessId: String(f.businessId),
        businessName: names.get(String(f.businessId)) ?? "",
        at: f.frozen!.at.toISOString(),
        byName: f.frozen!.byName as string,
        reason: f.frozen!.reason as string,
      })),
      frozenTotal,
      want.frozen,
    ),
    rules: await allWithdrawalRules(),
    can: {
      review: !!admin && canAdmin(admin.role, "withdrawal.review"),
      freeze: !!admin && canAdmin(admin.role, "withdrawals.freeze"),
    },
  };
}
