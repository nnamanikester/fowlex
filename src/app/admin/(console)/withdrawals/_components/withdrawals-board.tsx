"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { PageHeader, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatMoney } from "@/lib/money";
import type { QueueRow, WithdrawalQueue, WithdrawalRules } from "@/lib/wallets/withdrawals";

type Problem = { message: string; field?: string };

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Why Fowlex looks first, in words. */
export const REASONS: Record<string, string> = {
  first: "First withdrawal",
  large: "Large amount",
  new_device: "New device",
  many: "Many in an hour",
};

/**
 * The console's Withdrawals page: what waits for Fowlex's review (approve or reject, with a
 * reason), the latest withdrawals, freezing one business or all of them, and each country's limits.
 */
export function WithdrawalsBoard() {
  const [queue, setQueue] = React.useState<WithdrawalQueue | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const load = React.useCallback(async () => {
    try {
      setQueue(await authRequest<WithdrawalQueue>("/api/withdrawals", "GET"));
      setFailure(null);
    } catch (e) {
      setFailure(e as AuthError);
    }
  }, []);
  React.useEffect(() => {
    let live = true;
    authRequest<WithdrawalQueue>("/api/withdrawals", "GET")
      .then((q) => live && setQueue(q))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);
  return (
    <div className="space-y-6">
      <PageHeader
        title="Withdrawals"
        description="Businesses taking money out of their wallets. Fowlex looks at a first withdrawal, a large one, one from a new device, or too many in an hour."
      />
      {failure && <FormAlert title={failure.message} />}
      {queue ? (
        <>
          <Review queue={queue} onDone={load} />
          <Freeze queue={queue} onDone={load} />
          <Recent rows={queue.recent} />
          {queue.rules.map((r) => (
            <Rules key={`${r.countryCode}:${r.currency}`} rules={r} can={queue.can.freeze} onSaved={load} />
          ))}
        </>
      ) : (
        !failure && <p className="text-sm text-fg-muted">Loading…</p>
      )}
    </div>
  );
}

function Row({ w, children }: { w: QueueRow; children?: React.ReactNode }) {
  return (
    <li className="space-y-2 px-5 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-1">
          <p className="font-semibold text-fg">
            {w.businessName || "A business"}
            {w.frozen && (
              <Badge tone="danger" className="ml-2">
                Frozen
              </Badge>
            )}
          </p>
          <p className="text-xs text-fg-muted">
            {w.requestedBy.name} to {w.bank.accountName} {w.bank.bankName} {w.bank.accountNumber} · {when(w.createdAt)}
          </p>
        </div>
        <p className="num font-semibold text-fg-heading">{formatMoney(w.amountKobo, w.currency)}</p>
      </div>
      {children}
    </li>
  );
}

function Review({ queue, onDone }: { queue: WithdrawalQueue; onDone: () => Promise<void> }) {
  const [reason, setReason] = React.useState<Record<string, string>>({});
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<(Problem & { id: string }) | null>(null);
  const decide = async (w: QueueRow, approve: boolean) => {
    setBusy(`${w.id}:${approve}`);
    setProblem(null);
    try {
      await authRequest(`/api/withdrawals/${w.id}`, "POST", { approve, reason: reason[w.id] ?? "" });
      await onDone();
    } catch (e) {
      setProblem({ ...asProblem(e), id: w.id });
    } finally {
      setBusy(null);
    }
  };
  return (
    <Panel
      label="Waiting for review"
      title="Waiting for review"
      description="Oldest first. The money is held until you decide."
      flush
    >
      {queue.review.length ? (
        <ul className="divide-y divide-line">
          {queue.review.map((w) => (
            <Row key={w.id} w={w}>
              <div className="flex flex-wrap gap-1.5">
                {w.reviewReasons.map((r) => (
                  <Badge key={r} tone="warning">
                    {REASONS[r] ?? r}
                  </Badge>
                ))}
              </div>
              {queue.can.review && (
                <div className="grid gap-3 sm:grid-cols-[1fr_auto_auto] sm:items-end">
                  <Field
                    id={`why-${w.id}`}
                    label="Why"
                    error={problem?.id === w.id && problem.field === "reason" ? problem.message : null}
                  >
                    {(a11y) => (
                      <Input
                        {...a11y}
                        value={reason[w.id] ?? ""}
                        onChange={(e) => setReason({ ...reason, [w.id]: e.target.value })}
                      />
                    )}
                  </Field>
                  <Button loading={busy === `${w.id}:true`} onClick={() => void decide(w, true)}>
                    Approve
                  </Button>
                  <Button variant="secondary" loading={busy === `${w.id}:false`} onClick={() => void decide(w, false)}>
                    Reject
                  </Button>
                </div>
              )}
              {problem?.id === w.id && problem.field !== "reason" && <FormAlert title={problem.message} />}
            </Row>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-fg-muted">Nothing is waiting for review.</p>
      )}
    </Panel>
  );
}

function Freeze({ queue, onDone }: { queue: WithdrawalQueue; onDone: () => Promise<void> }) {
  const [reason, setReason] = React.useState("");
  const [businessId, setBusinessId] = React.useState("");
  const [busy, setBusy] = React.useState<string | null>(null);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const send = async (key: string, body: Record<string, unknown>) => {
    setBusy(key);
    setProblem(null);
    try {
      await authRequest("/api/withdrawals/freeze", "POST", { ...body, reason });
      setReason("");
      setBusinessId("");
      await onDone();
    } catch (e) {
      setProblem(asProblem(e));
    } finally {
      setBusy(null);
    }
  };
  const all = queue.frozenAll;
  return (
    <Panel
      label="Freeze"
      title="Freeze"
      description="Frozen, nothing new can be withdrawn or sent. What's held stays held until it's unfrozen or rejected."
    >
      <div className="space-y-4 px-5 py-4">
        <p className="text-sm text-fg">
          {all
            ? `Every business's withdrawals are frozen (${all.byName}, ${when(all.at)}): ${all.reason}`
            : "Withdrawals are open."}
        </p>
        {queue.frozenBusinesses.length > 0 && (
          <ul aria-label="Frozen businesses" className="space-y-2 text-sm">
            {queue.frozenBusinesses.map((f) => (
              <li key={f.businessId} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <span className="font-semibold">{f.businessName || f.businessId}</span>: {f.reason} ({f.byName},{" "}
                  {when(f.at)})
                </span>
                {queue.can.freeze && (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={busy === f.businessId}
                    onClick={() => void send(f.businessId, { businessId: f.businessId, frozen: false })}
                  >
                    Unfreeze {f.businessName || "it"}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        {queue.can.freeze && (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field id="freeze-business" label="Business id (empty: every business)">
                {(a11y) => (
                  <Input {...a11y} value={businessId} onChange={(e) => setBusinessId(e.target.value.trim())} />
                )}
              </Field>
              <Field id="freeze-reason" label="Why" error={problem?.field === "reason" ? problem.message : null}>
                {(a11y) => <Textarea {...a11y} rows={1} value={reason} onChange={(e) => setReason(e.target.value)} />}
              </Field>
            </div>
            {problem && problem.field !== "reason" && <FormAlert title={problem.message} />}
            <div className="flex flex-wrap gap-3">
              {businessId ? (
                <Button
                  variant="secondary"
                  loading={busy === "one"}
                  onClick={() => void send("one", { businessId, frozen: true })}
                >
                  Freeze this business
                </Button>
              ) : all ? (
                <Button
                  variant="secondary"
                  loading={busy === "all"}
                  onClick={() => void send("all", { frozen: false })}
                >
                  Unfreeze every business
                </Button>
              ) : (
                <Button variant="secondary" loading={busy === "all"} onClick={() => void send("all", { frozen: true })}>
                  Freeze every business
                </Button>
              )}
            </div>
          </>
        )}
      </div>
    </Panel>
  );
}

const STATUS: Record<string, string> = {
  approval: "Waiting for an owner",
  pending: "On its way",
  otp: "On its way",
  success: "Sent",
  failed: "Didn't go",
  reversed: "Came back",
  rejected: "Rejected",
  expired: "Not approved in time",
  cancelled: "Cancelled",
};

function Recent({ rows }: { rows: QueueRow[] }) {
  return (
    <Panel label="Latest withdrawals" title="Latest withdrawals" flush>
      {rows.length ? (
        <ul className="divide-y divide-line">
          {rows.map((w) => (
            <Row key={w.id} w={w}>
              <p className="text-xs text-fg-muted">
                {STATUS[w.status] ?? w.status}
                {w.decision?.reason ? ` · ${w.decision.reason}` : w.failure ? ` · ${w.failure}` : ""}
              </p>
            </Row>
          ))}
        </ul>
      ) : (
        <p className="px-5 py-4 text-sm text-fg-muted">No withdrawals yet.</p>
      )}
    </Panel>
  );
}

const FIELDS: { key: keyof WithdrawalRules; label: string; money: boolean }[] = [
  { key: "minMinor", label: "Least at once", money: true },
  { key: "maxPerWithdrawalMinor", label: "Most at once", money: true },
  { key: "maxPerDayMinor", label: "Most in 24 hours", money: true },
  { key: "reviewAboveMinor", label: "Fowlex reviews above", money: true },
  { key: "maxPerHour", label: "Reviewed after this many in an hour", money: false },
];

function Rules({ rules, can, onSaved }: { rules: WithdrawalRules; can: boolean; onSaved: () => Promise<void> }) {
  const [v, setV] = React.useState<WithdrawalRules>(rules);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const region = `${rules.countryCode}, ${rules.currency}`;
  return (
    <Panel
      label={`Limits (${region})`}
      title={`Limits (${region})`}
      description="Applies to withdrawals asked for from then on."
    >
      <form
        noValidate
        className="grid gap-4 px-5 py-4 sm:grid-cols-2 lg:grid-cols-3"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await authRequest("/api/withdrawals/rules", "PATCH", { ...v, reason });
            setReason("");
            await onSaved();
          } catch (err) {
            setProblem(asProblem(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {FIELDS.map((f) => (
          <Field
            key={f.key}
            id={`rule-${rules.countryCode}-${f.key}`}
            label={f.label}
            error={problem?.field === f.key ? problem.message : null}
          >
            {(a11y) =>
              f.money ? (
                <MoneyInput
                  {...a11y}
                  disabled={!can}
                  value={v[f.key] as number}
                  onChange={(n) => setV({ ...v, [f.key]: n ?? 0 })}
                />
              ) : (
                <Input
                  {...a11y}
                  disabled={!can}
                  inputMode="numeric"
                  value={String(v[f.key])}
                  onChange={(e) => setV({ ...v, [f.key]: Number(e.target.value.replace(/\D/g, "")) || 0 })}
                />
              )
            }
          </Field>
        ))}
        {can && (
          <>
            <div className="sm:col-span-2 lg:col-span-3">
              <Field
                id={`rules-reason-${rules.countryCode}`}
                label="Why"
                error={problem?.field === "reason" ? problem.message : null}
              >
                {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
              </Field>
            </div>
            {problem && !FIELDS.some((f) => f.key === problem.field) && problem.field !== "reason" && (
              <FormAlert title={problem.message} />
            )}
            <div>
              <Button type="submit" loading={busy}>
                Save the limits
              </Button>
            </div>
          </>
        )}
      </form>
    </Panel>
  );
}
