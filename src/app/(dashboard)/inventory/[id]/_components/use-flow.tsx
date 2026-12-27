"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import { AmountOf } from "../../_components/stock-steps";
import { Field } from "@/components/auth";
import {
  ConfirmSentence,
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
import { Select } from "@/components/ui/select";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { amountWords, nb, useSentence } from "@/lib/inventory/flow";
import type { ItemView } from "@/lib/inventory/items";
import { queuedOf, sendOrKeep, useRequestId } from "@/lib/offline/outbox";

type Step = "count" | "batch" | "confirm";
/** Used for the farm, not one batch. */
const WHOLE_FARM = "farm";

/**
 * Some of an item used, one question a screen (docs/flows.md): how much, which batch (not asked
 * when only one is growing: it's that one, and "More detail" can say the whole farm), then the
 * sentence and Save. It comes off stock and the batch carries its cost. Through the outbox, so it
 * keeps with no signal.
 */
export function UseFlow({
  item,
  batches,
  today,
  onClose,
  onSaved,
}: {
  item: Pick<ItemView, "id" | "name" | "unit" | "onHand"> & { queued?: string };
  /** The batches growing on the farm. */
  batches: { id: string; code: string }[];
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [n, setN] = React.useState(0);
  // A batch's id, or the whole farm; the only batch growing is chosen already.
  const [forId, setForId] = React.useState<string | null>(
    batches.length === 1 ? batches[0].id : batches.length ? null : WHOLE_FARM,
  );
  const [date, setDate] = React.useState(today);
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean } | null>(null);
  const [requestId] = useRequestId();

  const order: Step[] = ["count", ...(batches.length > 1 ? (["batch"] as const) : []), "confirm"];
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

  const batch = batches.find((b) => b.id === forId) ?? null;
  const inStore = Math.max(0, item.onHand);
  const sentence = useSentence(
    { name: item.name, unit: item.unit, count: n, batchCode: batch?.code ?? null, date },
    today,
  );
  const blocker: Partial<Record<Step, string>> = {
    count: n > 0 ? undefined : `Say how many ${item.unit}s were used.`,
    batch: forId ? undefined : "Choose the batch, or the whole farm.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep(
        "/api/inventory/movements",
        { itemId: item.id, type: "usage", quantity: n, date, notes: notes.trim(), ...(batch && { batchId: batch.id }) },
        {
          requestId,
          label: `${amountWords(n, item.unit)} of ${item.name} used`,
          after: [queuedOf(item) && { requestId: queuedOf(item)!, field: "itemId" }],
        },
      );
      setDone({ sentence, offline: sent.queued });
      onSaved();
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const title = "Record what was used";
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
      : flow.at === "count"
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:stock-use" />}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "count" && (
        <Question
          title={`How many ${item.unit}s of ${item.name} were used?`}
          hint={`${amountWords(inStore, item.unit).replace(/^./, (c) => c.toUpperCase())} in the store.`}
        >
          <AmountOf
            id="used"
            item={item}
            value={n}
            onChange={setN}
            whole="Whole bags"
            open="And part of a bag?"
            openLabel={`How much of another bag of ${item.name} was used?`}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "batch" && (
        <Question title="Which batch was it for?" hint="Its cost goes to that batch.">
          <PickStep
            label="Search batches"
            value={forId}
            options={[
              ...batches.map((b) => ({ id: b.id, title: nb(b.code) })),
              { id: WHOLE_FARM, title: "The whole farm", detail: "Not for one batch" },
            ]}
            onPick={(id) => {
              setForId(id);
              go("confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            {n > inStore && (
              <p role="status" className="text-base font-semibold text-warning-fg">
                Only {amountWords(inStore, item.unit)} in the store. If more was bought, record it with Buy more too, so
                what it cost counts.
              </p>
            )}
            <MoreDetail>
              {batches.length === 1 && (
                <Field id="batchId" label="Used for">
                  {(a11y) => (
                    <Select {...a11y} value={forId ?? WHOLE_FARM} onChange={(e) => setForId(e.target.value)}>
                      <option value={batches[0].id}>{nb(batches[0].code)}</option>
                      <option value={WHOLE_FARM}>The whole farm</option>
                    </Select>
                  )}
                </Field>
              )}
              <Field id="date" label="Used on">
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
