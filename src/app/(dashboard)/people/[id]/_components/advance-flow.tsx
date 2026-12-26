"use client";

import * as React from "react";
import { Banknote, CircleCheck, Landmark, Send } from "lucide-react";

import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  nextAction,
  type Option,
  PickStep,
  Question,
  useAdded,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Input } from "@/components/ui/input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import type { Queued } from "@/components/flow/frame";
import { newObjectId } from "@/lib/offline/object-id";
import { queuedOf, sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { naira } from "@/lib/flows/words";
import {
  type AdvanceInput,
  type AdvancePayment,
  monthName,
  nextPeriod,
  validateAdvance,
} from "@/lib/people/advance-rules";
import type { AdvanceView } from "@/lib/people/advances";
import { ADVANCE_STEPS, type AdvanceStep, advanceSentence, backWords, SPREADS, spreadWords } from "@/lib/people/flow";
import type { EmployeeView } from "@/lib/people/service";
import { maskAccount } from "@/lib/suppliers/rules";

type Step = AdvanceStep | "who";
const NO_ONE: EmployeeView[] = [];
/** No one chosen yet: only the first question shows. */
const NOBODY = { id: "", name: "", bank: null } as unknown as EmployeeView;

/** How the last advance was handed over, kept on this phone to choose it next time. */
const METHOD_KEY = "fowlex.advance.method";
const read = () => {
  try {
    return window.localStorage.getItem(METHOD_KEY);
  } catch {
    return null;
  }
};
const keep = (value: string) => {
  try {
    window.localStorage.setItem(METHOD_KEY, value);
  } catch {
    // Private browsing: it's only a convenience.
  }
};

/** Which field each question answers; the others (the day, what for) are "More detail". */
const ASKED: Partial<Record<keyof AdvanceInput, AdvanceStep>> = {
  amountKobo: "amount",
  months: "months",
  firstPeriod: "from",
};

/**
 * Money given ahead of pay, one question a screen (docs/flows.md): how much, how they got it,
 * over how many months it comes back, and from which month's pay; then the sentence. Who is the
 * person whose page it's on; opened from People, it's asked first, and someone new can be added
 * there and given it at once. The day (today unless changed) and what it was for are "More
 * detail". Sending it through Paystack (offered only with a checked bank account, online payments
 * and the right to pay) saves it and goes on to the wallet's pay step, as before.
 */
export function AdvanceFlow({
  employee: fixed,
  people = NO_ONE,
  today,
  canSend,
  onClose,
  onSaved,
}: {
  /** The person whose page it's on: who isn't asked. */
  employee?: EmployeeView;
  /** Opened from People: the people to choose from. */
  people?: EmployeeView[];
  today: string;
  /** Paystack from the wallet can be offered (online payments, and allowed to pay). */
  canSend: boolean;
  onClose: () => void;
  /** The advance, or with no signal the one kept on the phone (`queued`). */
  onSaved: (advance: AdvanceView & Queued) => void;
}) {
  const thisMonth = today.slice(0, 7);
  // Someone added from "Who is it for?" is chosen at once.
  // One id and one request for this advance: sent again (back online, a second tap), it's one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const [all, keepPerson] = useAdded(people);
  const [personId, setPersonId] = React.useState<string | null>(fixed?.id ?? null);
  const employee = fixed ?? all.find((p) => p.id === personId) ?? NOBODY;
  const first = employee.name.split(" ")[0] || "their";
  const order: Step[] = [...(fixed ? [] : (["who"] as const)), ...ADVANCE_STEPS];
  const [v, setV] = React.useState<AdvanceInput>({
    employeeId: fixed?.id ?? "",
    date: today,
    amountKobo: Number.NaN,
    months: 1,
    firstPeriod: thisMonth,
    reason: "",
  });
  const set = <K extends keyof AdvanceInput>(k: K, value: AdvanceInput[K]) => setV((d) => ({ ...d, [k]: value }));
  const sendable = canSend && !!employee.bank;
  const [usual] = React.useState(() => {
    const kept = read();
    return kept === "cash" || kept === "transfer" ? (kept as AdvancePayment) : null;
  });
  const [paidBy, setPaidBy] = React.useState<AdvancePayment | null>(usual);
  const [monthsChosen, setMonthsChosen] = React.useState(false);
  const [fromChosen, setFromChosen] = React.useState(false);
  const [detail, setDetail] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const flow = useFlow(order);
  const go = (step: Step) => {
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

  const errors = validateAdvance(v, { today });
  const amount = Number.isFinite(v.amountKobo) ? v.amountKobo : 0;
  const next = () => {
    setTried(true);
    if (flow.at === "amount" && errors.amountKobo) return;
    go(order[flow.index + 1]);
  };

  const save = async () => {
    setTried(true);
    setFailure(null);
    if (!paidBy) return go("how");
    const wrong = (Object.keys(errors) as (keyof AdvanceInput)[]).find((f) => !ASKED[f]);
    if (wrong) return setDetail(true);
    const asked = (Object.keys(errors) as (keyof AdvanceInput)[]).map((f) => ASKED[f]).find(Boolean);
    if (asked) return go(asked);
    // Money moves only with a signal, to someone on Fowlex: Paystack waits for both.
    const waitingFor = queuedOf(employee);
    if (paidBy === "paystack" && (waitingFor || navigator.onLine === false)) {
      setFailure({
        status: 0,
        code: "waiting",
        message: "Sending it with Paystack needs a signal. Record it as cash or a transfer now.",
      });
      return go("how");
    }
    setBusy(true);
    try {
      // With no signal, or for someone added here who's still on the phone, it's kept after them
      // and sent when they're in (docs/flows.md, "Added offline, used offline").
      const sent = await sendOrKeep<AdvanceView>(
        "/api/advances",
        { ...v, id, reason: v.reason.trim(), paidBy },
        {
          requestId,
          label: `Advance of ${naira(amount)} to ${employee.name}`,
          after: [waitingFor && { requestId: waitingFor, field: "employeeId" }],
        },
      );
      if (paidBy !== "paystack") keep(paidBy);
      onSaved(
        sent.queued
          ? ({ ...v, id, amountKobo: amount, expense: null, queued: requestId } as unknown as AdvanceView & Queued)
          : sent.result,
      );
    } catch (e) {
      const problem = asProblem(e);
      const step =
        problem.field === "paidBy" ? "how" : problem.field ? ASKED[problem.field as keyof AdvanceInput] : undefined;
      if (step) go(step);
      else if (problem.field) setDetail(true);
      setFailure(problem);
    } finally {
      setBusy(false);
    }
  };

  const ways: Option<AdvancePayment>[] = [
    ...(sendable && employee.bank
      ? [
          {
            value: "paystack" as const,
            title: "Send it now with Paystack",
            detail: `From the wallet to ${employee.bank.accountName}, ${employee.bank.bankName} ${maskAccount(employee.bank.accountNumber)}. You confirm next.`,
            icon: <Send aria-hidden />,
          },
        ]
      : []),
    { value: "cash", title: "Cash", detail: "Already handed over", icon: <Banknote aria-hidden /> },
    {
      value: "transfer",
      title: "Transfer",
      detail: "Already sent from your own bank app",
      icon: <Landmark aria-hidden />,
    },
  ];

  const later = nextPeriod(thisMonth);
  const show = (f: keyof AdvanceInput) => (failure?.field === f ? failure.message : tried ? errors[f] : undefined);
  const problem =
    failure?.message ??
    (tried
      ? flow.at === "amount"
        ? errors.amountKobo
        : flow.at === "confirm"
          ? Object.entries(errors).find(([f]) => !ASKED[f as keyof AdvanceInput])?.[1]
          : undefined
      : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label: paidBy === "paystack" ? `Next: send ${naira(amount)}` : "Save",
          onClick: () => void save(),
          loading: busy,
          icon: paidBy === "paystack" ? <Send /> : <CircleCheck />,
        }
      : flow.at === "amount" ||
          (flow.at === "how" && paidBy) ||
          (flow.at === "months" && monthsChosen) ||
          (flow.at === "from" && fromChosen)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title="Give an advance"
      help={<HelpLink screen="sheet:advance" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "who" && (
        <Question title="Who is the advance for?">
          <PickStep
            label="Search people"
            value={personId}
            options={all
              .filter((p) => p.status !== "left")
              .map((p) => ({ id: p.id, title: p.name, detail: p.job || undefined }))}
            onPick={(id) => {
              setPersonId(id);
              set("employeeId", id);
              go("amount");
            }}
            add={{
              kind: "person",
              onAdded: (p) => {
                keepPerson(p);
                setPersonId(p.id);
                set("employeeId", p.id);
                go("amount");
              },
            }}
          />
        </Question>
      )}

      {flow.at === "amount" && (
        <Question title={`How much is ${first}'s advance?`} hint="It comes back out of their pay.">
          <AmountStep
            id="amountKobo"
            label="How much"
            value={amount || null}
            onChange={(k) => set("amountKobo", k ?? Number.NaN)}
            invalid={tried && !!errors.amountKobo}
          />
        </Question>
      )}

      {flow.at === "how" && (
        <Question title={`How did ${first} get it?`}>
          <ChoiceStep
            options={ways}
            value={paidBy}
            usual={usual}
            onChoose={(m) => {
              setPaidBy(m);
              go("months");
            }}
          />
        </Question>
      )}

      {flow.at === "months" && (
        <Question title="Paid back over how many months?">
          <ChoiceStep
            options={SPREADS.map((m) => ({
              value: String(m),
              title: m === 1 ? "1 month" : `${m} months`,
              detail: amount ? backWords(amount, m) : undefined,
            }))}
            value={monthsChosen ? String(v.months) : null}
            onChoose={(m) => {
              set("months", Number(m));
              setMonthsChosen(true);
              go("from");
            }}
          />
        </Question>
      )}

      {flow.at === "from" && (
        <Question title="From which month's pay?">
          <ChoiceStep
            options={[thisMonth, later].map((p) => ({
              value: p,
              title: `${monthName(p).split(" ")[0]}'s pay`,
              detail: v.months === 1 ? undefined : spreadWords(p, v.months).replace(/^each month's pay, /, "From "),
            }))}
            value={fromChosen ? v.firstPeriod : null}
            onChoose={(p) => {
              set("firstPeriod", p);
              setFromChosen(true);
              go("confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "confirm" && paidBy && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>
              {advanceSentence({ ...v, name: employee.name, amountKobo: amount, paidBy, today })}
            </ConfirmSentence>
            <MoreDetail label="More detail: the day, what it's for" open={detail} onOpenChange={setDetail}>
              {paidBy !== "paystack" && (
                <Field id="date" label="Given on" error={show("date")}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      type="date"
                      value={v.date}
                      max={today}
                      onChange={(e) => set("date", e.target.value)}
                    />
                  )}
                </Field>
              )}
              <Field id="reason" label="What it's for" error={show("reason")} hint="Optional">
                {(a11y) => (
                  <Input
                    {...a11y}
                    value={v.reason}
                    maxLength={200}
                    placeholder="School fees"
                    onChange={(e) => set("reason", e.target.value)}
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
