"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ConfirmSentence, DayStep, FlowBar, FlowSheet, nextAction, Question, useFlow } from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { LinkButton } from "@/components/ui/button";
import { type AuthError } from "@/lib/auth/client";
import { goneOnPhone } from "@/lib/batches/on-phone";
import { queuedOf, refreshWhenOnline, sendOrKeep, useOutbox, useRequestId } from "@/lib/offline/outbox";
import type { BatchView } from "@/lib/batches/service";
import { dayWords } from "@/lib/flows/words";

type Step = "day" | "confirm";
const n = (x: number) => x.toLocaleString("en-NG");
const birds = (x: number) => `${n(x)} bird${x === 1 ? "" : "s"}`;

/**
 * Closing a batch, one question (docs/flows.md): the day the house was emptied (today to start
 * with; not asked when the last record is today's), then one sentence saying where every bird went.
 * Birds not accounted for stop it before any question, with the way to log them.
 */
export function CloseFlow({
  batch: b,
  lastRecord,
  today,
  canLog,
  onClose,
}: {
  batch: BatchView;
  /** The latest day with a log or health record: the earliest the batch can close. */
  lastRecord: string;
  today: string;
  canLog: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const { queued } = useOutbox();
  const [requestId] = useRequestId();
  // Deaths and culls logged on this phone, waiting to send, account for birds too.
  const missing = Math.max(0, b.liveBirds - goneOnPhone(queued, b.id));
  const order: Step[] = lastRecord >= today ? ["confirm"] : ["day", "confirm"];
  const flow = useFlow(order);
  const [closedOn, setClosedOn] = React.useState(today);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const close = async () => {
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep(
        `/api/batches/${b.id}/close`,
        { closedOn, version: b.version },
        {
          requestId,
          label: `Close ${b.code}, ${b.houseName}`,
          // A batch placed, or its birds logged, on this phone: the close goes after them.
          after: [
            queuedOf(b) && { requestId: queuedOf(b)!, field: "batchId" },
            ...queued
              .filter((q) => q.url === "/api/logs" && q.body.batchId === b.id)
              .map((q) => ({ requestId: q.requestId, field: "batchId" })),
          ],
        },
      );
      toast.success(
        sent.queued
          ? `Closing ${b.code} is saved on this phone. It sends by itself when you're online.`
          : `${b.code} is closed. ${b.houseName} can rest now.`,
      );
      refreshWhenOnline(router);
      onClose();
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setBusy(false);
    }
  };

  const title = `Close ${b.code}`;
  const help = <HelpLink screen="sheet:close-batch" />;
  if (missing > 0)
    return (
      <FlowSheet title={title} help={help} onClose={onClose} step="missing" order={["missing"]}>
        <Question
          title={`${birds(missing)} ${missing === 1 ? "isn't" : "aren't"} accounted for`}
          hint={`Every bird placed has to be logged as dead, culled or sold before ${b.code} can close.`}
        >
          <div className="space-y-4">
            <Tally batch={b} />
            <p role="alert" className="flex items-start gap-2 text-base font-semibold text-danger-fg">
              <TriangleAlert className="mt-1 size-5 shrink-0" aria-hidden />
              Log {missing === 1 ? "it" : "them"} first, then close the batch.
            </p>
            {canLog && (
              <LinkButton href={`/log?batch=${b.id}`} size="lg" fullWidth>
                Log the missing birds
              </LinkButton>
            )}
          </div>
        </Question>
      </FlowSheet>
    );

  const gone = [
    b.totals.sold && `${n(b.totals.sold)} sold`,
    b.totals.deaths && `${n(b.totals.deaths)} died`,
    b.totals.culls && `${n(b.totals.culls)} culled`,
  ].filter(Boolean);
  const sentence =
    `Close ${b.code} ${closedOn === today ? "today" : `on ${dayWords(closedOn, today)}`}. ` +
    `All ${birds(b.placed)} are accounted for${gone.length ? `: ${gone.join(", ")}` : ""}. ` +
    `${b.houseName} starts its rest, and the batch's logs lock.`;

  return (
    <FlowSheet
      title={title}
      help={help}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={busy}
          problem={failure?.message}
          primary={
            flow.at === "confirm"
              ? { label: "Close batch", onClick: () => void close(), loading: busy, icon: <CircleCheck /> }
              : nextAction(flow.next)
          }
        />
      }
    >
      {flow.at === "day" && (
        <Question title="When was the house emptied?" hint={`The last record is from ${dayWords(lastRecord, today)}.`}>
          <DayStep value={closedOn} onChange={setClosedOn} today={today} min={lastRecord} also={null} />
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

/** Where the birds placed went, and how many are left. */
function Tally({ batch: b }: { batch: BatchView }) {
  const rows: [string, string][] = [
    ["Placed", n(b.placed)],
    ["Died", `− ${n(b.totals.deaths)}`],
    ["Culled", `− ${n(b.totals.culls)}`],
    ["Sold", `− ${n(b.totals.sold)}`],
  ];
  return (
    <dl className="num divide-y divide-line rounded-2xl border border-line text-base">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between px-4 py-3">
          <dt className="text-fg-muted">{label}</dt>
          <dd className="text-fg">{value}</dd>
        </div>
      ))}
      <div className="flex justify-between px-4 py-3">
        <dt className="font-semibold text-fg">Not accounted for</dt>
        <dd className="font-semibold text-danger-fg">{n(b.liveBirds)}</dd>
      </div>
    </dl>
  );
}
