"use client";

import * as React from "react";
import { CircleCheck, Clock, RefreshCw, Scale } from "lucide-react";

import { FundBusinessSheet } from "./fund-business-sheet";
import { BankSheet, bankLine, OwnMoneyCard, PinSheet, useOwnWithdrawal, WithdrawSheet } from "./own-withdrawal-panel";
import { ReconcilePanel } from "./reconcile-panel";
import { useConsole } from "../../../_components/console-context";
import { done } from "@/components/kit/notify";
import { Field, FormAlert } from "@/components/auth";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { PageHeader, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Sheet } from "@/components/ui/sheet";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";
import type { Checked } from "@/lib/wallets/checks";
import type { TreasuryView } from "@/lib/wallets/treasury";

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const STATUS: Record<string, string> = {
  paid: "Paid: settled",
  expired: "Never paid: let go",
  waiting: "Still waiting",
  success: "Sent: settled",
  failed: "Failed: released",
  reversed: "Returned: reversed",
  pending: "Still on its way",
  otp: "Waiting for its OTP",
  error: "Paystack didn't answer: try again",
  missing: "Gone",
};

type Open = "withdraw" | "bank" | "pin" | "funding" | "fund" | "opening" | "test" | "waiting" | "reconcile" | null;

/**
 * The Treasury overview (plan step 7.6): the balance row, Paystack beside the platform wallet with
 * their difference (amber, with Reconcile, when it isn't nothing); what needs a look (money waiting
 * for Paystack, the reconcile); Fowlex's own money with one Withdraw; the accounts it uses, each with
 * Change; and both ledgers. Every change opens its own sheet.
 */
export function TreasuryBoard({ header }: { header?: React.ReactNode } = {}) {
  const [view, setView] = React.useState<TreasuryView | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const load = React.useCallback(async () => {
    try {
      setView(await authRequest<TreasuryView>("/api/treasury", "GET"));
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, []);
  React.useEffect(() => {
    let live = true;
    authRequest<TreasuryView>("/api/treasury", "GET")
      .then((v) => live && setView(v))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  return (
    <div className="space-y-6">
      {header ?? (
        <PageHeader
          title="Treasury"
          description="Fowlex's Paystack balance beside the platform wallet that mirrors it. The difference should be nothing."
        />
      )}
      {failure && <FormAlert title={failure.message} />}
      {view ? <Board view={view} reload={load} /> : !failure && <p className="text-sm text-fg-muted">Loading…</p>}
    </div>
  );
}

function Board({ view, reload }: { view: TreasuryView; reload: () => Promise<void> }) {
  const money = (m: number) => formatMoney(m, view.currency);
  const own = useOwnWithdrawal();
  const { can } = useConsole();
  const [open, setOpen] = React.useState<Open>(null);
  const close = () => setOpen(null);
  const both = async () => {
    await Promise.all([reload(), own.reload()]);
  };

  return (
    <>
      <Balances view={view} money={money} reload={reload} onReconcile={() => setOpen("reconcile")} />
      <NeedsALook view={view} money={money} onOpen={setOpen} />
      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)] lg:items-start">
        <OwnMoneyCard
          own={own.own}
          failure={own.failure}
          money={money}
          onWithdraw={() => setOpen("withdraw")}
          onPage={own.turn}
        />
        <Accounts view={view} own={own.own} money={money} onOpen={setOpen} />
      </div>
      {can("wallet.fund") && (
        <Panel
          label="Fund a business"
          title="Fund a business's wallet"
          description="Give a business money from Fowlex's own: it lands in its wallet, to spend or withdraw. The platform wallet doesn't change."
          actions={
            <Button variant="secondary" onClick={() => setOpen("fund")}>
              Fund a wallet
            </Button>
          }
        >
          <p className="text-sm text-fg-muted">
            Up to{" "}
            <span className="num font-semibold text-fg">
              {money(Math.max(0, own.own ? own.own.oursKobo - own.own.setAsideKobo : view.oursKobo))}
            </span>{" "}
            can be given now: Fowlex&apos;s own, less what&apos;s on its way out. Each needs a reason and the
            business&apos;s name typed.
          </p>
        </Panel>
      )}
      <Ledgers view={view} money={money} />
      <FundBusinessSheet
        open={open === "fund"}
        roomKobo={own.own ? own.own.oursKobo - own.own.setAsideKobo : view.oursKobo}
        onClose={close}
        onDone={async ({ amountKobo, business }) => {
          done(`${money(amountKobo)} added to ${business.name}'s wallet.`);
          await both();
        }}
      />

      {own.own && (
        <>
          <WithdrawSheet open={open === "withdraw"} own={own.own} money={money} onClose={close} onDone={both} />
          <BankSheet open={open === "bank"} own={own.own} onClose={close} onDone={own.reload} />
          <PinSheet open={open === "pin"} set={own.own.pinSet} onClose={close} onDone={own.reload} />
        </>
      )}
      <FundingSheet open={open === "funding"} view={view} onClose={close} onDone={reload} />
      <OpeningSheet open={open === "opening"} onClose={close} onDone={both} />
      <TestMoneySheet open={open === "test"} onClose={close} onDone={reload} />
      <Sheet
        open={open === "waiting"}
        onClose={close}
        title="Waiting for Paystack"
        subtitle="Payments, top-ups and transfers Paystack hasn't confirmed yet, oldest first. Check asks Paystack and settles each to match."
      >
        <Waiting view={view} money={money} onChecked={reload} />
      </Sheet>
      <Sheet
        open={open === "reconcile"}
        onClose={close}
        title="Reconcile"
        subtitle="Paystack's ledger against the platform wallet, row by row. Each difference is put right with a reason."
      >
        <ReconcilePanel view={view} money={money} onDone={reload} />
      </Sheet>
    </>
  );
}

function Balances({
  view,
  money,
  reload,
  onReconcile,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  reload: () => Promise<void>;
  onReconcile: () => void;
}) {
  const [syncing, setSyncing] = React.useState(false);
  const d = view.differenceKobo;
  const off = d !== null && d !== 0;
  return (
    <Panel
      label="Balances"
      title={`Balances (${view.mode})`}
      description={view.syncedAt ? `Paystack last checked ${when(view.syncedAt)}.` : "Paystack not checked yet."}
      actions={
        <Button
          size="sm"
          variant="secondary"
          loading={syncing}
          onClick={async () => {
            setSyncing(true);
            await authRequest("/api/treasury/sync", "POST").catch(() => undefined);
            await reload();
            setSyncing(false);
          }}
        >
          <RefreshCw /> Check Paystack now
        </Button>
      }
    >
      <dl className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <div>
          <dt className="text-xs font-semibold text-fg-muted">In Paystack now</dt>
          <dd className="num text-xl font-bold text-fg-heading">
            {view.paystackKobo === null ? "–" : money(view.paystackKobo)}
          </dd>
          <dd className="text-xs text-fg-muted">{view.paystackError ?? `${view.paystack} keys`}</dd>
        </div>
        <div>
          <dt className="text-xs font-semibold text-fg-muted">Platform wallet</dt>
          <dd className="num text-xl font-bold text-fg-heading">{money(view.platformKobo)}</dd>
          <dd className="text-xs text-fg-muted">Mirrors Paystack</dd>
        </div>
        <div
          className={cn(
            "-m-2 rounded-xl p-2",
            off && "border border-warning-line bg-warning-subtle",
            d === 0 && "border border-success-line bg-success-subtle",
          )}
        >
          <dt className="text-xs font-semibold text-fg-muted">Difference</dt>
          <dd className={cn("num text-xl font-bold", off ? "text-warning-fg" : "text-fg-heading")}>
            {d === null ? "–" : money(d)}
          </dd>
          <dd className={cn("text-xs", off ? "text-warning-fg" : d === 0 ? "text-success-fg" : "text-fg-muted")}>
            {d === 0
              ? "They match"
              : d === null
                ? "Paystack didn't answer"
                : `They don't match: Paystack has ${money(Math.abs(d))} ${d > 0 ? "more" : "less"}.`}
          </dd>
          {off && (
            <dd className="mt-2">
              <Button size="sm" variant="secondary" onClick={onReconcile}>
                <Scale aria-hidden /> Reconcile
              </Button>
            </dd>
          )}
        </div>
        <div>
          <dt className="text-xs font-semibold text-fg-muted">Businesses hold</dt>
          <dd className="num text-xl font-bold text-fg-heading">{money(view.heldKobo)}</dd>
          <dd className="text-xs text-fg-muted">
            {view.inFlightKobo ? `${money(view.inFlightKobo)} of it on its way out` : "Owed to businesses"}
          </dd>
        </div>
      </dl>
    </Panel>
  );
}

/** Money waiting for Paystack and the reconcile, each calm when there's nothing to do. */
function NeedsALook({
  view,
  money,
  onOpen,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  onOpen: (o: Open) => void;
}) {
  const waitingKobo = view.waiting.reduce((n, w) => n + w.amountKobo, 0);
  const r = view.reconcile;
  const items = [
    view.waiting.length
      ? {
          key: "waiting",
          tone: "warn" as const,
          text: `${counted(view.waiting.length, "payment")} waiting for Paystack · ${money(waitingKobo)}`,
          action: "Review",
          open: "waiting" as const,
        }
      : { key: "waiting", tone: "ok" as const, text: "Nothing is waiting for Paystack", action: null, open: null },
    !r
      ? {
          key: "reconcile",
          tone: "info" as const,
          text: "Not reconciled yet: it runs every day once the wallets are open",
          action: "Open",
          open: "reconcile" as const,
        }
      : r.differences.length || !r.ledgerMatches
        ? {
            key: "reconcile",
            tone: "warn" as const,
            text: r.differences.length
              ? `${counted(r.differences.length, "difference")} to put right`
              : "The platform wallet's lines don't add up",
            action: "Review",
            open: "reconcile" as const,
          }
        : {
            key: "reconcile",
            tone: "ok" as const,
            text: `Reconciled ${when(r.at)}: everything matches`,
            action: "Open",
            open: "reconcile" as const,
          },
  ];
  return (
    <section aria-label="Needs a look" className="grid gap-3 md:grid-cols-2">
      {items.map((i) => (
        <div
          key={i.key}
          className={cn(
            "flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm",
            i.tone === "warn"
              ? "border-warning-line bg-warning-subtle text-warning-fg"
              : "border-line bg-surface text-fg",
          )}
        >
          <span className="flex min-w-0 items-center gap-2">
            {i.tone === "ok" ? (
              <CircleCheck className="size-4 shrink-0 text-success" aria-hidden />
            ) : (
              <Clock className="size-4 shrink-0" aria-hidden />
            )}
            <span className="font-medium">{i.text}</span>
          </span>
          {i.action && i.open && (
            <Button size="sm" variant="secondary" onClick={() => onOpen(i.open)} aria-label={`${i.action}: ${i.text}`}>
              {i.action}
            </Button>
          )}
        </div>
      ))}
    </section>
  );
}

/** The accounts Treasury uses, each as it is now with Change; the one-time and test actions after. */
function Accounts({
  view,
  own,
  money,
  onOpen,
}: {
  view: TreasuryView;
  own: ReturnType<typeof useOwnWithdrawal>["own"];
  money: (m: number) => string;
  onOpen: (o: Open) => void;
}) {
  const rows: {
    label: string;
    value: React.ReactNode;
    note?: string;
    action?: { label: string; aria: string; open: Open };
  }[] = [
    {
      label: "Company bank account",
      value: own ? (bankLine(own) ?? <span className="text-fg-muted">Not set</span>) : "…",
      note: own?.bankReadyAt
        ? `Withdrawals start ${when(own.bankReadyAt)}.`
        : own?.bank
          ? `Set by ${own.bank.setByName}.`
          : undefined,
      action: own?.can
        ? { label: own.bank ? "Change" : "Set", aria: "Change the company bank account", open: "bank" }
        : undefined,
    },
    {
      label: "Your withdrawal PIN",
      value: own ? own.pinSet ? "Set" : <span className="text-fg-muted">Not set</span> : "…",
      action: own?.can
        ? { label: own.pinSet ? "Reset" : "Set", aria: "Change your withdrawal PIN", open: "pin" }
        : undefined,
    },
    {
      label: "Funding account",
      value: view.funding ? (
        <>
          {view.funding.accountName}, {view.funding.bankName} <span className="num">{view.funding.accountNumber}</span>
        </>
      ) : (
        <span className="text-fg-muted">Not set</span>
      ),
      note: "The top-up account the Paystack Dashboard shows.",
      action: view.can.change
        ? { label: view.funding ? "Change" : "Set", aria: "Change the funding account", open: "funding" }
        : undefined,
    },
    {
      label: "Wallets",
      value: view.opening ? (
        `Opened ${when(view.opening.at)} by ${view.opening.byName}`
      ) : (
        <span className="text-fg-muted">Not opened yet</span>
      ),
      note: view.opening
        ? `At ${money(view.opening.paystackKobo)} in Paystack${
            view.opening.businessId
              ? `; ${money(view.opening.businessKobo)} opened the farm's wallet that kept the book`
              : ""
          }.`
        : view.can.open
          ? "Once: sets the platform wallet to Paystack's balance."
          : "A super admin opens them.",
      action:
        !view.opening && view.can.open
          ? { label: "Open the wallets", aria: "Open the wallets", open: "opening" }
          : undefined,
    },
  ];
  return (
    <Panel label="Accounts" title="Accounts" description="What Treasury uses, as it is now.">
      <dl className="divide-y divide-line">
        {rows.map((r) => (
          <div key={r.label} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
            <div className="min-w-0 text-sm">
              <dt className="text-xs font-semibold text-fg-muted">{r.label}</dt>
              <dd className="text-fg">{r.value}</dd>
              {r.note && <dd className="text-xs text-fg-muted">{r.note}</dd>}
            </div>
            {r.action && (
              <Button size="sm" variant="ghost" aria-label={r.action.aria} onClick={() => onOpen(r.action!.open)}>
                {r.action.label}
              </Button>
            )}
          </div>
        ))}
        {view.can.testMoney && (
          <div className="flex items-center justify-between gap-3 pt-3">
            <div className="text-sm">
              <dt className="text-xs font-semibold text-fg-muted">Test money</dt>
              <dd className="text-xs text-fg-muted">The simulator only: money into Fowlex&apos;s Paystack.</dd>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onOpen("test")}>
              Add test money
            </Button>
          </div>
        )}
      </dl>
    </Panel>
  );
}

function Ledgers({ view, money }: { view: TreasuryView; money: (m: number) => string }) {
  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel
        label="Paystack's ledger"
        title="Paystack's ledger"
        description="Its latest rows, as Paystack lists them."
        flush
      >
        <table className="w-full text-sm">
          <caption className="sr-only">{"Paystack's ledger"}</caption>
          <tbody className="divide-y divide-line">
            {view.paystackLedger.map((r) => (
              <tr key={r.id}>
                <td className="px-5 py-2 text-fg-muted">{when(r.at)}</td>
                <td className="px-2 py-2 text-fg">{r.reason}</td>
                <td className="num px-5 py-2 text-right">{money(r.differenceKobo)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!view.paystackLedger.length && <p className="px-5 py-4 text-sm text-fg-muted">Nothing to show.</p>}
      </Panel>
      <Panel
        label="Platform wallet's ledger"
        title="Platform wallet's ledger"
        description="Its latest lines. Every wallet's are on the Ledger tab."
        flush
      >
        <table className="w-full text-sm">
          <caption className="sr-only">{"Platform wallet's ledger"}</caption>
          <tbody className="divide-y divide-line">
            {view.platformLedger.map((l) => (
              <tr key={l.id}>
                <td className="px-5 py-2 text-fg-muted">{when(l.at)}</td>
                <td className="px-2 py-2 text-fg">
                  {l.purpose || l.category}
                  {l.status !== "success" && <span className="text-fg-muted"> · {l.status}</span>}
                </td>
                <td className="num px-5 py-2 text-right">
                  {l.direction === "credit"
                    ? money(l.amountKobo - l.chargeKobo)
                    : `−${money(l.amountKobo + l.chargeKobo)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {!view.platformLedger.length && <p className="px-5 py-4 text-sm text-fg-muted">No lines yet.</p>}
      </Panel>
    </div>
  );
}

function Waiting({
  view,
  money,
  onChecked,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  onChecked: () => Promise<void>;
}) {
  const [busy, setBusy] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<Checked[]>([]);
  const [problem, setProblem] = React.useState<string | null>(null);
  const check = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setProblem(null);
    try {
      const { checked } = await authRequest<{ checked: Checked[] }>("/api/treasury/check", "POST", body);
      setResults(checked);
      await onChecked();
    } catch (e) {
      setProblem(asProblem(e).message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <section aria-label="Waiting for Paystack" className="space-y-4">
      {view.can.check && view.waiting.length > 0 && (
        <Button size="sm" variant="secondary" loading={busy === "all"} onClick={() => void check("all", {})}>
          Check all
        </Button>
      )}
      {problem && <FormAlert title={problem} />}
      {results.length > 0 && (
        <ul aria-label="What the check found" className="space-y-1 text-sm">
          {results.map((r) => (
            <li key={r.id}>
              <span className="num">{r.reference}</span>: {STATUS[r.status] ?? r.status}
            </li>
          ))}
        </ul>
      )}
      {view.waiting.length ? (
        <ul className="divide-y divide-line rounded-xl border border-line">
          {view.waiting.map((w) => (
            <li key={`${w.kind}:${w.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
              <span className="min-w-0">
                <span className="block font-semibold text-fg">{w.businessName || "A business"}</span>
                <span className="block text-xs text-fg-muted">
                  {w.about} · {when(w.createdAt)}
                </span>
              </span>
              <span className="flex items-center gap-2">
                <span className="num">{money(w.amountKobo)}</span>
                {view.can.check && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Check ${w.reference}`}
                    loading={busy === w.id}
                    onClick={() => void check(w.id, { kind: w.kind, id: w.id })}
                  >
                    Check
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-fg-muted">Nothing is waiting for Paystack.</p>
      )}
    </section>
  );
}

function FundingSheet({
  open,
  view,
  onClose,
  onDone,
}: {
  open: boolean;
  view: TreasuryView;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [v, setV] = React.useState(view.funding ?? { bankName: "", accountNumber: "", accountName: "" });
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title={view.funding ? "Change the funding account" : "Set the funding account"}
      consequences={[
        "The top-up account the Paystack Dashboard shows (Balance, then Top up).",
        "Money sent to it is booked on the platform wallet as funding.",
      ]}
      confirmLabel="Save the account"
      ready={!!v.bankName.trim() && !!v.accountNumber.trim() && !!v.accountName.trim()}
      notReadyReason="Enter the bank, the account number and the account name."
      onConfirm={async (reason) => {
        await authRequest("/api/treasury/funding", "PATCH", { ...v, reason });
        await onDone();
      }}
    >
      <Field id="funding-bank" label="Bank">
        {(a11y) => <Input {...a11y} value={v.bankName} onChange={(e) => setV({ ...v, bankName: e.target.value })} />}
      </Field>
      <Field id="funding-number" label="Account number">
        {(a11y) => (
          <Input
            {...a11y}
            inputMode="numeric"
            value={v.accountNumber}
            onChange={(e) => setV({ ...v, accountNumber: e.target.value })}
          />
        )}
      </Field>
      <Field id="funding-name" label="Account name">
        {(a11y) => (
          <Input {...a11y} value={v.accountName} onChange={(e) => setV({ ...v, accountName: e.target.value })} />
        )}
      </Field>
    </ConfirmSheet>
  );
}

function OpeningSheet({ open, onClose, onDone }: { open: boolean; onClose: () => void; onDone: () => Promise<void> }) {
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title="Open the wallets"
      consequences={[
        "Reads Paystack's balance now and sets the platform wallet to it.",
        "Opens the wallet of the farm whose Paystack book that money was, so Fowlex's own starts at nothing.",
        "Once only: it can't be run again.",
      ]}
      confirmLabel="Open the wallets"
      onConfirm={async (reason) => {
        await authRequest("/api/treasury/open", "POST", { reason });
        await onDone();
      }}
    />
  );
}

function TestMoneySheet({
  open,
  onClose,
  onDone,
}: {
  open: boolean;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [amount, setAmount] = React.useState<number | null>(5_000_000);
  return (
    <ConfirmSheet
      open={open}
      onClose={onClose}
      title="Add test money"
      consequences={["The simulator only: money into Fowlex's Paystack, booked as funding.", "Never real money."]}
      confirmLabel="Add test money"
      reason={false}
      ready={!!amount}
      notReadyReason="Enter an amount."
      onConfirm={async () => {
        await authRequest("/api/treasury/test-money", "POST", { amountKobo: amount });
        await onDone();
      }}
    >
      <Field id="test-amount" label="Amount">
        {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
      </Field>
    </ConfirmSheet>
  );
}
