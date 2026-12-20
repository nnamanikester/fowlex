"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatMoney, formatNairaPlain, nairaToKobo } from "@/lib/money";
import { type ChargeRate, chargesFor, type FeePayer, type FeeSchedule } from "@/lib/money/charges";

type Plan = { key: string; name: string };
type Problem = { message: string; field?: string };

/** Basis points as a percentage to type: 150 → "1.5". */
const percent = (bps: number) => String(bps / 100);
/** A typed percentage as basis points; null for anything that isn't one (the server says why). */
const bps = (text: string) => {
  const t = text.trim().replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  return Math.round(Number(t) * 100);
};
/** Kobo as naira to type, "" for none. */
const naira = (kobo: number | null) => (kobo == null ? "" : formatNairaPlain(kobo).replace(/\.00$/, ""));
const kobo = (text: string) => (text.trim() === "" ? null : nairaToKobo(text));

type RateText = { percent: string; flat: string };
const rateText = (r: ChargeRate | undefined): RateText => ({
  percent: percent(r?.percentBps ?? 0),
  flat: naira(r?.flatMinor ?? 0),
});
const rateOf = (r: RateText) => ({ percentBps: bps(r.percent), flatMinor: kobo(r.flat) ?? 0 });

/**
 * What's charged on money, in the console (plans.edit): Paystack's fees for each country (its
 * published schedule until changed here), who pays Paystack's fee on money in (as the Paystack
 * Dashboard is set: the customer, on top, unless changed), and Fowlex's own charge on payments and payouts for each
 * plan (none until set). A change applies to every charge worked out from then on; saving asks why,
 * and is audited.
 */
export function FeeSettings({ onDirty }: { onDirty?: (dirty: boolean) => void } = {}) {
  const [data, setData] = React.useState<{ schedules: FeeSchedule[]; plans: Plan[] } | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  // Which regions' forms have changes not saved: the page warns before leaving them.
  const dirty = React.useRef(new Set<string>());
  const report = React.useCallback(
    (region: string, changed: boolean) => {
      if (changed) dirty.current.add(region);
      else dirty.current.delete(region);
      onDirty?.(dirty.current.size > 0);
    },
    [onDirty],
  );

  React.useEffect(() => {
    let live = true;
    authRequest<{ schedules: FeeSchedule[]; plans: Plan[] }>("/api/settings/fees", "GET")
      .then((r) => live && setData(r))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);

  if (failure) return <FormAlert title={failure.message} />;
  if (!data) return <p className="text-sm text-fg-muted">Loading the fees…</p>;
  return (
    <div className="space-y-6">
      {data.schedules.map((s) => (
        <ScheduleForm key={`${s.countryCode}:${s.currency}`} initial={s} plans={data.plans} onDirty={report} />
      ))}
    </div>
  );
}

function ScheduleForm({
  initial,
  plans,
  onDirty,
}: {
  initial: FeeSchedule;
  plans: Plan[];
  onDirty: (region: string, changed: boolean) => void;
}) {
  const [payPercent, setPayPercent] = React.useState(percent(initial.payment.percentBps));
  const [payFlat, setPayFlat] = React.useState(naira(initial.payment.flatMinor));
  const [payFrom, setPayFrom] = React.useState(naira(initial.payment.flatFromMinor));
  const [payCap, setPayCap] = React.useState(naira(initial.payment.capMinor));
  const [feePaidBy, setFeePaidBy] = React.useState<FeePayer>(initial.feePaidBy ?? "customer");
  const [bands, setBands] = React.useState(
    initial.transfer.map((b) => ({ upTo: naira(b.upToMinor), fee: naira(b.feeMinor) })),
  );
  const [fowlex, setFowlex] = React.useState<Record<string, { payment: RateText; payout: RateText }>>(() =>
    Object.fromEntries(
      plans.map((p) => [
        p.key,
        { payment: rateText(initial.fowlex[p.key]?.payment), payout: rateText(initial.fowlex[p.key]?.payout) },
      ]),
    ),
  );
  const [reason, setReason] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [problem, setProblem] = React.useState<Problem | null>(null);
  const [done, setDone] = React.useState(false);
  const error = (field: string) => (problem?.field === field ? problem.message : null);
  const region = `${initial.countryCode} · ${initial.currency}`;
  // What the form holds, to tell a change from what's saved.
  const now = JSON.stringify({ payPercent, payFlat, payFrom, payCap, feePaidBy, bands, fowlex });
  const [base, setBase] = React.useState(now);
  React.useEffect(() => onDirty(region, now !== base), [now, base, region, onDirty]);
  const changed = now !== base;
  const draft = {
    countryCode: initial.countryCode,
    currency: initial.currency,
    payment: {
      percentBps: bps(payPercent),
      flatMinor: kobo(payFlat),
      flatFromMinor: kobo(payFrom),
      capMinor: kobo(payCap),
    },
    feePaidBy,
    transfer: bands.map((b) => ({ upToMinor: kobo(b.upTo), feeMinor: kobo(b.fee) })),
    fowlex: Object.fromEntries(
      Object.entries(fowlex).map(([key, r]) => [key, { payment: rateOf(r.payment), payout: rateOf(r.payout) }]),
    ),
  };
  const setRate = (key: string, kind: "payment" | "payout", part: keyof RateText, value: string) =>
    setFowlex((f) => ({ ...f, [key]: { ...f[key], [kind]: { ...f[key][kind], [part]: value } } }));

  return (
    <form
      noValidate
      aria-label={`Fees in ${region}`}
      className="space-y-6"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setProblem(null);
        setDone(false);
        try {
          await authRequest("/api/settings/fees", "PATCH", { schedule: draft, reason });
          setReason("");
          setBase(now);
          setDone(true);
        } catch (err) {
          setProblem(asProblem(err));
        } finally {
          setBusy(false);
        }
      }}
    >
      {problem && (!problem.field || problem.field.startsWith("fowlex.")) && <FormAlert title={problem.message} />}
      <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0 space-y-6">
          <Panel
            label="Paystack on payments"
            title={`Paystack's fee on payments (${region})`}
            description="What Paystack keeps of each payment a business takes."
          >
            <div className="space-y-2 border-b border-line px-5 py-4">
              <p className="text-sm font-semibold text-fg">Who pays Paystack&apos;s fee</p>
              <Segmented
                label="Who pays Paystack's fee"
                value={feePaidBy}
                onChange={setFeePaidBy}
                options={[
                  { value: "customer", label: "The customer, on top" },
                  { value: "business", label: "The business" },
                ]}
              />
              <p className="text-xs text-fg-muted">
                {feePaidBy === "customer"
                  ? "The customer pays the bill plus Paystack's fee; the business gets the bill, less Fowlex's charge."
                  : "The customer pays the bill; Paystack's fee comes off what the business gets."}{" "}
                It must match the Paystack Dashboard: Settings → Preferences → who pays the transaction fees.
              </p>
              {error("feePaidBy") && <FormAlert title={error("feePaidBy")!} />}
            </div>
            <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
              <Field id="pay-percent" label="Percentage (%)" error={error("payment")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    value={payPercent}
                    onChange={(e) => setPayPercent(e.target.value)}
                  />
                )}
              </Field>
              <Field id="pay-flat" label="Plus (₦)">
                {(a11y) => (
                  <Input {...a11y} inputMode="decimal" value={payFlat} onChange={(e) => setPayFlat(e.target.value)} />
                )}
              </Field>
              <Field id="pay-from" label="Plus from (₦)" hint="The flat part applies from this amount up.">
                {(a11y) => (
                  <Input {...a11y} inputMode="decimal" value={payFrom} onChange={(e) => setPayFrom(e.target.value)} />
                )}
              </Field>
              <Field id="pay-cap" label="At most (₦)" hint="Leave it empty for no cap.">
                {(a11y) => (
                  <Input {...a11y} inputMode="decimal" value={payCap} onChange={(e) => setPayCap(e.target.value)} />
                )}
              </Field>
            </div>
          </Panel>
          <Panel
            label="Paystack on transfers"
            title={`Paystack's fee on transfers (${region})`}
            description="By the amount sent. The last band has no upper limit."
          >
            <div className="space-y-3 px-5 py-4">
              {error("transfer") && <FormAlert title={error("transfer")!} />}
              {bands.map((b, i) => (
                <div key={i} className="grid grid-cols-2 gap-4">
                  {i === bands.length - 1 ? (
                    <div className="space-y-1.5">
                      <p className="text-sm font-medium text-fg">Band {i + 1}</p>
                      <p className="flex h-11 items-center text-sm text-fg-muted">
                        {i === 0 ? "Any amount" : `Above ₦${bands[i - 1].upTo.trim() || "…"}`}
                      </p>
                    </div>
                  ) : (
                    <Field id={`band-${i}-up-to`} label={`Band ${i + 1}: up to (₦)`}>
                      {(a11y) => (
                        <Input
                          {...a11y}
                          inputMode="decimal"
                          value={b.upTo}
                          onChange={(e) =>
                            setBands((all) => all.map((x, j) => (j === i ? { ...x, upTo: e.target.value } : x)))
                          }
                        />
                      )}
                    </Field>
                  )}
                  <Field id={`band-${i}-fee`} label={`Band ${i + 1}: fee (₦)`}>
                    {(a11y) => (
                      <Input
                        {...a11y}
                        inputMode="decimal"
                        value={b.fee}
                        onChange={(e) =>
                          setBands((all) => all.map((x, j) => (j === i ? { ...x, fee: e.target.value } : x)))
                        }
                      />
                    )}
                  </Field>
                </div>
              ))}
            </div>
          </Panel>
          <Panel
            label="Fowlex's charges"
            title="Fowlex's charge, by plan"
            description="On top of Paystack's: taken from payments a business receives, and added to payouts it sends. Nothing until set."
          >
            <div role="table" aria-label="Fowlex's charge, by plan" className="px-5 py-4">
              <div role="rowgroup" className="hidden sm:block">
                <div
                  role="row"
                  className={`${PLAN_GRID} border-b border-line pb-2 text-xs font-semibold text-fg-muted`}
                >
                  <span role="columnheader">Plan</span>
                  {COLUMNS.map((c) => (
                    <span role="columnheader" key={c.label} className="whitespace-nowrap">
                      {c.label}
                    </span>
                  ))}
                </div>
              </div>
              <div role="rowgroup" className="space-y-3 sm:space-y-0">
                {plans.map((p) => (
                  <div
                    role="row"
                    key={p.key}
                    className={`${PLAN_GRID} rounded-xl border border-line p-3 sm:rounded-none sm:border-0 sm:border-b sm:px-0 sm:py-2 sm:last:border-b-0`}
                  >
                    <span role="rowheader" className="col-span-2 text-sm font-semibold text-fg sm:col-span-1">
                      {p.name}
                    </span>
                    {COLUMNS.map((c) => (
                      <label role="cell" key={c.label} className="space-y-1">
                        <span className="block text-xs text-fg-muted sm:sr-only">{c.label}</span>
                        <Input
                          aria-label={`${p.name}: ${c.label}`}
                          inputMode="decimal"
                          value={fowlex[p.key][c.kind][c.part]}
                          onChange={(e) => setRate(p.key, c.kind, c.part, e.target.value)}
                        />
                      </label>
                    ))}
                  </div>
                ))}
              </div>
            </div>
          </Panel>
        </div>
        <FeeExample draft={draft} plans={plans} />
      </div>
      {changed && (
        <Field
          id={`fees-reason-${initial.countryCode}`}
          label="Why the fees changed"
          hint="At least 10 characters. It's kept in the audit log."
          error={error("reason")}
        >
          {(a11y) => <Textarea {...a11y} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      )}
      <div className="flex items-center justify-end gap-3">
        {done && !changed && (
          <p role="status" className="text-sm text-success-fg">
            Saved. New charges use it from now on.
          </p>
        )}
        {changed && (
          <Button type="submit" loading={busy}>
            Save fees
          </Button>
        )}
      </div>
    </form>
  );
}

const PLAN_GRID = "grid grid-cols-2 gap-3 sm:grid-cols-[minmax(5.5rem,0.8fr)_repeat(4,minmax(0,1fr))] sm:items-center";
const COLUMNS = [
  { label: "Payments %", kind: "payment", part: "percent" },
  { label: "Payments + ₦", kind: "payment", part: "flat" },
  { label: "Payouts %", kind: "payout", part: "percent" },
  { label: "Payouts + ₦", kind: "payout", part: "flat" },
] as const;

type Draft = Omit<FeeSchedule, "payment" | "transfer" | "countryCode" | "currency" | "fowlex"> & {
  countryCode: string;
  currency: string;
  payment: {
    percentBps: number | null;
    flatMinor: number | null;
    flatFromMinor: number | null;
    capMinor: number | null;
  };
  transfer: { upToMinor: number | null; feeMinor: number | null }[];
  fowlex: Record<
    string,
    {
      payment: { percentBps: number | null; flatMinor: number };
      payout: { percentBps: number | null; flatMinor: number };
    }
  >;
};

/** The draft as a schedule chargesFor can work with, or null while a value isn't a number yet. */
function scheduleOf(d: Draft): FeeSchedule | null {
  const { percentBps, flatMinor, flatFromMinor, capMinor } = d.payment;
  if (percentBps == null || flatMinor == null || flatFromMinor == null) return null;
  if (d.transfer.some((b, i) => b.feeMinor == null || (b.upToMinor == null && i < d.transfer.length - 1))) return null;
  if (Object.values(d.fowlex).some((r) => r.payment.percentBps == null || r.payout.percentBps == null)) return null;
  return {
    ...d,
    countryCode: d.countryCode as FeeSchedule["countryCode"],
    currency: d.currency as FeeSchedule["currency"],
    payment: { percentBps, flatMinor, flatFromMinor, capMinor },
    transfer: d.transfer.map((b, i) => ({
      upToMinor: i === d.transfer.length - 1 ? null : b.upToMinor,
      feeMinor: b.feeMinor!,
    })),
    fowlex: Object.fromEntries(
      Object.entries(d.fowlex).map(([k, r]) => [
        k,
        {
          payment: { percentBps: r.payment.percentBps!, flatMinor: r.payment.flatMinor },
          payout: { percentBps: r.payout.percentBps!, flatMinor: r.payout.flatMinor },
        },
      ]),
    ),
  };
}

const PAYMENT_EXAMPLE = 1_000_000;
const PAYOUT_EXAMPLE = 10_000_000;

/**
 * What the fees being edited do to real amounts, worked out by chargesFor as every charge is: a
 * ₦10,000 payment and a ₦100,000 payout, for a business on the chosen plan. It follows each key
 * typed, so a mistake shows before it's saved.
 */
function FeeExample({ draft, plans }: { draft: Draft; plans: Plan[] }) {
  const charged = plans.find((p) => {
    const r = draft.fowlex[p.key];
    return r && (r.payment.percentBps || r.payment.flatMinor || r.payout.percentBps || r.payout.flatMinor);
  });
  const [plan, setPlan] = React.useState(charged?.key ?? plans[0]?.key ?? "");
  const schedule = scheduleOf(draft);
  const money = (minor: number) => formatMoney(minor, draft.currency);
  let body: React.ReactNode;
  if (!schedule) body = <p className="text-sm text-fg-muted">Fix the values marked to see an example.</p>;
  else {
    const pay = chargesFor({ kind: "payment", amount: PAYMENT_EXAMPLE, schedule, planKey: plan });
    const out = chargesFor({ kind: "payout", amount: PAYOUT_EXAMPLE, schedule, planKey: plan });
    body = (
      <>
        <p aria-label="Payment example">
          A {money(PAYMENT_EXAMPLE)} payment: the customer pays <strong>{money(pay.total)}</strong>, the business gets{" "}
          <strong>{money(pay.net)}</strong>, Paystack keeps <strong>{money(pay.paystackFee)}</strong>, Fowlex{" "}
          <strong>{money(pay.fowlexCharge)}</strong>.
        </p>
        <p aria-label="Payout example">
          A {money(PAYOUT_EXAMPLE)} payout: <strong>{money(out.total)}</strong> leaves the wallet, the person paid gets{" "}
          <strong>{money(PAYOUT_EXAMPLE)}</strong>, Paystack keeps <strong>{money(out.paystackFee)}</strong>, Fowlex{" "}
          <strong>{money(out.fowlexCharge)}</strong>.
        </p>
      </>
    );
  }
  return (
    <aside
      aria-label="Example"
      className="space-y-3 rounded-2xl border border-line bg-surface-subtle p-4 xl:sticky xl:top-20"
    >
      <p className="text-sm font-semibold text-fg-heading">With these fees</p>
      {plans.length > 1 && (
        <Segmented
          label="Example for a business on"
          value={plan}
          onChange={setPlan}
          options={plans.map((p) => ({ value: p.key, label: p.name }))}
        />
      )}
      <div className="space-y-2 text-sm text-fg" aria-live="polite">
        {body}
      </div>
      <p className="text-xs text-fg-muted">It follows what you type; nothing is saved until you save.</p>
    </aside>
  );
}
