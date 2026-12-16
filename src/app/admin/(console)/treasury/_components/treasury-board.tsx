"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";

import { OwnWithdrawalPanel } from "./own-withdrawal-panel";
import { ReconcilePanel } from "./reconcile-panel";
import { Field, FormAlert } from "@/components/auth";
import { PageHeader, Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { Checked } from "@/lib/wallets/checks";
import type { TreasuryView } from "@/lib/wallets/treasury";

type Problem = { message: string; field?: string };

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

/**
 * The console's Treasury page: Fowlex's Paystack beside the platform wallet that mirrors it, money
 * still waiting for Paystack's word (Check, Check all), Open the wallets (once), the funding account,
 * and both ledgers side by side.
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
  const [syncing, setSyncing] = React.useState(false);
  const figures: { label: string; value: string; note?: string }[] = [
    {
      label: "In Paystack now",
      value: view.paystackKobo === null ? "–" : money(view.paystackKobo),
      note: view.paystackError ?? `${view.paystack} keys`,
    },
    { label: "Platform wallet", value: money(view.platformKobo) },
    {
      label: "Difference",
      value: view.differenceKobo === null ? "–" : money(view.differenceKobo),
      note: view.differenceKobo === 0 ? "They match" : view.differenceKobo === null ? undefined : "They don't match",
    },
    {
      label: "Businesses hold",
      value: money(view.heldKobo),
      note: view.inFlightKobo ? `${money(view.inFlightKobo)} of it on its way out` : undefined,
    },
    {
      label: "Fowlex's own",
      value: money(view.oursKobo),
      note: view.oursKobo < 0 ? "A loss: platform less held" : "Platform less held",
    },
  ];
  return (
    <>
      <Panel
        label="Balances"
        title={`Balances (${view.mode})`}
        description={view.syncedAt ? `Paystack last checked ${when(view.syncedAt)}.` : undefined}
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
        <dl className="grid gap-4 px-5 py-4 sm:grid-cols-3 lg:grid-cols-5">
          {figures.map((f) => (
            <div key={f.label}>
              <dt className="text-xs font-semibold text-fg-muted">{f.label}</dt>
              <dd className="num text-xl font-bold text-fg-heading">{f.value}</dd>
              {f.note && <dd className="text-xs text-fg-muted">{f.note}</dd>}
            </div>
          ))}
        </dl>
      </Panel>

      <ReconcilePanel view={view} money={money} onDone={reload} />
      <OwnWithdrawalPanel />
      <Opening view={view} money={money} onOpened={reload} />
      <Waiting view={view} money={money} onChecked={reload} />
      <Funding view={view} onSaved={reload} />
      {view.can.testMoney && <TestMoney onAdded={reload} />}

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
          description="Its latest lines, history included."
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
    </>
  );
}

function Opening({
  view,
  money,
  onOpened,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  onOpened: () => Promise<void>;
}) {
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  if (view.opening)
    return (
      <p className="text-sm text-fg-muted">
        The {view.mode} wallets opened {when(view.opening.at)} by {view.opening.byName}, at{" "}
        {money(view.opening.paystackKobo)} in Paystack
        {view.opening.businessId
          ? `; ${money(view.opening.businessKobo)} opened the farm's wallet that kept the book`
          : ""}
        .
      </p>
    );
  return (
    <Panel
      label="Open the wallets"
      title="Open the wallets"
      description="Once: reads Paystack's balance now, sets the platform wallet to it, and opens the wallet of the farm whose Paystack book that money was, so Fowlex's own starts at nothing."
    >
      <div className="space-y-4 px-5 py-4">
        {view.can.open ? (
          <>
            <Field id="open-reason" label="Why" error={problem?.field === "reason" ? problem.message : null}>
              {(a11y) => <Textarea {...a11y} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
            {problem && problem.field !== "reason" && <FormAlert title={problem.message} />}
            <Button
              loading={busy}
              onClick={async () => {
                setBusy(true);
                setProblem(null);
                try {
                  await authRequest("/api/treasury/open", "POST", { reason });
                  await onOpened();
                } catch (e) {
                  setProblem(asProblem(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              Open the wallets
            </Button>
          </>
        ) : (
          <p className="text-sm text-fg-muted">A super admin opens them.</p>
        )}
      </div>
    </Panel>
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
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const check = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setProblem(null);
    try {
      const { checked } = await authRequest<{ checked: Checked[] }>("/api/treasury/check", "POST", body);
      setResults(checked);
      await onChecked();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      label="Waiting for Paystack"
      title="Waiting for Paystack"
      description="Payments, top-ups and transfers Paystack hasn't confirmed yet, oldest first. Check asks Paystack and settles each to match."
      actions={
        view.can.check &&
        view.waiting.length > 0 && (
          <Button size="sm" variant="secondary" loading={busy === "all"} onClick={() => void check("all", {})}>
            Check all
          </Button>
        )
      }
      flush
    >
      {problem && (
        <div className="px-5 pt-4">
          <FormAlert title={problem.message} />
        </div>
      )}
      {results.length > 0 && (
        <ul aria-label="What the check found" className="space-y-1 px-5 pt-4 text-sm">
          {results.map((r) => (
            <li key={r.id}>
              <span className="num">{r.reference}</span>: {STATUS[r.status] ?? r.status}
            </li>
          ))}
        </ul>
      )}
      {view.waiting.length ? (
        <table className="w-full text-sm">
          <caption className="sr-only">Waiting for Paystack</caption>
          <tbody className="divide-y divide-line">
            {view.waiting.map((w) => (
              <tr key={`${w.kind}:${w.id}`}>
                <td className="px-5 py-2">
                  <p className="font-semibold text-fg">{w.businessName || "A business"}</p>
                  <p className="text-xs text-fg-muted">
                    {w.about} · {when(w.createdAt)}
                  </p>
                </td>
                <td className="num px-2 py-2 text-right">{money(w.amountKobo)}</td>
                <td className="px-5 py-2 text-right">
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
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : (
        <p className="px-5 py-4 text-sm text-fg-muted">Nothing is waiting for Paystack.</p>
      )}
    </Panel>
  );
}

function Funding({ view, onSaved }: { view: TreasuryView; onSaved: () => Promise<void> }) {
  const [v, setV] = React.useState(view.funding ?? { bankName: "", accountNumber: "", accountName: "" });
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const error = (f: string) => (problem?.field === f ? problem.message : null);
  return (
    <Panel
      label="Funding account"
      title="Funding account"
      description="The top-up account the Paystack Dashboard shows (Balance, then Top up). Money sent to it is booked on the platform wallet as funding."
    >
      {view.can.change ? (
        <form
          noValidate
          className="grid gap-4 px-5 py-4 sm:grid-cols-3"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setProblem(null);
            try {
              await authRequest("/api/treasury/funding", "PATCH", { ...v, reason });
              setReason("");
              await onSaved();
            } catch (err) {
              setProblem(asProblem(err));
            } finally {
              setBusy(false);
            }
          }}
        >
          <Field id="funding-bank" label="Bank" error={error("bankName")}>
            {(a11y) => (
              <Input {...a11y} value={v.bankName} onChange={(e) => setV({ ...v, bankName: e.target.value })} />
            )}
          </Field>
          <Field id="funding-number" label="Account number" error={error("accountNumber")}>
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                value={v.accountNumber}
                onChange={(e) => setV({ ...v, accountNumber: e.target.value })}
              />
            )}
          </Field>
          <Field id="funding-name" label="Account name" error={error("accountName")}>
            {(a11y) => (
              <Input {...a11y} value={v.accountName} onChange={(e) => setV({ ...v, accountName: e.target.value })} />
            )}
          </Field>
          <div className="sm:col-span-3">
            <Field id="funding-reason" label="Why" error={error("reason")}>
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          </div>
          {problem && !problem.field && <FormAlert title={problem.message} />}
          <div>
            <Button type="submit" loading={busy}>
              Save the account
            </Button>
          </div>
        </form>
      ) : view.funding ? (
        <p className="px-5 py-4 text-sm text-fg">
          {view.funding.accountName}, {view.funding.bankName} <span className="num">{view.funding.accountNumber}</span>
        </p>
      ) : (
        <p className="px-5 py-4 text-sm text-fg-muted">Not set yet.</p>
      )}
    </Panel>
  );
}

function TestMoney({ onAdded }: { onAdded: () => Promise<void> }) {
  const [amount, setAmount] = React.useState<number | null>(5_000_000);
  const [busy, setBusy] = React.useState(false);
  return (
    <Panel
      label="Test money"
      title="Test money"
      description="The simulator only: money into Fowlex's Paystack, booked as funding."
    >
      <div className="flex flex-wrap items-end gap-3 px-5 py-4">
        <Field id="test-amount" label="Amount">
          {(a11y) => <MoneyInput {...a11y} value={amount} onChange={setAmount} />}
        </Field>
        <Button
          variant="secondary"
          loading={busy}
          disabled={!amount}
          onClick={async () => {
            setBusy(true);
            await authRequest("/api/treasury/test-money", "POST", { amountKobo: amount }).catch(() => undefined);
            await onAdded();
            setBusy(false);
          }}
        >
          Add test money
        </Button>
      </div>
    </Panel>
  );
}
