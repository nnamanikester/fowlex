"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  DayStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { disposeOrder, disposeSentence, type DisposeStep } from "@/lib/assets/flow";
import type { AssetView } from "@/lib/assets/service";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { naira } from "@/lib/flows/words";

/**
 * Equipment sold or scrapped, one question a screen (docs/flows.md): which, what it sold for, the
 * day, then the sentence and Save. It stops costing the farm after that month.
 */
export function DisposeFlow({
  asset,
  today,
  onClose,
  onSaved,
}: {
  asset: Pick<AssetView, "id" | "name" | "bookValueKobo" | "purchasedOn">;
  today: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [status, setStatus] = React.useState<"sold" | "scrapped" | null>(null);
  const [proceedsKobo, setProceedsKobo] = React.useState<number | null>(null);
  const [date, setDate] = React.useState(today);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  const path = disposeOrder(status);
  const order = path.order;
  const flow = useFlow<DisposeStep>(order);
  const go = (step: DisposeStep) => {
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

  const sentence = status
    ? disposeSentence({ name: asset.name, status, proceedsKobo: proceedsKobo ?? 0, date }, today)
    : "";
  const blocker: Partial<Record<DisposeStep, string>> = {
    price: proceedsKobo === null ? "Type what it sold for." : undefined,
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };

  const [requestId] = useRequestId();
  // Kept on the phone with no signal: the done screen says so until it sends.
  const [offline, setOffline] = React.useState(false);
  const save = async () => {
    if (!status) return;
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep(
        `/api/assets/${asset.id}/dispose`,
        { status, disposedOn: date, proceedsKobo: status === "sold" ? (proceedsKobo ?? 0) : 0 },
        { requestId, label: sentence },
      );
      setOffline(sent.queued);
      setDone(sentence);
      onSaved();
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const title = "Mark it sold or scrapped";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          offline={offline}
          requestId={requestId}
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{done}</ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: "Save", onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : flow.at === "price" || flow.at === "day"
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:equipment-sold" />}
      index={flow.index}
      count={path.settled ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "what" && (
        <Question
          title={`What happened to ${asset.name}?`}
          hint={`It's worth ${naira(asset.bookValueKobo)} on the books now.`}
        >
          <ChoiceStep<"sold" | "scrapped">
            value={status}
            onChoose={(s) => {
              setStatus(s);
              go(s === "sold" ? "price" : "day");
            }}
            options={[
              { value: "sold", title: "Sold", detail: "Someone paid for it" },
              { value: "scrapped", title: "Scrapped", detail: "Broken, thrown away or given away" },
            ]}
          />
        </Question>
      )}

      {flow.at === "price" && (
        <Question title="What did it sell for?">
          <AmountStep
            id="proceedsKobo"
            label="Sold for"
            value={proceedsKobo}
            onChange={setProceedsKobo}
            invalid={tried && !!blocker.price}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title={status === "sold" ? "When was it sold?" : "When did it go?"}>
          <DayStep value={date} onChange={setDate} today={today} min={asset.purchasedOn} />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <ConfirmSentence>{sentence}</ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}
