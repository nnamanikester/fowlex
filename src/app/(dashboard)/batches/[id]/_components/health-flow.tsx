"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Banknote, CircleCheck, CreditCard, HandCoins, Landmark, Pill, Stethoscope, Syringe } from "lucide-react";

import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  DayStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  type Option,
  PickStep,
  Question,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { type AuthError, asProblem } from "@/lib/auth/client";
import type { BatchView } from "@/lib/batches/service";
import { dayWords } from "@/lib/flows/words";
import {
  dueWords,
  healthOrder,
  type HealthStep,
  healthSentence,
  meatWords,
  NOT_IN_STORE,
  OTHER_VACCINE,
  type PaidHow,
  usualOf,
  vaccineName,
} from "@/lib/health/flow";
import { type Dose, type HealthKind, ROUTES, vaccineFor } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { quantity as amountOf, type Unit } from "@/lib/inventory/rules";
import { refreshWhenOnline, sendOrKeep } from "@/lib/offline/outbox";
import { cn } from "@/lib/utils";

export type StockChoice = {
  id: string;
  name: string;
  unit: string;
  /** Its kind in the store (vaccine, medication…), so vaccines and drugs are offered apart. */
  category?: string;
  onHand: number;
  /** A drug's days before birds can go for meat, from its item. */
  withdrawalDays?: number | null;
};

/** The way the person last paid for something, kept on this phone (shared with Spend money). */
const METHOD_KEY = "fowlex.spend.method";
const PAID: Option<PaidHow>[] = [
  { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
  { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
  { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
  { value: "later", title: "Still owed", detail: "Shows as owed until it's paid", icon: <HandCoins aria-hidden /> },
];
const KINDS: Option<HealthKind>[] = [
  { value: "vaccination", title: "A vaccine", detail: "From the programme, or another", icon: <Syringe aria-hidden /> },
  { value: "medication", title: "Medicine", detail: "A drug, vitamins, a dewormer", icon: <Pill aria-hidden /> },
  {
    value: "vet-visit",
    title: "The vet came",
    detail: "What it cost and what they said",
    icon: <Stethoscope aria-hidden />,
  },
];
const DRINKING_WATER = "Drinking water";

const lastMethod = (): PaidHow | null => {
  try {
    const kept = window.localStorage.getItem(METHOD_KEY);
    return PAID.some((p) => p.value === kept) ? (kept as PaidHow) : null;
  } catch {
    return null;
  }
};
const keepMethod = (method: PaidHow) => {
  try {
    window.localStorage.setItem(METHOD_KEY, method);
  } catch {
    // Private browsing: it's only a convenience.
  }
};
const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * A vaccine, medicine or the vet, one question a screen (docs/flows.md), always for this batch.
 * From a due dose: "Gumboro vaccine for B-2026-05 is due today. Given?" Yes, then the sentence:
 * the method and the vaccine in the store come from the programme and the item. Medicine: which
 * one from the store, how much, and the days birds can't go for meat (asked only when the item
 * doesn't say). The vet: what it cost, paid or owed, and what they found. Saved through the outbox,
 * so it's kept on the phone with no signal.
 */
export function HealthFlow({
  batch,
  plan,
  events,
  stock,
  today,
  dose: startDose = null,
  onClose,
}: {
  batch: Pick<BatchView, "id" | "code" | "houseName" | "placedOn">;
  plan: Dose[];
  /** The batch's records, newest first: who usually gives the doses, and how each drug goes in. */
  events: HealthView[];
  stock: StockChoice[];
  today: string;
  /** A due dose from the programme: start at "Given?". */
  dose?: Dose | null;
  onClose: () => void;
}) {
  const router = useRouter();
  const vaccines = stock.filter((s) => s.category === "vaccine");
  const drugs = stock.filter((s) => s.category !== "vaccine");
  const usualGiver = usualOf(events, (e) => (e.kind === "vet-visit" ? null : e.givenBy)) ?? "";

  const [kind, setKind] = React.useState<HealthKind | null>(startDose ? "vaccination" : null);
  const [doseKey, setDoseKey] = React.useState<string | null>(startDose?.key ?? null);
  const [when, setWhen] = React.useState<"today" | "other" | null>(null);
  const [itemId, setItemId] = React.useState<string | null>(null);
  const [name, setName] = React.useState("");
  const [count, setCount] = React.useState(1);
  const [costKobo, setCostKobo] = React.useState<number | null>(null);
  const [costAnswered, setCostAnswered] = React.useState(false);
  const [usualPaid] = React.useState(lastMethod);
  const [paid, setPaid] = React.useState<PaidHow | null>(null);
  const [withdrawal, setWithdrawal] = React.useState(0);
  const [date, setDate] = React.useState(today);
  const [givenBy, setGivenBy] = React.useState(usualGiver);
  const [route, setRoute] = React.useState<string | null>(null);
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean } | null>(null);
  const [requestId] = React.useState(newRequestId);

  const dose = (startDose?.key === doseKey ? startDose : null) ?? plan.find((d) => d.key === doseKey) ?? null;
  const fromPlan = kind === "vaccination" && !!dose;
  const choices = kind === "vaccination" ? vaccines : drugs;
  // A programme dose takes the farm's vaccine for it from the store, when there is one.
  const item = fromPlan
    ? vaccineFor(
        vaccines.filter((v) => v.onHand > 0).map((v) => ({ ...v, category: "vaccine" })),
        dose,
      )
    : (choices.find((s) => s.id === itemId) ?? null);
  const knowsWithdrawal = item?.withdrawalDays !== null && item?.withdrawalDays !== undefined;
  const withdrawalDays = kind === "vet-visit" ? 0 : item && knowsWithdrawal ? item.withdrawalDays! : withdrawal;
  const product = fromPlan ? vaccineName(dose) : kind === "vet-visit" ? name : (item?.name ?? name);
  // How it went in: the programme's, else how this drug went in last time, else drinking water.
  const usualRoute = fromPlan
    ? dose.route
    : (usualOf(events, (e) => (e.product === product ? e.route : null)) ?? DRINKING_WATER);
  const method = kind === "vet-visit" ? "" : (route ?? usualRoute);
  const used = item ? `${amountOf(count, item.unit as Unit)} of ${item.name}` : null;
  // From the store, the stock's cost counts: nothing of its own.
  const cost = item ? 0 : (costKobo ?? 0);

  const { order, settled } = healthOrder({
    fromDose: !!startDose,
    kind,
    doseKey,
    when,
    itemId,
    hasStock: choices.length > 0,
    knowsWithdrawal,
    costAnswered,
    costKobo: costKobo ?? 0,
  });
  const flow = useFlow<HealthStep>(order);
  const go = (step: HealthStep) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const after = (step: HealthStep) => {
    const { order: next } = healthOrder({
      fromDose: !!startDose,
      kind,
      doseKey,
      when,
      itemId,
      hasStock: choices.length > 0,
      knowsWithdrawal,
      costAnswered: true,
      costKobo: costKobo ?? 0,
    });
    return next[next.indexOf(step) + 1];
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  // For a dose bought on the day (from More detail), paid the usual way unless they say it's owed.
  const paidHow: PaidHow = paid ?? (usualPaid && usualPaid !== "later" ? usualPaid : "cash");
  const sentence = kind
    ? healthSentence(
        {
          kind,
          batchCode: batch.code,
          product,
          date,
          route: method,
          givenBy: kind === "vet-visit" ? "" : givenBy,
          used,
          costKobo: cost,
          paid: paidHow,
          notes,
        },
        today,
      )
    : "";
  const meat = kind === "medication" || item ? meatWords(date, withdrawalDays, today) : null;

  // What stops each step going on, said on the bar once they try.
  const blocker: Partial<Record<HealthStep, string>> = {
    name: name.trim() ? undefined : kind === "vaccination" ? "Type the vaccine's name." : "Type the drug's name.",
    count: count > 0 ? undefined : "Say how much was given.",
    paid: paid ? undefined : "Say how it was paid, or that it's still owed.",
    note: notes.trim() || name.trim() ? undefined : "Say what the vet found or did.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    if (flow.at === "cost") {
      setCostAnswered(true);
      go(after("cost"));
      return;
    }
    go(order[flow.index + 1]);
  };

  const save = async () => {
    if (!kind) return;
    setBusy(true);
    setFailure(null);
    try {
      const body = {
        batchId: batch.id,
        date,
        kind,
        product: product.trim(),
        scheduleKey: fromPlan ? dose.key : null,
        route: method,
        dose: used && item ? amountOf(count, item.unit as Unit) : "",
        givenBy: kind === "vet-visit" ? "" : givenBy.trim(),
        costKobo: item ? 0 : cost,
        itemId: item?.id ?? null,
        quantity: item ? count : null,
        withdrawalDays,
        notes: notes.trim(),
        paidBy: paidHow,
      };
      const sent = await sendOrKeep("/api/health", body, {
        requestId,
        label: `${product.trim() || "Vet visit"} for ${batch.code}`,
      });
      if (paid && cost > 0) keepMethod(paid);
      setDone({ sentence: [sentence, meat].filter(Boolean).join(" "), offline: sent.queued });
      if (!sent.queued) refreshWhenOnline(router);
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const title =
    kind === "vet-visit"
      ? "Record the vet's visit"
      : kind === "medication"
        ? "Record medicine"
        : kind
          ? "Record a vaccine"
          : "Record health";
  // The batch's code kept on one line in a big question ("B-2026-05", never "B-" then "2026-05").
  const code = batch.code.replace(/-/g, "\u2011");
  const help = <HelpLink screen="sheet:health" />;
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]} help={help}>
        <FlowDone
          offline={done.offline}
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{done.sentence}</ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: "Save", onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : ["name", "count", "cost", "withdrawal", "note", "day"].includes(flow.at)
        ? nextAction(next)
        : null;
  // Doses still to give, for "Which vaccine?".
  const open = plan.filter((d) => d.state !== "given" && d.state !== "before-arrival");

  return (
    <FlowSheet
      title={title}
      help={help}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={settled ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "kind" && (
        <Question title={`What was given to ${code}?`}>
          <ChoiceStep
            options={KINDS}
            value={kind}
            onChoose={(k) => {
              if (k !== kind) {
                setItemId(null);
                setDoseKey(null);
                setWhen(null);
                setRoute(null);
                setCostAnswered(false);
              }
              setKind(k);
              const path = healthOrder({
                fromDose: false,
                kind: k,
                doseKey: null,
                when: null,
                itemId: null,
                hasStock: (k === "vaccination" ? vaccines : drugs).length > 0,
                knowsWithdrawal: false,
                costAnswered: false,
                costKobo: 0,
              });
              go(path.order[1]);
            }}
          />
        </Question>
      )}

      {flow.at === "dose" && (
        <Question title="Which vaccine?">
          <PickStep
            label="Search vaccines"
            value={doseKey}
            options={[
              ...open.map((d) => ({
                id: d.key,
                title: d.vaccine,
                detail: `Day ${d.day} · ${
                  d.state === "overdue"
                    ? `overdue, due ${dayWords(d.dueOn, today)}`
                    : d.state === "due"
                      ? dueWords(d.dueOn, today).replace(/^is /, "")
                      : `not due until ${dayWords(d.dueOn, today)}`
                }`,
              })),
              { id: OTHER_VACCINE, title: "Another vaccine", detail: "Not in the programme" },
            ]}
            onPick={(id) => {
              setDoseKey(id);
              setItemId(null);
              go(id === OTHER_VACCINE ? (vaccines.length ? "item" : "name") : "given");
            }}
          />
        </Question>
      )}

      {flow.at === "given" && dose && (
        <Question
          title={`${vaccineName(dose)} for ${code} ${dueWords(dose.dueOn, today)}. Given?`}
          hint={`${dose.route}, day ${dose.day} of the programme.${item ? ` From the store: ${item.name}.` : ""}`}
        >
          <ChoiceStep
            options={[
              { value: "today", title: "Yes, today" },
              { value: "other", title: "Yes, on another day" },
              { value: "not", title: "Not yet", detail: "It stays on the programme as due" },
            ]}
            value={when}
            onChoose={(w) => {
              if (w === "not") return onClose();
              setWhen(w);
              if (w === "today") {
                setDate(today);
                go("confirm");
              } else {
                if (date === today) setDate(dose.dueOn < today && dose.dueOn >= batch.placedOn ? dose.dueOn : today);
                go("day");
              }
            }}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title="When was it given?">
          <DayStep
            value={date}
            onChange={setDate}
            today={today}
            min={batch.placedOn}
            also={dose && dose.dueOn < today ? { label: "The day it was due", day: dose.dueOn } : null}
          />
        </Question>
      )}

      {flow.at === "item" && (
        <Question
          title={kind === "vaccination" ? "Which vaccine?" : "Which medicine?"}
          hint="From your store, so it comes off what's left."
        >
          <PickStep
            label={kind === "vaccination" ? "Search vaccines" : "Search medicines"}
            value={itemId}
            options={[
              ...choices.map((s) => ({
                id: s.id,
                title: s.name,
                detail: `${amountOf(s.onHand, s.unit as Unit)} left`,
              })),
              { id: NOT_IN_STORE, title: "Not in the store", detail: "Type its name" },
            ]}
            onPick={(id) => {
              setItemId(id);
              setCount(1);
              go(id === NOT_IN_STORE ? "name" : "count");
            }}
          />
        </Question>
      )}

      {flow.at === "name" && (
        <Question
          title={kind === "vaccination" ? "What's the vaccine called?" : "What's the medicine called?"}
          hint="As it's written on the pack."
        >
          <Field id="health-name" label="Name">
            {(a11y) => (
              <Input
                {...a11y}
                autoFocus
                maxLength={120}
                value={name}
                aria-invalid={(tried && !!blocker.name) || undefined}
                placeholder={kind === "vaccination" ? "Fowl pox" : "Amprolium"}
                onChange={(e) => setName(e.target.value)}
                className="h-14 text-lg sm:text-lg"
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "count" && item && (
        <Question
          title={`How much ${item.name} was given?`}
          hint={`${amountOf(item.onHand, item.unit as Unit)} left in the store.`}
        >
          <CountStep
            id="health-count"
            label={item.name}
            unit={item.unit}
            value={count}
            onChange={setCount}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "cost" && (
        <Question
          title={kind === "vet-visit" ? "What did the vet charge?" : `What did ${name.trim() || "it"} cost?`}
          hint={`Leave it empty if nothing was paid. It goes under Expenses for ${batch.code}, so you don't enter it twice.`}
        >
          <AmountStep id="health-cost" label="Cost in all" value={costKobo} onChange={setCostKobo} />
        </Question>
      )}

      {flow.at === "paid" && (
        <Question title="Is it paid?">
          <ChoiceStep
            options={PAID}
            value={paid}
            usual={usualPaid}
            onChoose={(m) => {
              setPaid(m);
              go(order[flow.index + 1]);
            }}
          />
        </Question>
      )}

      {flow.at === "withdrawal" && (
        <Question
          title="How many days before these birds can be sold for meat?"
          hint="It's on the label, often as the “withdrawal period”. 0 if the label says none."
        >
          <div className="space-y-4">
            <CountStep
              id="health-withdrawal"
              label="Days"
              unit="days"
              value={withdrawal}
              onChange={setWithdrawal}
              min={0}
              max={90}
            />
            <p className="text-base text-fg-muted" aria-live="polite">
              {withdrawal > 0 ? meatWords(date, withdrawal, today) : "They can go for meat at any time."}
            </p>
          </div>
        </Question>
      )}

      {flow.at === "note" && (
        <Question title="What did the vet find or do?" hint="In your own words, so it's there next time.">
          <Field id="health-notes" label="What the vet said">
            {(a11y) => (
              <Textarea
                {...a11y}
                rows={4}
                maxLength={500}
                value={notes}
                aria-invalid={(tried && !!blocker.note) || undefined}
                placeholder="Coccidiosis in house 2. Amprolium in the water for 5 days."
                onChange={(e) => setNotes(e.target.value)}
                className="text-lg"
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "confirm" && kind && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>
              {sentence}
              {meat && <span className="mt-2 block text-lg text-warning-fg">{meat}</span>}
            </ConfirmSentence>
            <MoreDetail>
              {kind !== "vet-visit" && (
                <Field id="health-givenBy" label="Who gave it" hint="Optional">
                  {(a11y) => (
                    <Input {...a11y} maxLength={120} value={givenBy} onChange={(e) => setGivenBy(e.target.value)} />
                  )}
                </Field>
              )}
              {kind !== "vet-visit" && (
                <fieldset className="space-y-2">
                  <legend className="text-sm font-medium text-fg">How it was given</legend>
                  <div className="flex flex-wrap gap-2">
                    {[...new Set([...ROUTES, method])].map((r) => (
                      <button
                        key={r}
                        type="button"
                        aria-pressed={method === r}
                        onClick={() => setRoute(r)}
                        className={cn(
                          "focus-ring min-h-11 rounded-full border-2 px-4 text-base font-semibold",
                          method === r
                            ? "border-brand bg-brand-subtle text-fg"
                            : "border-line bg-surface text-fg-muted",
                        )}
                      >
                        {r}
                      </button>
                    ))}
                  </div>
                </fieldset>
              )}
              {fromPlan && item && (
                <CountStep
                  id="health-used"
                  label={`${item.name} used`}
                  unit={item.unit}
                  value={count}
                  onChange={setCount}
                  min={0.5}
                />
              )}
              {fromPlan && !item && (
                <Field id="health-cost-more" label="What it cost" hint="Only if it was bought for this">
                  {(a11y) => <MoneyInput {...a11y} value={costKobo} onChange={(k) => setCostKobo(k)} placeholder="0" />}
                </Field>
              )}
              {fromPlan && !item && cost > 0 && (
                <Segmented
                  label="Paid"
                  className="w-full"
                  value={paid === "later" ? "later" : "paid"}
                  onChange={(v) =>
                    setPaid(v === "later" ? "later" : usualPaid && usualPaid !== "later" ? usualPaid : "cash")
                  }
                  options={[
                    { value: "paid", label: "Paid already" },
                    { value: "later", label: "Still owed" },
                  ]}
                />
              )}
              {kind === "vet-visit" && (
                <Field id="health-vet" label="The vet or clinic" hint="Optional">
                  {(a11y) => <Input {...a11y} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />}
                </Field>
              )}
              {!(fromPlan && when === "other") && (
                <Field id="health-date" label={kind === "vet-visit" ? "The day the vet came" : "The day it was given"}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      type="date"
                      value={date}
                      min={batch.placedOn}
                      max={today}
                      onChange={(e) => e.target.value && setDate(e.target.value)}
                    />
                  )}
                </Field>
              )}
              {kind !== "vet-visit" && (
                <Field id="health-notes-more" label="Notes" hint="Optional">
                  {(a11y) => (
                    <Input {...a11y} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
                  )}
                </Field>
              )}
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
