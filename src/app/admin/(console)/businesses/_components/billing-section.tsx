"use client";

import * as React from "react";

import type { DeletionData } from "./deletion-section";
import type { AdminPayment } from "./subscription-admin";
import { ReasonDialog } from "./features-section";
import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Modal } from "@/components/ui/modal";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, authRequest } from "@/lib/auth/client";
import type { Price, PriceDeal } from "@/lib/billing/price";
import { dealText } from "@/lib/billing/price";
import { STATUS_LABELS, type SubscriptionStatus } from "@/lib/billing/status";
import { formatNaira, nairaToKobo } from "@/lib/money";

export type DealRow = PriceDeal & {
  id: string;
  startsAt: string;
  endsAt: string | null;
  endedAt: string | null;
  reason: string;
  byName: string;
};

export type BillingData = {
  subscription: {
    status: SubscriptionStatus;
    interval: "monthly" | "yearly";
    farmsPaidFor: number;
    currentPeriodEnd: string | null;
    trialEndsAt: string | null;
    nextChargeAt: string | null;
    cancelAtPeriodEnd: boolean;
    pausedAt?: string | null;
    card: { last4: string; brand: string } | null;
  } | null;
  plan: { name: string; version: number } | null;
  price: Price | null;
  deal: DealRow | null;
  deals: DealRow[];
  /** Its data deletion, once one has been scheduled (src/lib/billing/retention.ts). */
  deletion?: DeletionData | null;
  /** Its payments to Fowlex, and the plans staff may put it on. */
  payments?: AdminPayment[];
  plans?: { key: string; name: string }[];
};

const when = (iso: string) =>
  new Intl.DateTimeFormat("en-NG", { dateStyle: "medium", timeZone: "Africa/Lagos" }).format(new Date(iso));
const money = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const TONES: Record<SubscriptionStatus, "success" | "info" | "warning" | "danger" | "neutral"> = {
  trialing: "info",
  active: "success",
  past_due: "warning",
  grace: "warning",
  read_only: "danger",
  cancelled: "neutral",
};

/**
 * A business's billing in the console: where its subscription stands, the price it pays now
 * (worked out by priceOf, as its billing page and its next charge are), and its deal. Staff with
 * deal.create agree a new deal or end one, with a reason; both are audited.
 */
export function BillingSection({
  path,
  canDeal,
  canChange = false,
  data,
  onChange,
}: {
  /**
   * The business's route: `${path}/billing` reads, `${path}/deal` agrees (POST) and ends (DELETE),
   * `${path}/trial` extends a trial (POST).
   */
  path: string;
  canDeal: boolean;
  /** Staff who change subscriptions (subscription.change): extend a trial. */
  canChange?: boolean;
  data: BillingData;
  onChange: () => Promise<void>;
}) {
  const [making, setMaking] = React.useState(false);
  const [ending, setEnding] = React.useState(false);
  const [extending, setExtending] = React.useState(false);
  const { subscription: sub, price, deal } = data;
  return (
    <Panel
      label="Billing"
      title="Billing"
      description={
        sub && data.plan
          ? `${data.plan.name} (version ${data.plan.version}), ${sub.interval}, for ${sub.farmsPaidFor} farm${sub.farmsPaidFor === 1 ? "" : "s"}.`
          : "No subscription yet."
      }
      actions={
        canDeal || canChange ? (
          <>
            {canChange && sub?.status === "trialing" && sub.trialEndsAt && (
              <Button size="sm" variant="secondary" onClick={() => setExtending(true)}>
                Extend trial
              </Button>
            )}
            {canDeal && (
              <Button size="sm" variant="secondary" onClick={() => setMaking(true)}>
                New deal
              </Button>
            )}
          </>
        ) : undefined
      }
    >
      {sub && (
        <dl className="grid gap-4 border-b border-line px-5 py-4 sm:grid-cols-4">
          <Item label="Status">
            <Badge tone={TONES[sub.status]}>{STATUS_LABELS[sub.status]}</Badge>
          </Item>
          <Item label={sub.status === "trialing" ? "Trial ends" : "Period ends"}>
            {(sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd)
              ? when((sub.status === "trialing" ? sub.trialEndsAt : sub.currentPeriodEnd)!)
              : "—"}
          </Item>
          <Item label="Next charge">{sub.nextChargeAt ? when(sub.nextChargeAt) : "None"}</Item>
          <Item label="Card">{sub.card ? `${sub.card.brand} ending ${sub.card.last4}` : "None on file"}</Item>
        </dl>
      )}
      {price && (
        <table className="w-full text-sm">
          <caption className="sr-only">Price</caption>
          <tbody className="divide-y divide-line">
            {price.lines.map((line) => (
              <tr key={line.kind}>
                <th scope="row" className="px-5 py-2 text-left font-normal text-fg-muted">
                  {line.label}
                </th>
                <td className="num px-5 py-2 text-right text-fg">{money(line.amount)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row" className="px-5 py-2 text-left font-semibold text-fg">
                Total, {price.interval}
              </th>
              <td className="num px-5 py-2 text-right font-bold text-fg-heading">{money(price.total)}</td>
            </tr>
          </tbody>
        </table>
      )}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line px-5 py-3">
        <p className="min-w-0 flex-1 text-sm text-fg">
          {deal ? (
            <>
              <span className="font-semibold">Deal: {dealText(deal)}</span>
              <span className="block text-xs text-fg-subtle">
                Agreed by {deal.byName || "Fowlex"} from {when(deal.startsAt)},{" "}
                {deal.endsAt ? `until ${when(deal.endsAt)}` : "until changed"}: “{deal.reason}”
              </span>
            </>
          ) : (
            <span className="text-fg-muted">No deal: the plan&apos;s price.</span>
          )}
        </p>
        {deal && canDeal && (
          <Button size="sm" variant="ghost" onClick={() => setEnding(true)}>
            End deal
          </Button>
        )}
      </div>
      {making && (
        <DealDialog
          onClose={() => setMaking(false)}
          onSave={async (body) => {
            await authRequest(`${path}/deal`, "POST", body);
            await onChange();
          }}
        />
      )}
      {extending && (
        <TrialDialog
          onClose={() => setExtending(false)}
          onSave={async (body) => {
            await authRequest(`${path}/trial`, "POST", body);
            await onChange();
          }}
        />
      )}
      {ending && (
        <ReasonDialog
          title="End this deal now?"
          description="Its next payment is at the plan's price."
          confirm="End deal"
          onClose={() => setEnding(false)}
          onConfirm={async (reason) => {
            await authRequest(`${path}/deal`, "DELETE", { reason });
            await onChange();
          }}
        />
      )}
    </Panel>
  );
}

function Item({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt className="text-xs text-fg-subtle">{label}</dt>
      <dd className="mt-1 text-sm font-semibold text-fg">{children}</dd>
    </div>
  );
}

function TrialDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [days, setDays] = React.useState("7");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const error = (field: string) => (problem?.field === field ? problem.message : null);
  return (
    <Modal open onClose={onClose} title="Extend this trial">
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onSave({ days: Number(days), reason });
            onClose();
          } catch (err) {
            setProblem(asProblem(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {problem && !problem.field && <FormAlert title={problem.message} />}
        <Field id="trial-days" label="Days more" hint="From 1 to 90, added to its end." error={error("days")}>
          {(a11y) => <Input {...a11y} inputMode="numeric" value={days} onChange={(e) => setDays(e.target.value)} />}
        </Field>
        <Field
          id="trial-reason"
          label="Why"
          hint="At least 10 characters. It's kept in the audit log."
          error={error("reason")}
        >
          {(a11y) => <Textarea {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Extend trial
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function DealDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<void>;
}) {
  const [kind, setKind] = React.useState<"percent" | "fixed">("percent");
  const [value, setValue] = React.useState("");
  const [applies, setApplies] = React.useState<"both" | "monthly" | "yearly">("both");
  const [lasts, setLasts] = React.useState<"changed" | "date">("changed");
  const [endsOn, setEndsOn] = React.useState("");
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<{ message: string; field?: string } | null>(null);
  const error = (field: string) => (problem?.field === field ? problem.message : null);
  return (
    <Modal open onClose={onClose} title="A deal for this business">
      <form
        noValidate
        className="space-y-5 p-5"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setProblem(null);
          try {
            await onSave({
              kind,
              value: kind === "percent" ? Number(value) : (nairaToKobo(value) ?? NaN),
              applies,
              endsAt: lasts === "date" && endsOn ? `${endsOn}T23:59:59+01:00` : null,
              reason,
            });
            onClose();
          } catch (err) {
            setProblem(asProblem(err));
          } finally {
            setBusy(false);
          }
        }}
      >
        {problem && !problem.field && <FormAlert title={problem.message} />}
        <Segmented
          label="Kind"
          value={kind}
          onChange={setKind}
          options={[
            { value: "percent", label: "Percentage off" },
            { value: "fixed", label: "Fixed price" },
          ]}
        />
        <Field
          id="deal-value"
          label={kind === "percent" ? "Percent off" : "Price for the period (₦)"}
          hint={kind === "fixed" ? "Replaces the plan's price, before VAT." : undefined}
          error={error("value")}
        >
          {(a11y) => <Input {...a11y} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} />}
        </Field>
        <Segmented
          label="For"
          value={applies}
          onChange={setApplies}
          options={[
            { value: "both", label: "Monthly and yearly" },
            { value: "monthly", label: "Monthly" },
            { value: "yearly", label: "Yearly" },
          ]}
        />
        <div className="space-y-2">
          <Segmented
            label="How long"
            value={lasts}
            onChange={setLasts}
            options={[
              { value: "changed", label: "Until changed" },
              { value: "date", label: "Until a date" },
            ]}
          />
          {lasts === "date" && (
            <Field id="deal-ends" label="Ends on" error={error("endsAt")}>
              {(a11y) => <Input {...a11y} type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />}
            </Field>
          )}
        </div>
        <Field
          id="deal-reason"
          label="Why"
          hint="At least 10 characters. It's kept in the audit log."
          error={error("reason")}
        >
          {(a11y) => <Textarea {...a11y} value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />}
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Agree deal
          </Button>
        </div>
      </form>
    </Modal>
  );
}
