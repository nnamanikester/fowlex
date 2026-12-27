"use client";

import * as React from "react";
import { ArrowRightLeft } from "lucide-react";

import { Field } from "@/components/auth";
import {
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  PickStep,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { amountWords, moveSentence } from "@/lib/inventory/flow";
import type { ItemView } from "@/lib/inventory/items";
import { queuedOf, sendOrKeep, useRequestId } from "@/lib/offline/outbox";

type Step = "farm" | "count" | "confirm";

/**
 * Moving some of an item to another farm of the business, one question a screen (docs/flows.md):
 * which farm (not asked when there's only one other), how many, then the sentence and Save. It
 * leaves at what it cost and arrives there at the same cost, so it isn't spending or usage.
 * Through the outbox, so it keeps with no signal.
 */
export function MoveFlow({
  item,
  farms,
  today,
  showMoney = true,
  onClose,
  onSaved,
}: {
  item: Pick<ItemView, "id" | "name" | "unit" | "onHand" | "avgCostKobo"> & { queued?: string };
  /** The business's other farms. */
  farms: { id: string; name: string }[];
  today: string;
  showMoney?: boolean;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [toFarmId, setToFarmId] = React.useState<string | null>(farms.length === 1 ? farms[0].id : null);
  const [n, setN] = React.useState(0);
  const [date, setDate] = React.useState(today);
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean } | null>(null);
  const [requestId] = useRequestId();

  const order: Step[] = [...(farms.length > 1 ? (["farm"] as const) : []), "count", "confirm"];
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

  const farm = farms.find((f) => f.id === toFarmId);
  const inStore = Math.max(0, item.onHand);
  const words = (x: number) => amountWords(x, item.unit);
  const blocker: Partial<Record<Step, string>> = {
    count:
      inStore <= 0
        ? "There's none in store to move."
        : !(n > 0)
          ? "Say how many to move."
          : n > inStore
            ? `Only ${words(inStore)} in store to move.`
            : undefined,
  };
  const sentence = moveSentence(
    {
      name: item.name,
      unit: item.unit,
      count: n,
      farm: farm?.name ?? "",
      date,
      valueKobo: showMoney && item.avgCostKobo !== null ? Math.round(n * item.avgCostKobo) : null,
    },
    today,
  );
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };

  const save = async () => {
    if (!farm) return;
    setBusy(true);
    setFailure(null);
    const what = `${words(n)} of ${item.name} moved to ${farm.name}`;
    try {
      const sent = await sendOrKeep(
        "/api/inventory/transfers",
        { itemId: item.id, toFarmId: farm.id, quantity: n, date, notes: notes.trim() },
        { requestId, label: what, after: [queuedOf(item) && { requestId: queuedOf(item)!, field: "itemId" }] },
      );
      setDone({ sentence: `${what.replace(/^./, (c) => c.toUpperCase())}.`, offline: sent.queued });
      onSaved();
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      // Too many to move, said by the farm: back to how many.
      if (problem.field === "quantity") flow.go("count");
    } finally {
      setBusy(false);
    }
  };

  const title = "Move to another farm";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          title="Moved"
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
      ? { label: "Move it", onClick: () => void save(), loading: busy, icon: <ArrowRightLeft /> }
      : flow.at === "count"
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:stock-move" />}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "farm" && (
        <Question title={`Which farm is the ${item.name} going to?`}>
          <PickStep
            label="Search farms"
            value={toFarmId}
            options={farms.map((f) => ({ id: f.id, title: f.name }))}
            onPick={(id) => {
              setToFarmId(id);
              go("count");
            }}
          />
        </Question>
      )}

      {flow.at === "count" && (
        <Question
          title={`How many ${item.unit}s are going to ${farm?.name ?? "the other farm"}?`}
          hint={`${words(inStore).replace(/^./, (c) => c.toUpperCase())} in store.`}
        >
          <CountStep
            id="quantity"
            label={`${item.unit[0].toUpperCase()}${item.unit.slice(1)}s to move`}
            unit={item.unit}
            value={n}
            onChange={setN}
            max={Math.floor(inStore)}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              <Field id="date" label="Moved on">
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
