"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import { AmountOf, keepMethod, lastMethod, PAID } from "../../_components/stock-steps";
import { Field } from "@/components/auth";
import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  DayStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import {
  amountWords,
  countOrder,
  countSentence,
  type CountStep,
  differenceOf,
  openingSentence,
  type PaidHow,
} from "@/lib/inventory/flow";
import type { ItemView } from "@/lib/inventory/items";
import { queuedOf, sendOrKeep, useRequestId } from "@/lib/offline/outbox";

type Step = CountStep | "day";
type Item = Pick<ItemView, "id" | "name" | "unit" | "onHand" | "avgCostKobo" | "lastBought"> & { queued?: string };

/**
 * Counting one item, one question a screen (docs/flows.md): how many are there, in bags and how
 * full the open one is. Less than the store showed comes off stock as used; more asks where it came
 * from: bought and never recorded (what it all cost, paid or owed: it goes into spending) or
 * miscounted before. Then the sentence and Save, through the outbox so it keeps with no signal.
 *
 * `opening` is the first count of an item with no history: what's on the shelf, what it all cost,
 * paid or owed, and the day it was bought, so it goes into spending as the purchase it was.
 */
export function CountFlow({
  item,
  today,
  opening = false,
  onClose,
  onSaved,
}: {
  item: Item;
  today: string;
  opening?: boolean;
  onClose: () => void;
  /** Saved, or kept on the phone: the page refreshes when there's a signal. */
  onSaved: () => void;
}) {
  const [n, setN] = React.useState(0);
  const [counted, setCounted] = React.useState(false);
  const [extra, setExtra] = React.useState<"bought" | "miscounted" | null>(null);
  const [costKobo, setCostKobo] = React.useState<number | null>(null);
  const [usualMethod] = React.useState(lastMethod);
  const [paid, setPaid] = React.useState<PaidHow | null>(usualMethod);
  const [date, setDate] = React.useState(today);
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean } | null>(null);
  const [requestId] = useRequestId();

  const difference = opening ? n : differenceOf(n, item.onHand);
  const path = opening
    ? { order: ["count", "cost", "paid", "day", "confirm"] as Step[], settled: true }
    : countOrder({ counted, difference, extra });
  const order = path.order as Step[];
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

  const words = (x: number) => amountWords(x, item.unit);
  const bought = opening || extra === "bought";
  // What it usually costs: the last price paid, else the average, for what's being priced.
  const usualOne = item.lastBought?.unitCostKobo ?? item.avgCostKobo;
  const priced = opening ? n : difference;
  const sentence = opening
    ? openingSentence({ name: item.name, unit: item.unit, count: n, costKobo: costKobo ?? 0, paid, date }, today)
    : countSentence({ name: item.name, unit: item.unit, counted: n, difference, extra, costKobo, paid, date }, today);

  const blocker: Partial<Record<Step, string>> = {
    count: opening && !(n > 0) ? "Say how many there are." : undefined,
    cost: costKobo === null || (!opening && !costKobo) ? "Type what it all cost." : undefined,
    paid: paid ? undefined : "Say how it was paid, or that it's still owed.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    if (flow.at === "count" && !opening) {
      setCounted(true);
      const after = countOrder({ counted: true, difference, extra }).order;
      go(after[1]);
      return;
    }
    go(order[flow.index + 1]);
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    const label = opening ? `${words(n)} of ${item.name} on the shelf` : `Counted ${words(n)} of ${item.name}`;
    try {
      const sent = await sendOrKeep(
        "/api/inventory/movements",
        opening
          ? {
              itemId: item.id,
              type: "opening",
              date,
              notes: notes.trim(),
              quantity: n,
              totalKobo: costKobo,
              paidBy: paid,
            }
          : {
              itemId: item.id,
              type: "count",
              date,
              notes: notes.trim(),
              counted: n,
              // The moment it was counted: sent later, what was recorded since stays.
              countedAt: new Date().toISOString(),
              ...(difference > 0 && { extra, ...(extra === "bought" && { totalKobo: costKobo, paidBy: paid }) }),
            },
        { requestId, label, after: [queuedOf(item) && { requestId: queuedOf(item)!, field: "itemId" }] },
      );
      if (bought && paid) keepMethod(paid);
      setDone({ sentence, offline: sent.queued });
      onSaved();
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const title = opening ? "Say what's on the shelf" : "Record a count";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          offline={done.offline}
          requestId={requestId}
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
      : ["count", "cost", "day"].includes(flow.at) || (flow.at === "paid" && paid)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:stock-count" />}
      index={flow.index}
      count={path.settled ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "count" && (
        <Question
          title={
            opening
              ? `How many ${item.unit}s of ${item.name} are on the shelf now?`
              : `How many ${item.unit}s of ${item.name} are there?`
          }
          hint={
            item.unit === "bag"
              ? "Count the full bags, then show how full the open one is."
              : "Count what's really there."
          }
        >
          <AmountOf
            id="counted"
            item={item}
            value={n}
            onChange={(x) => {
              setN(x);
              // A new number may change the path: where any extra came from is asked again.
              setCounted(false);
            }}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "extra" && (
        <Question
          title={`That's ${words(difference)} more than the store showed. Where did ${difference === 1 ? "it" : "they"} come from?`}
        >
          <ChoiceStep
            value={extra}
            onChoose={(e) => {
              setExtra(e);
              go(e === "bought" ? "cost" : "confirm");
            }}
            options={[
              { value: "bought", title: "Bought, and not recorded", detail: "It goes into spending" },
              { value: "miscounted", title: "Miscounted before", detail: "The stock is put right, with no spending" },
            ]}
          />
        </Question>
      )}

      {flow.at === "cost" && (
        <Question title={`What did the ${words(priced)} cost in all?`} hint={`For all ${words(priced)}, not for one.`}>
          <AmountStep
            id="costKobo"
            label="Cost in all"
            value={costKobo}
            onChange={setCostKobo}
            usualKobo={usualOne ? Math.round(usualOne * priced) : null}
            invalid={tried && !!blocker.cost}
          />
        </Question>
      )}

      {flow.at === "paid" && (
        <Question title="Is it paid?">
          <ChoiceStep
            options={PAID}
            value={paid}
            usual={usualMethod}
            onChoose={(m) => {
              setPaid(m);
              go(order[flow.index + 1]);
            }}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title="When was it bought?" hint="The day it was paid for, or your best guess.">
          <DayStep value={date} onChange={setDate} today={today} />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              {!opening && (
                <Field id="date" label="Counted on">
                  {(a11y) => (
                    <Input
                      {...a11y}
                      type="date"
                      value={date}
                      max={today}
                      onChange={(e) => e.target.value && setDate(e.target.value)}
                    />
                  )}
                </Field>
              )}
              <Field id="notes" label="Notes" hint="Optional">
                {(a11y) => <Input {...a11y} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
