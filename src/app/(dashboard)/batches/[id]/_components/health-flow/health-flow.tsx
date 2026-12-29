"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";

import { ChoiceStep, FlowBar, FlowSheet, nextAction, Question, useFlow } from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { type AuthError, asProblem } from "@/lib/auth/client";
import type { BatchView } from "@/lib/batches/service";
import {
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
import { type Dose, type HealthKind, vaccineFor } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { quantity as amountOf, type Unit } from "@/lib/inventory/rules";
import { refreshWhenOnline, sendOrKeep } from "@/lib/offline/outbox";

import { AmountGivenStep } from "./amount-given-step";
import { ConfirmStep } from "./confirm-step";
import { HealthDone } from "./health-done";
import { CostStep } from "./cost-step";
import { DoseStep } from "./dose-step";
import { GivenDayStep } from "./given-day-step";
import { GivenStep } from "./given-step";
import { DRINKING_WATER, PAID, type StockChoice, keepMethod, lastMethod, newRequestId } from "./helpers";
import { ItemStep } from "./item-step";
import { KindStep } from "./kind-step";
import { NameStep } from "./name-step";
import { NoteStep } from "./note-step";
import { WithdrawalStep } from "./withdrawal-step";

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
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean; requestId?: string } | null>(null);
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
      setDone({ sentence: [sentence, meat].filter(Boolean).join(" "), offline: sent.queued, requestId });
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
  if (done) return <HealthDone title={title} help={help} done={done} onClose={onClose} />;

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
        <KindStep
          code={code}
          kind={kind}
          vaccines={vaccines}
          drugs={drugs}
          go={go}
          s={{ setItemId, setDoseKey, setWhen, setRoute, setCostAnswered, setKind }}
        />
      )}

      {flow.at === "dose" && (
        <DoseStep
          open={open}
          doseKey={doseKey}
          today={today}
          onPick={(id) => {
            setDoseKey(id);
            setItemId(null);
            go(id === OTHER_VACCINE ? (vaccines.length ? "item" : "name") : "given");
          }}
        />
      )}

      {flow.at === "given" && dose && (
        <GivenStep
          dose={dose}
          code={code}
          today={today}
          item={item}
          when={when}
          date={date}
          placedOn={batch.placedOn}
          onClose={onClose}
          setWhen={setWhen}
          setDate={setDate}
          go={go}
        />
      )}

      {flow.at === "day" && (
        <GivenDayStep date={date} setDate={setDate} today={today} placedOn={batch.placedOn} dose={dose} />
      )}

      {flow.at === "item" && (
        <ItemStep
          kind={kind}
          itemId={itemId}
          choices={choices}
          onPick={(id) => {
            setItemId(id);
            setCount(1);
            go(id === NOT_IN_STORE ? "name" : "count");
          }}
        />
      )}

      {flow.at === "name" && <NameStep kind={kind} name={name} setName={setName} invalid={tried && !!blocker.name} />}

      {flow.at === "count" && item && (
        <AmountGivenStep item={item} count={count} setCount={setCount} invalid={tried && !!blocker.count} />
      )}

      {flow.at === "cost" && (
        <CostStep kind={kind} name={name} batchCode={batch.code} costKobo={costKobo} setCostKobo={setCostKobo} />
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
        <WithdrawalStep withdrawal={withdrawal} setWithdrawal={setWithdrawal} date={date} today={today} />
      )}

      {flow.at === "note" && <NoteStep notes={notes} setNotes={setNotes} invalid={tried && !!blocker.note} />}

      {flow.at === "confirm" && kind && (
        <ConfirmStep
          kind={kind}
          sentence={sentence}
          meat={meat}
          givenBy={givenBy}
          setGivenBy={setGivenBy}
          method={method}
          setRoute={setRoute}
          fromPlan={fromPlan}
          item={item}
          count={count}
          setCount={setCount}
          costKobo={costKobo}
          setCostKobo={setCostKobo}
          cost={cost}
          paid={paid}
          setPaid={setPaid}
          usualPaid={usualPaid}
          name={name}
          setName={setName}
          when={when}
          date={date}
          setDate={setDate}
          placedOn={batch.placedOn}
          today={today}
          notes={notes}
          setNotes={setNotes}
        />
      )}
    </FlowSheet>
  );
}
