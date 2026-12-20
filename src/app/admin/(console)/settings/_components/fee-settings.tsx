"use client";

import * as React from "react";

import { Field, FormAlert } from "@/components/auth";
import { Panel } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { asProblem, type AuthError, authRequest } from "@/lib/auth/client";
import { formatNairaPlain, nairaToKobo } from "@/lib/money";
import type { ChargeRate, FeePayer, FeeSchedule } from "@/lib/money/charges";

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
          await authRequest("/api/settings/fees", "PATCH", {
            schedule: {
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
                Object.entries(fowlex).map(([key, r]) => [
                  key,
                  { payment: rateOf(r.payment), payout: rateOf(r.payout) },
                ]),
              ),
            },
            reason,
          });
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
              <Input {...a11y} inputMode="decimal" value={payPercent} onChange={(e) => setPayPercent(e.target.value)} />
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
              <Field id={`band-${i}-up-to`} label={i === bands.length - 1 ? "Above that" : `Band ${i + 1}: up to (₦)`}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    value={b.upTo}
                    disabled={i === bands.length - 1}
                    onChange={(e) =>
                      setBands((all) => all.map((x, j) => (j === i ? { ...x, upTo: e.target.value } : x)))
                    }
                  />
                )}
              </Field>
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
        <div className="space-y-5 px-5 py-4">
          {plans.map((p) => (
            <fieldset key={p.key} className="space-y-3">
              <legend className="text-sm font-semibold text-fg">{p.name}</legend>
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
                {(["payment", "payout"] as const).map((kind) => (
                  <React.Fragment key={kind}>
                    <Field id={`${p.key}-${kind}-percent`} label={`${p.name} ${kind}s (%)`}>
                      {(a11y) => (
                        <Input
                          {...a11y}
                          inputMode="decimal"
                          value={fowlex[p.key][kind].percent}
                          onChange={(e) => setRate(p.key, kind, "percent", e.target.value)}
                        />
                      )}
                    </Field>
                    <Field id={`${p.key}-${kind}-flat`} label={`${p.name} ${kind}s, plus (₦)`}>
                      {(a11y) => (
                        <Input
                          {...a11y}
                          inputMode="decimal"
                          value={fowlex[p.key][kind].flat}
                          onChange={(e) => setRate(p.key, kind, "flat", e.target.value)}
                        />
                      )}
                    </Field>
                  </React.Fragment>
                ))}
              </div>
            </fieldset>
          ))}
        </div>
      </Panel>
      <Field
        id={`fees-reason-${initial.countryCode}`}
        label="Why the fees changed"
        hint="At least 10 characters. It's kept in the audit log."
        error={error("reason")}
      >
        {(a11y) => <Textarea {...a11y} rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      <div className="flex items-center justify-end gap-3">
        {done && (
          <p role="status" className="text-sm text-success-fg">
            Saved. New charges use it from now on.
          </p>
        )}
        <Button type="submit" loading={busy}>
          Save fees
        </Button>
      </div>
    </form>
  );
}
