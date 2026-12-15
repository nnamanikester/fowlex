"use client";

import * as React from "react";
import { RefreshCw } from "lucide-react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { Reconciled, TreasuryView } from "@/lib/wallets/treasury";

type Difference = Reconciled["differences"][number];
type Problem = { message: string; field?: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/**
 * Reconciling on the Treasury page: Paystack's ledger against the platform wallet, key by key. Each
 * difference shows Paystack's rows and Fowlex's lines side by side, and staff with wallet.correct
 * put it right: a correction (an adjustment for the difference), a link of Paystack's rows to the
 * line Fowlex booked for them, or a reversal of a line booked by mistake. Each asks why.
 */
export function ReconcilePanel({
  view,
  money,
  onDone,
}: {
  view: TreasuryView;
  money: (m: number) => string;
  onDone: () => Promise<void>;
}) {
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const r = view.reconcile;
  const run = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await authRequest("/api/treasury/reconcile", "POST");
      await onDone();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Panel
      label="Reconcile"
      title="Reconcile"
      description="Paystack's ledger against the platform wallet, row by row. Every difference waits here until it's put right."
      actions={
        view.can.check && (
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void run()}>
            <RefreshCw /> Reconcile now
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
      {!r ? (
        <p className="px-5 py-4 text-sm text-fg-muted">
          Not reconciled yet. It runs once the wallets are open, every day.
        </p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3 px-5 py-4 text-sm">
            {r.differences.length ? (
              <Badge tone="danger">
                {r.differences.length} difference{r.differences.length === 1 ? "" : "s"}
              </Badge>
            ) : (
              <Badge tone="success">Matches</Badge>
            )}
            <span className="text-fg-muted">
              {when(r.at)}: Paystack {money(r.paystackKobo)}, platform wallet {money(r.platformKobo)}, {r.matched}{" "}
              matched.
              {!r.ledgerMatches &&
                " The platform wallet's lines don't add up to its balance: ask an engineer to replay it."}
            </span>
          </div>
          {r.differences.length > 0 && (
            <ul className="divide-y divide-line border-t border-line">
              {r.differences.map((d) => (
                <DifferenceRow
                  key={d.key}
                  d={d}
                  all={r.differences}
                  money={money}
                  can={view.can.change}
                  onDone={onDone}
                />
              ))}
            </ul>
          )}
        </>
      )}
    </Panel>
  );
}

function DifferenceRow({
  d,
  all,
  money,
  can,
  onDone,
}: {
  d: Difference;
  all: Difference[];
  money: (m: number) => string;
  can: boolean;
  onDone: () => Promise<void>;
}) {
  const [reason, setReason] = React.useState("");
  const [to, setTo] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const targets = all.filter((x) => x.key !== d.key && x.platformLines.length);
  const linkable = d.paystackRows.length > 0 && d.platformLines.length === 0 && targets.length > 0;
  const send = async (key: string, path: string, body: Record<string, unknown>) => {
    setBusy(key);
    setProblem(null);
    try {
      await authRequest(path, "POST", { ...body, reason });
      await onDone();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(null);
    }
  };
  return (
    <li className="space-y-3 px-5 py-4" aria-label={d.label}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="font-semibold text-fg">{d.label}</p>
        <p className="num text-sm text-fg-muted">
          Paystack {money(d.paystackKobo)} · platform {money(d.platformKobo)} ·{" "}
          <span className="font-semibold text-danger-fg">off by {money(d.differenceKobo)}</span>
        </p>
      </div>
      <div className="grid gap-3 text-xs sm:grid-cols-2">
        <div>
          <p className="font-semibold text-fg-muted">Paystack&apos;s rows</p>
          {d.paystackRows.length ? (
            d.paystackRows.map((row) => (
              <p key={row.id}>
                {when(row.at)} · {row.reason} · <span className="num">{money(row.differenceKobo)}</span>
              </p>
            ))
          ) : (
            <p className="text-fg-muted">None: Paystack never moved this.</p>
          )}
        </div>
        <div>
          <p className="font-semibold text-fg-muted">Fowlex&apos;s lines</p>
          {d.platformLines.length ? (
            d.platformLines.map((line) => (
              <p key={line.id} className="flex flex-wrap items-center gap-2">
                <span>
                  {when(line.at)} · {line.purpose || line.reference} ·{" "}
                  <span className="num">{money(line.netKobo)}</span>
                </span>
                {can && (
                  <Button
                    size="sm"
                    variant="ghost"
                    loading={busy === line.id}
                    onClick={() => void send(line.id, "/api/treasury/reverse", { lineId: line.id })}
                  >
                    Reverse
                  </Button>
                )}
              </p>
            ))
          ) : (
            <p className="text-fg-muted">None: Fowlex never booked this.</p>
          )}
        </div>
      </div>
      {can && (
        <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field id={`why-${d.key}`} label="Why" error={problem?.field === "reason" ? problem.message : null}>
            {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          <Button
            variant="secondary"
            loading={busy === "correct"}
            onClick={() => void send("correct", "/api/treasury/correct", { key: d.key })}
          >
            Correct by {money(d.differenceKobo)}
          </Button>
          {linkable && (
            <>
              <Field id={`link-${d.key}`} label="Or link Paystack's rows to">
                {(a11y) => (
                  <Select {...a11y} value={to} onChange={(e) => setTo(e.target.value)}>
                    <option value="">Choose Fowlex&apos;s line</option>
                    {targets.map((t) => (
                      <option key={t.key} value={t.key}>
                        {t.label} ({money(t.platformKobo)})
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Button
                variant="secondary"
                disabled={!to}
                loading={busy === "link"}
                onClick={() => void send("link", "/api/treasury/link", { key: d.key, toKey: to })}
              >
                Link
              </Button>
            </>
          )}
        </div>
      )}
      {problem && problem.field !== "reason" && <FormAlert title={problem.message} />}
    </li>
  );
}
