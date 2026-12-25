"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, TriangleAlert } from "lucide-react";
import { toast } from "sonner";

import { ConfirmSentence, DayStep, FlowBar, FlowSheet, nextAction, Question, useFlow } from "@/components/flow";
import { HelpLink } from "@/components/help/help-link";
import { LinkButton } from "@/components/ui/button";
import { type AuthError, apiRequest } from "@/lib/auth/client";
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
  const missing = b.liveBirds;
  const order: Step[] = lastRecord >= today ? ["confirm"] : ["day", "confirm"];
  const flow = useFlow(order);
  const [closedOn, setClosedOn] = React.useState(today);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  const close = async () => {
    setBusy(true);
    setFailure(null);
    try {
      await apiRequest(`/api/batches/${b.id}/close`, "POST", { closedOn, version: b.version });
      toast.success(`${b.code} is closed. ${b.houseName} can rest now.`);
      router.refresh();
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
