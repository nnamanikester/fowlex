"use client";

import * as React from "react";
import { ArrowRight, CircleCheck } from "lucide-react";

import {
  AmountStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { BankAccountField, type BankState } from "@/components/bank-account-field";
import { HelpLink } from "@/components/help/help-link";
import { Input, Textarea } from "@/components/ui/input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { ADD_STEPS, type AddStep, addSentence, USUAL_JOBS } from "@/lib/people/flow";
import { type EmployeeInput, PAY_TYPES, type PayType, PER, validateEmployee } from "@/lib/people/rules";
import { type BankAccount, formatPhone, normalisePhone } from "@/lib/suppliers/rules";
import type { Prefill, Queued } from "@/components/flow/frame";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import type { EmployeeView } from "@/lib/people/service";
import { cn } from "@/lib/utils";

const PAID: Record<PayType, string> = { monthly: "A month", daily: "A day", "per-batch": "A batch" };
/** The fields asked on a screen of their own; any other problem is under "More detail". */
const ASKED: Partial<Record<keyof EmployeeInput, AddStep>> = {
  name: "name",
  job: "job",
  rateKobo: "pay",
  payType: "pay",
  batchIds: "pay",
  phone: "phone",
};

/** A pill to tap: one of a few short answers beside a bigger question. */
function Pill({ on, onClick, children }: { on: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "focus-ring min-h-12 rounded-full border-2 px-4 text-base font-semibold",
        on ? "border-brand bg-brand-subtle text-brand-fg" : "border-line bg-surface text-fg-muted",
      )}
    >
      {children}
    </button>
  );
}

/**
 * Adding someone who works on the farm, one question a screen (docs/flows.md): their name, their
 * job (a tap for the usual ones), their pay (how much, and a month, a day or a batch), their phone,
 * then one sentence. Their bank account, email, start day, address, next of kin and notes are
 * "More detail"; changing them later is the person's page (employee-sheet.tsx).
 */
export function AddPersonFlow({
  batches,
  today,
  prefill = {},
  quick = false,
  onClose,
  onSaved,
}: {
  batches: { id: string; code: string }[];
  today: string;
  /** Added from a pick step: the name typed there, not asked again. */
  prefill?: Prefill;
  /** Added in the middle of something else: their name, job and pay; the phone is "More detail". */
  quick?: boolean;
  onClose: () => void;
  /** `id` to open their page; `person` the one saved, or kept on the phone with no signal (`queued`). */
  onSaved: (message: string, id?: string, person?: EmployeeView & Queued) => void;
}) {
  // One id and one request for this person: sent again (back online, a second tap), they're one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const [v, setV] = React.useState<EmployeeInput>({
    name: typeof prefill.name === "string" ? prefill.name : "",
    job: "",
    phone: "",
    email: "",
    address: "",
    nextOfKinName: "",
    nextOfKinPhone: "",
    startDate: today,
    payType: "monthly",
    rateKobo: Number.NaN,
    batchIds: [],
    notes: "",
    bank: null,
  });
  const set = <K extends keyof EmployeeInput>(k: K, value: EmployeeInput[K]) => setV((d) => ({ ...d, [k]: value }));
  const [bankState, setBankState] = React.useState<BankState>("empty");
  // The account as the bank named it: kept here so folding "More detail" away doesn't lose it.
  const [bank, setBank] = React.useState<BankAccount | null>(null);
  const [detail, setDetail] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  // A name typed in a pick step isn't asked again; Back goes to where it was typed.
  const [askName, setAskName] = React.useState(() => !v.name.trim());
  const order = ADD_STEPS.filter((s) => (s !== "name" || askName) && (s !== "phone" || !quick));
  const flow = useFlow(order);
  const go = (step: AddStep) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  const errors = validateEmployee(v, { today });
  const name = v.name.trim();
  const first = name.split(" ")[0] || "them";
  const bankUnfinished = ["partial", "checking", "not-found", "unavailable"].includes(bankState);
  const blocker: Partial<Record<AddStep, string>> = {
    name: errors.name,
    job: errors.job,
    pay: errors.rateKobo ? `Type ${first}'s pay ${PER[v.payType]}.` : undefined,
    phone: errors.phone,
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };

  const save = async () => {
    setTried(true);
    setFailure(null);
    const wrong = (Object.keys(errors) as (keyof EmployeeInput)[]).find((f) => !ASKED[f]);
    if (wrong || bankUnfinished) {
      setDetail(true);
      return;
    }
    // A bank account is checked with the bank: that needs a signal, so it waits for their page.
    if (v.bank && typeof navigator !== "undefined" && navigator.onLine === false) {
      setFailure({
        status: 0,
        code: "network",
        message:
          "A bank account is checked with the bank, so it needs a signal. Save without it and add it on their page later.",
      });
      setDetail(true);
      return;
    }
    setBusy(true);
    try {
      // With no signal they're kept on the phone under the id made here, so whatever asked for them
      // can use them now and be kept after (docs/flows.md, "Added offline, used offline").
      const sent = await sendOrKeep<EmployeeView>(
        "/api/employees",
        { ...v, id },
        { requestId, label: `New person: ${name}`, adds: { kind: "person", name } },
      );
      if (sent.queued) {
        const kept = { ...v, id, version: 0, status: "active", leftOn: null, bank: null, queued: requestId };
        return onSaved(
          `${name} is saved on this phone. They're sent when the signal is back.`,
          undefined,
          kept as unknown as EmployeeView & Queued,
        );
      }
      onSaved(`${name} added.`, sent.result.id, sent.result);
    } catch (e) {
      const problem = asProblem(e);
      // A field asked on its own screen goes back there; the others open "More detail".
      const step = problem.field ? ASKED[problem.field as keyof EmployeeInput] : undefined;
      if (step === "name") setAskName(true);
      if (step === "phone" && quick) setDetail(true);
      else if (step) go(step);
      else if (problem.field) setDetail(true);
      setFailure(problem);
    } finally {
      setBusy(false);
    }
  };

  const detailProblem = tried
    ? (Object.entries(errors).find(([f]) => !ASKED[f as keyof EmployeeInput])?.[1] ??
      (bankUnfinished ? "Finish the bank account so the bank can name it, or clear both fields." : undefined))
    : undefined;
  const problem = failure?.message ?? (tried ? (flow.at === "confirm" ? detailProblem : blocker[flow.at]) : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: `Add ${first}`, onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : flow.at === "phone" && !v.phone.trim()
        ? {
            label: (
              <>
                No phone, next <ArrowRight />
              </>
            ),
            onClick: next,
          }
        : flow.at === "job" && !v.job.trim()
          ? {
              label: (
                <>
                  Skip <ArrowRight />
                </>
              ),
              onClick: next,
            }
          : nextAction(next);
  const show = (f: keyof EmployeeInput) => (failure?.field === f ? failure.message : tried ? errors[f] : undefined);

  return (
    <FlowSheet
      title="Add someone"
      help={<HelpLink screen="sheet:add-person" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "name" && (
        <Question title="What's their name?" hint="Someone who works on the farm.">
          <Field id="name" label="Name">
            {(a11y) => (
              <Input
                {...a11y}
                autoFocus
                autoComplete="off"
                maxLength={120}
                value={v.name}
                aria-invalid={(tried && !!blocker.name) || undefined}
                placeholder="Ade Bello"
                onChange={(e) => set("name", e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && next()}
                className="h-14 text-lg sm:text-lg"
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "job" && (
        <Question title={`What does ${first} do?`} hint="Tap one, or type it.">
          <div className="space-y-4">
            <div className="flex flex-wrap gap-2">
              {USUAL_JOBS.map((job) => (
                <Pill
                  key={job}
                  on={v.job === job}
                  onClick={() => {
                    set("job", job);
                    go("pay");
                  }}
                >
                  {job}
                </Pill>
              ))}
            </div>
            <Field id="job" label="Or type their job">
              {(a11y) => (
                <Input
                  {...a11y}
                  maxLength={120}
                  value={v.job}
                  placeholder="Poultry attendant"
                  onChange={(e) => set("job", e.target.value)}
                  onKeyDown={(e) => e.key === "Enter" && next()}
                  className="h-14 text-lg sm:text-lg"
                />
              )}
            </Field>
          </div>
        </Question>
      )}

      {flow.at === "pay" && (
        <Question title={`What's ${first}'s pay?`}>
          <div className="space-y-5">
            <AmountStep
              id="rateKobo"
              label={`Pay ${PER[v.payType]}`}
              value={Number.isFinite(v.rateKobo) ? v.rateKobo : null}
              onChange={(k) => set("rateKobo", k ?? Number.NaN)}
              invalid={tried && !!blocker.pay}
            />
            <fieldset className="min-w-0 space-y-2">
              <legend className="mb-1 text-base font-semibold text-fg">Paid</legend>
              <div className="flex flex-wrap gap-2">
                {PAY_TYPES.map((p) => (
                  <Pill key={p} on={v.payType === p} onClick={() => set("payType", p)}>
                    {PAID[p]}
                  </Pill>
                ))}
              </div>
              {v.payType === "daily" && (
                <p className="text-base text-fg-muted">Payroll counts the days ticked on attendance.</p>
              )}
            </fieldset>
            {v.payType === "per-batch" && (
              <fieldset className="min-w-0 space-y-2">
                <legend className="mb-1 text-base font-semibold text-fg">Looks after</legend>
                {batches.length ? (
                  <div className="flex flex-wrap gap-2">
                    {batches.map((b) => {
                      const on = v.batchIds.includes(b.id);
                      return (
                        <Pill
                          key={b.id}
                          on={on}
                          onClick={() =>
                            set("batchIds", on ? v.batchIds.filter((x) => x !== b.id) : [...v.batchIds, b.id])
                          }
                        >
                          {b.code}
                        </Pill>
                      );
                    })}
                  </div>
                ) : (
                  <p className="text-base text-fg-muted">No batches on the farm yet.</p>
                )}
                <p className="text-base text-fg-muted">Paid for each batch in the month it&apos;s closed.</p>
              </fieldset>
            )}
          </div>
        </Question>
      )}

      {flow.at === "phone" && (
        <Question title={`${first}'s phone number?`} hint="To call them from here. Leave it empty if they have none.">
          <Field id="phone" label="Phone">
            {(a11y) => (
              <Input
                {...a11y}
                autoFocus
                type="tel"
                inputMode="tel"
                value={v.phone}
                aria-invalid={(tried && !!blocker.phone) || undefined}
                placeholder="0803 123 4567"
                onChange={(e) => set("phone", e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && next()}
                className="h-14 text-lg sm:text-lg"
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>
              {addSentence({ ...v, phone: v.phone.trim() ? formatPhone(normalisePhone(v.phone) ?? v.phone) : "" })}
            </ConfirmSentence>
            <MoreDetail label="More detail: bank account, email, start day" open={detail} onOpenChange={setDetail}>
              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-semibold text-fg">Bank account for their pay</legend>
                <BankAccountField
                  value={bank}
                  onChange={(account) => {
                    setBank(account);
                    set("bank", account);
                  }}
                  onState={setBankState}
                  error={
                    tried && bankUnfinished ? "Finish it so the bank can name it, or clear both fields." : show("bank")
                  }
                />
                <p className="text-sm text-fg-muted">So payroll can pay them by transfer from the wallet.</p>
              </fieldset>
              <Field id="email" label="Email" error={show("email")} hint="Optional. For payslips, and a Fowlex login">
                {(a11y) => (
                  <Input {...a11y} type="email" value={v.email} onChange={(e) => set("email", e.target.value)} />
                )}
              </Field>
              <Field id="startDate" label="Started on" error={show("startDate")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="date"
                    value={v.startDate}
                    max={today}
                    onChange={(e) => set("startDate", e.target.value)}
                  />
                )}
              </Field>
              <Field id="address" label="Address" error={show("address")} hint="Optional">
                {(a11y) => (
                  <Input {...a11y} value={v.address} maxLength={300} onChange={(e) => set("address", e.target.value)} />
                )}
              </Field>
              <Field id="nextOfKinName" label="Next of kin" error={show("nextOfKinName")} hint="Optional">
                {(a11y) => (
                  <Input
                    {...a11y}
                    value={v.nextOfKinName}
                    maxLength={120}
                    onChange={(e) => set("nextOfKinName", e.target.value)}
                  />
                )}
              </Field>
              <Field id="nextOfKinPhone" label="Next of kin's phone" error={show("nextOfKinPhone")} hint="Optional">
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="tel"
                    inputMode="tel"
                    value={v.nextOfKinPhone}
                    onChange={(e) => set("nextOfKinPhone", e.target.value)}
                  />
                )}
              </Field>
              <Field id="notes" label="Notes" error={show("notes")} hint="Optional">
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    rows={2}
                    maxLength={500}
                    value={v.notes}
                    onChange={(e) => set("notes", e.target.value)}
                  />
                )}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
