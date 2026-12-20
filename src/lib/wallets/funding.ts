import "server-only";

import { createHash, randomUUID } from "node:crypto";

import type { Types } from "mongoose";

import { credit } from "./ledger";
import { businessWallet, businessWalletsTotal, platformWallet, walletMode } from "./service";
import { adminAction, REASON_MIN } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { connectDb } from "@/lib/db";
import { appOrigin, sendFowlexTemplate } from "@/lib/emails/send";
import { walletFunded } from "@/lib/emails/templates";
import { formatMoney } from "@/lib/money";
import type { MoneyRegion } from "@/lib/money/countries";
import { regionOfBusiness } from "@/lib/money/region";
import { ALL_BUSINESSES } from "@/lib/tenancy/context";
import { AuditLogModel } from "@/models/audit-log";
import { BusinessModel } from "@/models/business";
import { UserModel } from "@/models/user";
import type { WalletMode } from "@/models/wallet";
import { WalletModel } from "@/models/wallet";
import { type WalletTransactionDoc, WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * Fowlex funds a business's wallet from its own money (5.14): staff with `wallet.fund` (super admin,
 * treasury) add an amount, with a reason and the business's name typed, from the business page's
 * Wallet tab or Treasury.
 *
 * The money is already in Fowlex's Paystack balance, so the platform wallet doesn't move: it's one
 * business credit, category `funding`, from Fowlex. What businesses hold rises by the amount and
 * `ours` (platform − held) falls by it, so it's never more than `ours` less what the platform
 * wallet already sets aside (Fowlex's own withdrawals and refunds on their way): checked first, and
 * again inside the transaction, where the platform wallet is claimed (its version moves, never its
 * money) so two fundings at once (or one and an own withdrawal) run one after the other.
 *
 * Each console request has its own key: the same key again (a double click) funds once and
 * returns that line. The line names who funded it and why; the console's audit log keeps it too.
 * The owners are emailed, and the business's activity log says so, with an optional message to them
 * (`message`); the reason never leaves Fowlex. The money is the business's
 * like any other: spent from the wallet, or withdrawn.
 */

const KEY_RE = /^[A-Za-z0-9-]{8,64}$/;

/** The longest message to the owner a funding may carry. */
export const MESSAGE_MAX = 300;

/** A funding's reference, from its console key: the same request never books twice. */
export const fundingReference = (key: string) =>
  `fwx-fund-${createHash("sha256").update(key).digest("hex").slice(0, 24)}`;

/** The most Fowlex can fund now in a region: ours, less what the platform wallet sets aside. */
export async function fundingRoom(region: MoneyRegion, mode: WalletMode = walletMode()) {
  const [platform, businesses] = await Promise.all([
    platformWallet(region, { mode }),
    businessWalletsTotal(region, mode),
  ]);
  const ours = platform.balance - businesses.balance;
  return { ours, setAside: platform.held, limit: Math.max(0, ours - platform.held) };
}

function aboveRoom(amount: number, limit: number, currency: string) {
  if (amount <= limit) return;
  throw new HttpError(
    409,
    "above_ours",
    limit > 0
      ? `That's more than Fowlex's own money: at most ${formatMoney(limit, currency)} can be given now. What businesses hold is theirs.`
      : "Fowlex has nothing of its own to give now: everything in Paystack is held for businesses.",
    "amountKobo",
  );
}

export type Funded = { reference: string; amountKobo: number; currency: string; balanceAfter: number; again: boolean };

const fundedOf = (line: WalletTransactionDoc, again: boolean): Funded => ({
  reference: line.reference,
  amountKobo: line.amount,
  currency: line.currency,
  balanceAfter: line.balanceAfter ?? 0,
  again,
});

/**
 * Funds a business's wallet: `{ key, amountKobo, reason, confirm }` (`confirm`, the business's name
 * typed). See the top of this file.
 */
export async function fundBusinessWallet(businessId: string, input: Record<string, unknown>) {
  const admin = currentAdmin();
  if (!admin) throw new HttpError(401, "unauthenticated", "Sign in first.");
  if (!canAdmin(admin.role, "wallet.fund")) throw new HttpError(403, "forbidden", "Your role can't do this.");
  const key = typeof input.key === "string" ? input.key : "";
  if (!KEY_RE.test(key)) throw new HttpError(400, "invalid", "Start the funding again.", "key");
  await connectDb();
  const business = await BusinessModel.findOne({ _id: businessId }, { name: 1, status: 1 })
    .setOptions(ALL_BUSINESSES)
    .lean();
  if (!business) throw new HttpError(404, "not_found", "That business doesn't exist.");
  if (business.status === "closed")
    throw new HttpError(409, "business_closed", "This business is closed: its wallet can't be funded.");
  const region = await regionOfBusiness(businessId);
  const mode = walletMode();
  const reference = fundingReference(key);

  // The same request again: the funding it made.
  const wallet = await businessWallet(businessId, { region, mode });
  const again = await findLine(wallet._id, reference);
  if (again) return fundedOf(again, true);

  const amount = input.amountKobo;
  if (typeof amount !== "number" || !Number.isSafeInteger(amount) || amount < 1)
    throw new HttpError(400, "invalid_amount", "Enter how much to give.", "amountKobo");
  const reason = typeof input.reason === "string" ? input.reason.trim() : "";
  if (reason.length < REASON_MIN)
    throw new HttpError(400, "reason_required", `Say why, in at least ${REASON_MIN} characters.`, "reason");
  const typed = typeof input.confirm === "string" ? input.confirm.trim().toLowerCase() : "";
  if (typed !== business.name.trim().toLowerCase())
    throw new HttpError(400, "confirm", `Type ${business.name} to confirm.`, "confirm");
  // For the owners (their email and activity line), unlike the reason, which stays in the audit log.
  const message = typeof input.message === "string" ? input.message.trim() : "";
  if (message.length > MESSAGE_MAX)
    throw new HttpError(400, "invalid", `Keep the message to the owner under ${MESSAGE_MAX} characters.`, "message");
  aboveRoom(amount, (await fundingRoom(region, mode)).limit, region.currency);

  let line: WalletTransactionDoc;
  try {
    line = await adminAction(
      {
        action: "wallet.fund",
        kind: "fund",
        target: { businessId, type: "wallet", id: wallet._id },
        reason,
        before: { balance: wallet.balance },
        after: (l: WalletTransactionDoc) => ({ amountKobo: amount, balance: l.balanceAfter, reference }),
      },
      async (session) => {
        // Claims the platform wallet (its version, never its money): a second funding, or an own
        // withdrawal, at the same time waits for this one, and then sees what it took.
        const platform = await platformWallet(region, { mode, session });
        await WalletModel.updateOne({ _id: platform._id }, { $inc: { version: 1 } }, { session, ...ALL_BUSINESSES });
        const claimed = await WalletModel.findOne({ _id: platform._id }, { balance: 1, held: 1 })
          .setOptions(ALL_BUSINESSES)
          .session(session)
          .lean();
        const businesses = await businessWalletsTotal(region, mode, session);
        aboveRoom(amount, claimed!.balance - businesses.balance - claimed!.held, region.currency);
        return credit(
          wallet,
          {
            currency: region.currency,
            amount,
            category: "funding",
            purpose: "From Fowlex",
            counterparty: { name: "Fowlex" },
            details: { reason, by: admin.name, key, ...(message && { message }) },
          },
          { reference, actor: { type: "platform_user", id: admin.id, name: admin.name }, session },
        );
      },
    );
  } catch (error) {
    // The same key at the same moment (a double click): the other one funded it.
    const made =
      error instanceof HttpError && error.code === "duplicate_reference" && (await findLine(wallet._id, reference));
    if (made) return fundedOf(made, true);
    throw error;
  }
  await tellOwners(businessId, business.name, line, message);
  return fundedOf(line, false);
}

const findLine = (walletId: Types.ObjectId, reference: string) =>
  WalletTransactionModel.findOne({ walletId, reference }).setOptions(ALL_BUSINESSES).lean<WalletTransactionDoc>();

/** The owners hear it by email, from Fowlex, and the business's activity log says so. Never throws. */
async function tellOwners(businessId: string, name: string, line: WalletTransactionDoc, message: string) {
  const money = formatMoney(line.amount, line.currency);
  try {
    await AuditLogModel.insertMany([
      {
        businessId,
        farmId: null,
        actorId: null,
        actorName: "Fowlex",
        origin: "system",
        opId: randomUUID(),
        action: "event",
        event: "wallet_funded",
        model: "Wallet",
        docId: line.walletId,
        label: message ? `${money} added to the wallet: ${message}` : `${money} added to the wallet`,
        refs: {},
        changes: [],
      },
    ] as never[]);
  } catch (error) {
    console.error("[wallets] logging a funding", businessId, error);
  }
  const origin = appOrigin();
  const owners = await UserModel.find({ businessId, role: "owner", status: "active" }, { email: 1, name: 1 }).lean();
  for (const owner of owners)
    await sendFowlexTemplate(
      owner.email,
      walletFunded({
        name: owner.name,
        business: name,
        amount: line.amount,
        currency: line.currency,
        message,
        link: `${origin}/wallet`,
      }),
      { origin },
    ).catch((error) => console.error("[wallets] funding email", businessId, error));
}
