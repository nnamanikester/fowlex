import "server-only";

import { type ClientSession, Types } from "mongoose";

import { type WaitingMoney, waitingMoney } from "./checks";
import { credit, debit, hold, release, settle, transactionsOf } from "./ledger";
import { position } from "./platform";
import { businessWallet, platformWallet, walletMode } from "./service";
import { adminAction } from "@/lib/admin/audit";
import { currentAdmin } from "@/lib/admin/context";
import { canAdmin } from "@/lib/admin/permissions";
import { HttpError } from "@/lib/auth/guard";
import { validateTopUp } from "@/lib/balance/rules";
import { connectDb } from "@/lib/db";
import { formatNaira } from "@/lib/money";
import { paystackMode } from "@/lib/paystack/client";
import { topUpSimulator } from "@/lib/paystack/simulator";
import { getBalance, type LedgerRow, readLedger, recentLedger } from "@/lib/paystack/transfers";
import { ALL_BUSINESSES, asPlatform } from "@/lib/tenancy/context";
import { BalanceEntryModel } from "@/models/balance-entry";
import { PaystackAccountModel } from "@/models/paystack-account";
import { type TreasuryDoc, TreasuryModel } from "@/models/treasury";
import { type WalletMode, WalletModel } from "@/models/wallet";
import { type WalletTransactionDoc, WalletTransactionModel } from "@/models/wallet-transaction";

/**
 * Fowlex's Paystack account and its mirror, the platform wallet, for the console's Treasury page:
 * Paystack's live balance beside the platform wallet (the difference should be ₦0), both ledgers,
 * the top-up account for funding it, and the one-time "Open the wallets".
 *
 * Fowlex's Paystack account is Nigerian: its balance is in naira, so the platform wallet it mirrors
 * is NG/NGN. Paystack's test keys and the simulator share the test wallets.
 */
export const PAYSTACK_REGION = Object.freeze({ countryCode: "NG", currency: "NGN" });

/** The Paystack modes that kept a farm's Balance book, by the wallet mode they now belong to. */
const BOOK_MODES: Record<WalletMode, ("live" | "test" | "simulated")[]> = {
  live: ["live"],
  test: ["test", "simulated"],
};

/** Money Fowlex itself put into its Paystack balance: a top-up from a bank, as Paystack's ledger says. */
export const isFunding = (row: Pick<LedgerRow, "differenceKobo" | "model" | "reason">) =>
  row.differenceKobo > 0 && /top.?up|external|funding/i.test(`${row.model} ${row.reason}`);

function paystackOn() {
  const mode = paystackMode();
  if (mode === "off")
    throw new HttpError(503, "paystack_off", "Payments aren't set up yet: add the Paystack secret key.");
  return mode;
}

const stateOf = (mode: WalletMode, session?: ClientSession) =>
  TreasuryModel.findOne({ mode })
    .session(session ?? null)
    .lean<TreasuryDoc>();

/** Opened: Fowlex's Paystack money is in the wallets for this mode, so funding is booked as it comes. */
export async function walletsOpened(mode: WalletMode = walletMode()) {
  await connectDb();
  return !!(await TreasuryModel.exists({ mode, opening: { $ne: null } }));
}

/**
 * The business whose Paystack book the money in Fowlex's Paystack was before wallets: the one that
 * kept the farm's Balance page (its PaystackAccount, opened, or its BalanceEntry rows) in this
 * mode. Found by the records, never by name; refused when more than one business kept one.
 */
export async function bookOwner(mode: WalletMode): Promise<string | null> {
  await connectDb();
  const modes = BOOK_MODES[mode];
  const [accounts, entries] = await asPlatform(() =>
    Promise.all([
      PaystackAccountModel.distinct("businessId", { mode: { $in: modes }, openedAt: { $ne: null } }),
      BalanceEntryModel.distinct("businessId", { mode: { $in: modes } }),
    ]),
  );
  const owners = [...new Set([...accounts, ...entries].map(String))];
  if (owners.length > 1)
    throw new HttpError(
      409,
      "several_books",
      `${owners.length} businesses kept a Paystack book in ${mode} mode, so whose money it was isn't clear. Ask an engineer to settle it before opening the wallets.`,
    );
  return owners[0] ?? null;
}

export type LedgerLine = {
  id: string;
  at: string;
  direction: "credit" | "debit";
  amountKobo: number;
  chargeKobo: number;
  category: string;
  status: string;
  purpose: string;
  reference: string;
};

export type PaystackLine = { id: string; at: string; differenceKobo: number; balanceKobo: number; reason: string };

export type TreasuryView = {
  mode: WalletMode;
  paystack: "live" | "test" | "simulated" | "off";
  currency: string;
  /** Paystack's balance now, read live; null when Paystack isn't set up or didn't answer. */
  paystackKobo: number | null;
  paystackError: string | null;
  platformKobo: number;
  /** Paystack less the platform wallet: ₦0 when the mirror holds. Null without Paystack's figure. */
  differenceKobo: number | null;
  heldKobo: number;
  oursKobo: number;
  /** What businesses have set aside for money on its way out (inside `heldKobo`). */
  inFlightKobo: number;
  /** The last reconcile of Paystack's ledger against the platform wallet (src/lib/wallets/reconcile.ts). */
  reconcile: Reconciled | null;
  opening: {
    at: string;
    byName: string;
    paystackKobo: number;
    businessId: string | null;
    businessKobo: number;
  } | null;
  syncedAt: string | null;
  funding: { bankName: string; accountNumber: string; accountName: string } | null;
  paystackLedger: PaystackLine[];
  platformLedger: LedgerLine[];
  /** Payments, top-ups and transfers still waiting for Paystack's word, oldest first. */
  waiting: WaitingMoney[];
  can: { open: boolean; change: boolean; testMoney: boolean; check: boolean };
};

/** The last reconcile, as reconcile.ts keeps it (its type, without importing it here). */
export type Reconciled = {
  at: string;
  mode: WalletMode;
  paystackKobo: number;
  platformKobo: number;
  differenceKobo: number;
  matched: number;
  ledgerMatches: boolean;
  differences: {
    key: string;
    label: string;
    paystackKobo: number;
    platformKobo: number;
    differenceKobo: number;
    paystackRows: { id: string; at: string; differenceKobo: number; reason: string }[];
    platformLines: { id: string; at: string; netKobo: number; purpose: string; reference: string }[];
  }[];
};

const line = (t: WalletTransactionDoc): LedgerLine => ({
  id: String(t._id),
  at: t.createdAt.toISOString(),
  direction: t.direction,
  amountKobo: t.amount,
  chargeKobo: t.charge ?? 0,
  category: t.category,
  status: t.status,
  purpose: t.purpose ?? "",
  reference: t.reference,
});

/** Everything the Treasury page shows, read now (Paystack's balance and ledger live). */
export async function treasuryView(): Promise<TreasuryView> {
  await connectDb();
  const mode = walletMode();
  const paystack = paystackMode();
  const [state, pos, platform] = await Promise.all([
    stateOf(mode),
    position(PAYSTACK_REGION, mode),
    platformWallet(PAYSTACK_REGION, { mode }),
  ]);
  let paystackKobo: number | null = null;
  let paystackError: string | null = null;
  let paystackLedger: PaystackLine[] = [];
  if (paystack !== "off") {
    try {
      paystackKobo = await getBalance();
      paystackLedger = (await recentLedger(50)).map((r) => ({
        id: r.id,
        at: r.at.toISOString(),
        differenceKobo: r.differenceKobo,
        balanceKobo: r.balanceKobo,
        reason: r.reason || r.model,
      }));
    } catch (error) {
      paystackError = (error as Error).message;
    }
  } else paystackError = "Payments aren't set up yet: add the Paystack secret key.";
  const admin = currentAdmin();
  const opened = !!state?.opening;
  return {
    mode,
    paystack,
    currency: PAYSTACK_REGION.currency,
    paystackKobo,
    paystackError,
    platformKobo: pos.platform,
    differenceKobo: paystackKobo === null ? null : paystackKobo - pos.platform,
    heldKobo: pos.held,
    oursKobo: pos.ours,
    inFlightKobo: pos.inFlight,
    reconcile: (state?.reconcile as Reconciled | null) ?? null,
    opening: state?.opening
      ? {
          at: state.opening.at.toISOString(),
          byName: state.opening.byName ?? "",
          paystackKobo: state.opening.paystackKobo,
          businessId: state.opening.businessId ? String(state.opening.businessId) : null,
          businessKobo: state.opening.businessKobo ?? 0,
        }
      : null,
    syncedAt: state?.syncedAt ? state.syncedAt.toISOString() : null,
    funding: state?.funding
      ? {
          bankName: state.funding.bankName,
          accountNumber: state.funding.accountNumber,
          accountName: state.funding.accountName,
        }
      : null,
    paystackLedger,
    platformLedger: (await transactionsOf(platform._id, 50)).map(line),
    waiting: await waitingMoney(),
    can: {
      check: !!admin && canAdmin(admin.role, "payments.check"),
      open: admin?.role === "super_admin" && !opened && paystack !== "off",
      change: !!admin && canAdmin(admin.role, "wallet.correct"),
      testMoney: !!admin && canAdmin(admin.role, "wallet.correct") && paystack === "simulated",
    },
  };
}

const reasonOf = (input: Record<string, unknown>) => (typeof input.reason === "string" ? input.reason : "");

/**
 * Opens the wallets, once per mode (super admin, with a reason, audited): reads Paystack's live
 * balance, then in one transaction sets the platform wallet to it (an `adjustment` for the
 * difference from what it held) and opens the wallet of the business that kept the Paystack book
 * at what Paystack held beyond what businesses' wallets already hold ("Opening balance: money in
 * Paystack before wallets"), so Fowlex's own money starts at ₦0. Refused a second time.
 */
export async function openWallets(input: Record<string, unknown>, now = new Date()) {
  const admin = currentAdmin();
  if (admin?.role !== "super_admin") throw new HttpError(403, "forbidden", "Only a super admin opens the wallets.");
  await connectDb();
  paystackOn();
  const mode = walletMode();
  if (await walletsOpened(mode)) throw already(mode);
  const owner = await bookOwner(mode);
  // Paystack is read before the transaction: a call to Paystack can't be inside one.
  const paystackKobo = await getBalance();
  const reference = `opening:${mode}`;
  try {
    return await adminAction(
      {
        action: "wallet.correct",
        kind: "opening",
        target: { businessId: owner, type: "treasury", id: mode },
        reason: reasonOf(input),
        before: null,
        after: (r: { opening: unknown }) => r.opening,
      },
      async (session) => {
        const platform = await platformWallet(PAYSTACK_REGION, { mode, session });
        const [held] = await WalletModel.aggregate<{ balance: number }>([
          {
            $match: {
              ownerType: "business",
              countryCode: PAYSTACK_REGION.countryCode,
              currency: PAYSTACK_REGION.currency,
              mode,
            },
          },
          { $group: { _id: null, balance: { $sum: "$balance" } } },
        ]).session(session);
        const heldBeforeKobo = held?.balance ?? 0;
        const businessKobo = owner ? Math.max(0, paystackKobo - heldBeforeKobo) : 0;
        const opening = {
          at: now,
          byName: admin.name,
          paystackKobo,
          platformBeforeKobo: platform.balance,
          heldBeforeKobo,
          businessId: owner ? new Types.ObjectId(owner) : null,
          businessKobo,
        };
        // Claimed first: the unique mode means a second opening (or two at once) fails here.
        const claimed = await TreasuryModel.findOneAndUpdate(
          { mode, opening: null },
          { $set: { opening, readUpTo: now, syncedAt: now, paystackKobo } },
          { upsert: true, session, returnDocument: "after" },
        );
        if (!claimed?.opening) throw already(mode);
        const actor = { type: "platform_user" as const, id: admin.id, name: admin.name };
        const difference = paystackKobo - platform.balance;
        const leg = {
          currency: PAYSTACK_REGION.currency,
          category: "adjustment" as const,
          purpose: "Opening balance: Paystack's balance when the wallets opened",
          details: { opening: true, paystackKobo, platformBeforeKobo: platform.balance },
        };
        if (difference > 0) await credit(platform, { ...leg, amount: difference }, { reference, actor, session });
        if (difference < 0) await debit(platform, { ...leg, amount: -difference }, { reference, actor, session });
        if (owner && businessKobo > 0)
          await credit(
            await businessWallet(owner, { region: PAYSTACK_REGION, mode, session }),
            {
              currency: PAYSTACK_REGION.currency,
              amount: businessKobo,
              category: "adjustment",
              purpose: "Opening balance: money in Paystack before wallets",
              details: { opening: true, paystackKobo, heldBeforeKobo },
            },
            { reference, actor, session },
          );
        return { mode, opening: { ...opening, businessId: owner } };
      },
    );
  } catch (error) {
    if ((error as { code?: number | string }).code === 11000) throw already(mode);
    throw error;
  }
}

const already = (mode: WalletMode) =>
  new HttpError(409, "already_open", `The ${mode} wallets are open already. They're opened once.`);

/**
 * Brings the platform wallet up to Paystack's ledger: money Fowlex put into its Paystack balance
 * (a top-up) since it last looked is credited to the platform wallet as `funding`, once per ledger
 * row; everything else on the ledger was booked by the flow that moved it. Before the wallets are
 * open, only Paystack's balance is noted (the opening takes in whatever came before). For the
 * webhook, the daily job and the page's Check now. What it funded, in minor units.
 */
export async function syncTreasury(now = new Date()) {
  await connectDb();
  if (paystackMode() === "off") return { opened: false, funded: [] as number[] };
  const mode = walletMode();
  const state = await stateOf(mode);
  const funded: number[] = [];
  if (state?.opening) {
    const from = state.readUpTo ?? state.opening.at;
    const rows = (await readLedger(from)).filter((r) => r.at > state.opening!.at);
    const platform = await platformWallet(PAYSTACK_REGION, { mode });
    for (const row of rows.filter(isFunding)) {
      try {
        await credit(
          platform,
          {
            currency: PAYSTACK_REGION.currency,
            amount: row.differenceKobo,
            category: "funding",
            purpose: "Funding: money put into Fowlex's Paystack balance",
            paystack: { reference: null, transactionId: row.modelRow },
            details: { ledgerId: row.id, model: row.model, reason: row.reason },
          },
          { reference: `ledger:${row.id}` },
        );
        funded.push(row.differenceKobo);
      } catch (error) {
        // Booked already (read twice, or two syncs at once).
        if ((error as HttpError).code !== "duplicate_reference") throw error;
      }
    }
    const newest = rows.at(-1)?.at;
    if (newest && (!state.readUpTo || newest > state.readUpTo))
      await TreasuryModel.updateOne({ mode }, { $set: { readUpTo: newest } });
  }
  await TreasuryModel.updateOne(
    { mode },
    { $set: { syncedAt: now, paystackKobo: await getBalance() } },
    { upsert: true },
  );
  return { opened: !!state?.opening, funded };
}

/** Saves the top-up account the Paystack Dashboard shows, for this mode (wallet.correct, with a reason). */
export async function saveFundingAccount(input: Record<string, unknown>) {
  await connectDb();
  const mode = walletMode();
  const v = { bankName: input.bankName, accountNumber: input.accountNumber, accountName: input.accountName };
  const typed = Object.fromEntries(Object.entries(v).map(([k, x]) => [k, typeof x === "string" ? x : ""]));
  const errors = validateTopUp(typed);
  const first = Object.entries(errors)[0];
  if (first) throw new HttpError(400, "invalid", first[1]!, first[0]);
  const funding = {
    bankName: typed.bankName.trim(),
    accountNumber: typed.accountNumber.replace(/\s/g, ""),
    accountName: typed.accountName.trim(),
  };
  const before = (await stateOf(mode))?.funding ?? null;
  await adminAction(
    {
      action: "wallet.correct",
      kind: "funding_account",
      target: { type: "treasury", id: mode },
      reason: reasonOf(input),
      before,
      after: funding,
    },
    (session) => TreasuryModel.updateOne({ mode }, { $set: { funding } }, { upsert: true, session }),
  );
  return funding;
}

/**
 * Test money into Fowlex's Paystack balance (the simulator only: Paystack's test mode has no API
 * for it), booked on the platform wallet as funding when the wallets are open.
 */
export async function addTestFunding(amountKobo: unknown) {
  const mode = paystackOn();
  if (mode !== "simulated")
    throw new HttpError(
      409,
      mode === "live" ? "live" : "paystack_test",
      mode === "live"
        ? "This is the live balance: fund it with real money."
        : "With Paystack's test keys, top up from Paystack's test Dashboard (Balance, then Top up), then Check now.",
    );
  if (
    typeof amountKobo !== "number" ||
    !Number.isInteger(amountKobo) ||
    amountKobo < 100 ||
    amountKobo > 100_000_000_00
  )
    throw new HttpError(
      400,
      "invalid_amount",
      `Enter an amount from ₦1 to ${formatNaira(100_000_000_00)}.`,
      "amountKobo",
    );
  topUpSimulator(amountKobo);
  return syncTreasury();
}

/**
 * Fowlex's refund of a subscription payment leaves its Paystack balance: once the wallets are open,
 * it's held on the platform wallet first (refused when the mirror says Paystack can't cover it),
 * then settled when Paystack takes the refund, or let go when it refuses. Before the wallets open,
 * nothing: the opening reads Paystack's balance after it.
 */
export async function holdRefund(
  {
    reference,
    amountKobo,
    purpose,
    paymentReference,
  }: { reference: string; amountKobo: number; purpose: string; paymentReference?: string },
  session: ClientSession,
) {
  const mode = walletMode();
  if (!(await TreasuryModel.exists({ mode, opening: { $ne: null } }).session(session))) return null;
  const platform = await platformWallet(PAYSTACK_REGION, { mode, session });
  return hold(
    platform,
    {
      currency: PAYSTACK_REGION.currency,
      amount: amountKobo,
      category: "subscription",
      purpose,
      // Paystack's ledger names a refund by the payment it refunds: reconciling matches them there.
      paystack: { reference: paymentReference ?? null },
    },
    { reference, session },
  );
}

async function refundLine(reference: string) {
  return WalletTransactionModel.findOne({ reference, ownerType: "platform", status: "processing" })
    .setOptions(ALL_BUSINESSES)
    .lean<WalletTransactionDoc>();
}

/** Paystack took the refund: the held money leaves the platform wallet. */
export async function settleRefund(reference: string) {
  const held = await refundLine(reference);
  if (held) await settle(held._id);
}

/** Paystack refused the refund: the held money is the platform's again. */
export async function releaseRefund(reference: string, failure: string) {
  const held = await refundLine(reference);
  if (held) await release(held._id, { failure: failure.slice(0, 300) });
}
