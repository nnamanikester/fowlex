"use client";

import * as React from "react";
import Link from "next/link";
import { Search, Snowflake, Sun } from "lucide-react";

import { money, when } from "./words";
import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { ConfirmSheet } from "@/components/kit/confirm-sheet";
import { EmptyState } from "@/components/kit/empty-state";
import { done } from "@/components/kit/notify";
import { Button } from "@/components/ui/button";
import { ServerPager } from "@/components/tables/server-pager";
import { Input } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { useBusinessSearch } from "../../../_components/use-business-search";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { WithdrawalQueue, WithdrawalRules } from "@/lib/wallets/withdrawals";

type Problem = { message: string; field?: string };
export type MoneyNow = { waitingKobo: number; withOwnerKobo: number; processingKobo: number; decisions: number };

const freeze = (body: Record<string, unknown>) => authRequest("/api/withdrawals/freeze", "POST", body);

/**
 * Freezes: every business at once (an incident), or one business (a dispute, a stolen phone).
 * Frozen, nothing new is asked for or sent; what's held stays held. Each change has a reason, and
 * can be undone from the toast.
 */
export function FreezesTab({
  queue,
  canFreeze,
  money: now,
  onChanged,
  onPage,
}: {
  queue: WithdrawalQueue;
  canFreeze: boolean;
  money: MoneyNow | null;
  onChanged: () => void;
  /** Turns the frozen businesses' page. */
  onPage: (page: number) => void;
}) {
  const [confirm, setConfirm] = React.useState<
    { kind: "all"; frozen: boolean } | { kind: "one"; frozen: boolean; businessId: string; name: string } | null
  >(null);
  const [q, setQ] = React.useState("");
  const found = useBusinessSearch(q, { on: canFreeze });
  const all = queue.frozenAll;
  // Those on this page: freezing one frozen already just keeps it frozen, with the new reason.
  const frozenIds = new Set(queue.frozenBusinesses.rows.map((f) => f.businessId));
  const frozen = queue.frozenBusinesses;

  const run = async (body: Record<string, unknown>, message: string) => {
    await freeze(body);
    done(message, {
      undo: async () => {
        await freeze({ ...body, frozen: !body.frozen, reason: `Undoing: ${body.reason as string}` });
        onChanged();
      },
    });
    setConfirm(null);
    setQ("");
    onChanged();
  };

  return (
    <div className="space-y-6">
      <Panel
        label="Every business"
        title="Every business"
        description="For an incident: a problem with Paystack, a bank, or something that needs every withdrawal stopped while it's looked at."
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span
              className={
                all
                  ? "grid size-10 shrink-0 place-items-center rounded-full bg-info-subtle text-info-fg"
                  : "grid size-10 shrink-0 place-items-center rounded-full bg-success-subtle text-success-fg"
              }
            >
              {all ? <Snowflake className="size-5" aria-hidden /> : <Sun className="size-5" aria-hidden />}
            </span>
            <div>
              <p className="font-semibold text-fg-heading">
                {all ? "Every withdrawal is frozen" : "Withdrawals are open"}
              </p>
              <p className="text-sm text-fg-muted">
                {all
                  ? `Since ${when(all.at)}, by ${all.byName}: ${all.reason}`
                  : "Businesses can withdraw within their limits; Fowlex reviews what's flagged."}
              </p>
            </div>
          </div>
          {canFreeze && (
            <Button
              variant={all ? "primary" : "danger"}
              onClick={() => setConfirm({ kind: "all", frozen: !all })}
              className="shrink-0"
            >
              {all ? "Unfreeze every business" : "Freeze every business"}
            </Button>
          )}
        </div>
      </Panel>

      <Panel
        label="Frozen businesses"
        title="Frozen businesses"
        description="For one business: a dispute, a phone reported stolen, an owner who asked."
        footer={
          frozen.total > frozen.size && (
            <ServerPager page={frozen.page} size={frozen.size} total={frozen.total} onPage={onPage} />
          )
        }
        flush
      >
        {canFreeze && (
          <div className="relative border-b border-line px-5 py-4">
            <Field id="freeze-find" label="Freeze a business">
              {(a11y) => (
                <div className="relative">
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-fg-subtle"
                    aria-hidden
                  />
                  <Input
                    {...a11y}
                    className="pl-9"
                    placeholder="Search by name, owner or email"
                    value={q}
                    onChange={(e) => setQ(e.target.value)}
                  />
                </div>
              )}
            </Field>
            {found.length > 0 && (
              <ul aria-label="Businesses found" className="mt-2 divide-y divide-line rounded-xl border border-line">
                {found.map((b) => (
                  <li key={b.id} className="flex items-center justify-between gap-3 px-3 py-2 text-sm">
                    <span className="min-w-0 truncate font-medium">{b.name}</span>
                    {frozenIds.has(b.id) ? (
                      <span className="text-xs text-fg-muted">Frozen already</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setConfirm({ kind: "one", frozen: true, businessId: b.id, name: b.name })}
                      >
                        Freeze {b.name}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
        {frozen.rows.length ? (
          <ul aria-label="Frozen" className="divide-y divide-line">
            {frozen.rows.map((f) => (
              <li key={f.businessId} className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/businesses/${f.businessId}`}
                    className="flex items-center gap-1.5 font-semibold text-fg hover:underline"
                  >
                    <Snowflake className="size-3.5 text-info-fg" aria-hidden /> {f.businessName || f.businessId}
                  </Link>
                  <p className="text-sm text-fg-muted">{f.reason}</p>
                  <p className="text-xs text-fg-subtle">
                    {f.byName}, {when(f.at)}
                  </p>
                </div>
                {canFreeze && (
                  <Button
                    size="sm"
                    variant="secondary"
                    className="w-fit"
                    onClick={() =>
                      setConfirm({ kind: "one", frozen: false, businessId: f.businessId, name: f.businessName })
                    }
                  >
                    Unfreeze
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<Snowflake />}
            title="No business is frozen"
            description="A business frozen here can't withdraw until it's unfrozen; its money stays in its wallet."
          />
        )}
      </Panel>

      {confirm?.kind === "all" && (
        <ConfirmSheet
          open
          onClose={() => setConfirm(null)}
          destructive={confirm.frozen}
          title={confirm.frozen ? "Freeze every business's withdrawals" : "Unfreeze every business"}
          consequences={
            confirm.frozen
              ? [
                  "No business can ask for a withdrawal, and nothing more is sent to Paystack.",
                  now
                    ? `${money(now.waitingKobo + now.withOwnerKobo)} waiting for a decision or a second owner stays held in wallets.`
                    : "What's waiting stays held in wallets.",
                  now && now.processingKobo
                    ? `${money(now.processingKobo)} already with Paystack still lands: it can't be called back.`
                    : "Anything already with Paystack still lands.",
                  "Owners trying to withdraw see that Fowlex has paused withdrawals and their money is safe.",
                ]
              : [
                  "Businesses can withdraw again, within their limits.",
                  "Approved withdrawals that waited are sent on the next pass.",
                ]
          }
          confirmLabel={confirm.frozen ? "Freeze everything" : "Unfreeze everything"}
          onConfirm={(reason) =>
            run(
              { frozen: confirm.frozen, reason },
              confirm.frozen ? "Every withdrawal frozen" : "Withdrawals open again",
            )
          }
        />
      )}
      {confirm?.kind === "one" && (
        <ConfirmSheet
          open
          onClose={() => setConfirm(null)}
          destructive={confirm.frozen}
          title={confirm.frozen ? `Freeze ${confirm.name}'s withdrawals` : `Unfreeze ${confirm.name}`}
          consequences={
            confirm.frozen
              ? [
                  `${confirm.name} can't ask for a withdrawal, and nothing of theirs is sent.`,
                  "What's held for their withdrawals stays held; their wallet keeps its money.",
                  "Their owners are told to contact Fowlex if they try.",
                ]
              : [`${confirm.name} can withdraw again, within their limits.`]
          }
          confirmLabel={confirm.frozen ? "Freeze" : "Unfreeze"}
          onConfirm={(reason) =>
            run(
              { businessId: confirm.businessId, frozen: confirm.frozen, reason },
              confirm.frozen ? `${confirm.name} frozen` : `${confirm.name} unfrozen`,
            )
          }
        />
      )}
    </div>
  );
}

const FIELDS: { key: keyof WithdrawalRules; label: string; hint: string; money: boolean }[] = [
  { key: "minMinor", label: "Least at once", hint: "Smaller withdrawals are refused.", money: true },
  { key: "maxPerWithdrawalMinor", label: "Most at once", hint: "Larger withdrawals are refused.", money: true },
  {
    key: "maxPerDayMinor",
    label: "Most in 24 hours",
    hint: "Per business, counting anything not given back.",
    money: true,
  },
  { key: "reviewAboveMinor", label: "Fowlex reviews above", hint: "Larger ones wait in the queue.", money: true },
  {
    key: "maxPerHour",
    label: "Reviewed after this many in an hour",
    hint: "The next one in the same hour waits in the queue.",
    money: false,
  },
];

/** Each country's withdrawal limits: they apply to withdrawals asked for from then on. */
export function LimitsTab({
  queue,
  canEdit,
  onSaved,
}: {
  queue: WithdrawalQueue;
  canEdit: boolean;
  onSaved: () => void;
}) {
  return (
    <div className="space-y-6">
      {queue.rules.map((r) => (
        <Rules key={`${r.countryCode}:${r.currency}`} rules={r} can={canEdit} onSaved={onSaved} />
      ))}
    </div>
  );
}

function Rules({ rules, can, onSaved }: { rules: WithdrawalRules; can: boolean; onSaved: () => void }) {
  const [v, setV] = React.useState<WithdrawalRules>(rules);
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const region = `${rules.countryCode === "NG" ? "Nigeria" : rules.countryCode}, ${rules.currency}`;
  const changed = FIELDS.some((f) => v[f.key] !== rules[f.key]);
  return (
    <Panel
      label={`Limits: ${region}`}
      title={`Limits: ${region}`}
      description="They apply to withdrawals asked for from the moment they're saved; nothing waiting changes."
    >
      <form
        noValidate
        className="space-y-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await authRequest("/api/withdrawals/rules", "PATCH", { ...v, reason });
            setReason("");
            done("Limits saved");
            onSaved();
          } catch (err) {
            setProblem(asProblem(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FIELDS.map((f) => (
            <Field
              key={f.key}
              id={`rule-${rules.countryCode}-${f.key}`}
              label={f.label}
              hint={f.hint}
              error={problem?.field === f.key ? problem.message : null}
            >
              {(a11y) =>
                f.money ? (
                  <MoneyInput
                    {...a11y}
                    group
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
        </div>
        {can && changed && (
          <div className="space-y-4 rounded-xl border border-line bg-surface-subtle p-4">
            <Field
              id={`rules-reason-${rules.countryCode}`}
              label="Why"
              hint="Kept in the audit log with your name."
              error={problem?.field === "reason" ? problem.message : null}
            >
              {(a11y) => <Input {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
            {problem && !FIELDS.some((f) => f.key === problem.field) && problem.field !== "reason" && (
              <FormAlert title={problem.message} />
            )}
            <div className="flex flex-wrap gap-3">
              <Button type="submit" loading={busy}>
                Save the limits
              </Button>
              <Button type="button" variant="ghost" onClick={() => setV(rules)}>
                Discard changes
              </Button>
            </div>
          </div>
        )}
      </form>
    </Panel>
  );
}
