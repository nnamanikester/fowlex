"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, CircleCheck, ClipboardCheck, Trash2 } from "lucide-react";

import { keepMethod, lastMethod, PAID } from "./stock-steps";
import { counted } from "../count/_components/store-count";
import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowDone,
  FlowSheet,
  nextAction,
  Question,
  useFlow,
} from "@/components/flow";
import { ListPager } from "@/components/tables/list-params";
import { Panel } from "@/components/kit";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { formatRange, today as lagosToday } from "@/lib/dates";
import type { CountLineView, CountView } from "@/lib/inventory/counts";
import { amountWords, type Extra, reviewOrder, reviewSentence, type ReviewStep } from "@/lib/inventory/flow";
import type { Paged } from "@/lib/paging";

const day = (d: string) => formatRange({ from: d, to: d });

/**
 * Store counts waiting for an owner or manager: who counted, when, and how many things differed.
 * Each opens to check the differences and put the stock right, a page at a time (`param` keeps the
 * page in the address). Nothing when none are waiting.
 */
export function CountsToCheck({
  counts,
  param = "counts",
  today = lagosToday(),
}: {
  counts: Paged<CountView>;
  param?: string;
  /** The farm's today, for saying the count's day. */
  today?: string;
}) {
  const [open, setOpen] = React.useState<CountView | null>(null);
  // The count being checked stays open to say it's done, even once it leaves the list.
  if (!counts.total && !open) return null;
  return (
    <>
      {counts.total > 0 && (
        <Panel
          title={
            <span className="flex items-center gap-2">
              <ClipboardCheck className="size-4 text-info-fg" aria-hidden /> Store counts to check
            </span>
          }
          description="Counted on the shelves: check the differences, then put the stock right."
          flush
        >
          <ul className="divide-y divide-line">
            {counts.rows.map((c) => {
              // What was short came off when it was counted: only what's left to check is said.
              const differ = c.lines.filter((l) => l.difference !== 0 && !l.applied).length;
              return (
                <li key={c.id}>
                  <button
                    type="button"
                    onClick={() => setOpen(c)}
                    className="focus-ring flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-subtle"
                  >
                    <span className="min-w-0 flex-1 space-y-1">
                      <span className="block font-semibold text-fg">
                        {c.countedByName || "Someone"} counted {c.lines.length}{" "}
                        {c.lines.length === 1 ? "thing" : "things"} on {day(c.date)}
                      </span>
                      <span className="block text-sm text-fg-muted">
                        {differ
                          ? `${differ} ${differ === 1 ? "differs" : "differ"} from what the store shows`
                          : "Everything matches"}
                      </span>
                    </span>
                    <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
          <div className="px-5 py-3 empty:hidden">
            <ListPager page={counts.page} size={counts.size} total={counts.total} param={param} />
          </div>
        </Panel>
      )}
      {open && <CountReview count={open} today={today} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * One count, checked, one question a screen (docs/flows.md): what was counted and what differs,
 * then put the stock right or throw the count away. Whatever is missing comes off stock; each
 * thing found over what the store showed asks where it came from, and when it was bought, what it all
 * cost and how it was paid (it goes into spending). Then the sentence and Save.
 */
function CountReview({ count, today, onClose }: { count: CountView; today: string; onClose: () => void }) {
  const router = useRouter();
  // What was short already came off stock when it was counted (Phase 14): only the rest is checked.
  const differing = count.lines.filter((l) => l.difference !== 0 && !l.applied);
  const taken = count.lines.filter((l) => l.applied && l.difference < 0);
  const gains = differing.filter((l) => l.difference > 0);
  const matched = count.lines.length - differing.length - taken.length;
  const [decision, setDecision] = React.useState<"apply" | "discard" | null>(null);
  const [usualMethod] = React.useState(lastMethod);
  const [extras, setExtras] = React.useState<Record<string, Extra>>(() =>
    Object.fromEntries(gains.map((l) => [l.itemId, { extra: null, costKobo: null, paidBy: usualMethod }])),
  );
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<string | null>(null);

  const path = reviewOrder({ decision, gains: gains.map((l) => l.itemId), extras });
  const order = path.order;
  const flow = useFlow<ReviewStep>(order);
  const go = (step: ReviewStep) => {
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

  const [stepKind, stepItem] = flow.at.split(":") as [string, string | undefined];
  const line = gains.find((l) => l.itemId === stepItem);
  const extra = stepItem ? extras[stepItem] : null;
  const setExtra = (id: string, change: Partial<Extra>) => setExtras((e) => ({ ...e, [id]: { ...e[id], ...change } }));
  const words = (l: CountLineView, x: number) => amountWords(x, l.unit);
  const who = count.countedByName || "Someone";
  const sentence =
    decision &&
    reviewSentence({
      who,
      date: count.date,
      today,
      decision,
      lines: count.lines.filter((l) => !l.applied),
      extras,
      taken: taken.length > 0,
    });

  const blocker = (): string | undefined => {
    if (stepKind === "cost" && !extra?.costKobo) return "Type what it all cost.";
    if (stepKind === "paid" && !extra?.paidBy) return "Say how it was paid, or that it's still owed.";
    return undefined;
  };
  const next = () => {
    setTried(true);
    if (blocker()) return;
    go(order[flow.index + 1]);
  };

  const save = async () => {
    setBusy(true);
    setFailure(null);
    try {
      if (decision === "discard") {
        await apiRequest(`/api/inventory/counts/${count.id}/discard`, "POST", { version: count.version });
      } else {
        await apiRequest(`/api/inventory/counts/${count.id}/apply`, "POST", {
          version: count.version,
          extras: Object.fromEntries(
            gains.map((l) => {
              const e = extras[l.itemId];
              return [
                l.itemId,
                e.extra === "bought"
                  ? { extra: "bought", totalKobo: e.costKobo, paidBy: e.paidBy }
                  : { extra: "miscounted" },
              ];
            }),
          ),
        });
        const paid = gains.map((l) => extras[l.itemId]).find((e) => e.extra === "bought")?.paidBy;
        if (paid) keepMethod(paid);
      }
      setDone(
        decision === "discard"
          ? "Count thrown away. Nothing in stock changed."
          : differing.length
            ? "The stock is put right from the count."
            : "Count checked.",
      );
      router.refresh();
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      // A refusal about one thing: back to its question.
      const id = problem.field?.startsWith("extras.") ? problem.field.slice("extras.".length) : null;
      if (id && gains.some((l) => l.itemId === id)) flow.go(`extra:${id}`);
    } finally {
      setBusy(false);
    }
  };

  const title = "Check the count";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          title={decision === "discard" ? "Thrown away" : "Saved"}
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

  const problem = failure?.message ?? (tried ? blocker() : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label:
            decision === "discard" ? "Throw it away" : differing.length ? "Put the stock right" : "Mark as checked",
          onClick: () => void save(),
          loading: busy,
          icon: decision === "discard" ? <Trash2 /> : <CircleCheck />,
        }
      : stepKind === "cost" || (stepKind === "paid" && extra?.paidBy)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:count-check" />}
      index={flow.index}
      count={path.settled ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "decide" && (
        <Question
          title={`${who} counted ${count.lines.length} ${count.lines.length === 1 ? "thing" : "things"} on ${day(count.date)}`}
          hint={
            differing.length
              ? `${differing.length} ${differing.length === 1 ? "differs" : "differ"} from what the store shows.`
              : undefined
          }
        >
          <div className="space-y-5">
            {differing.length ? (
              <ul className="space-y-3">
                {differing.map((l) => (
                  <li key={l.itemId} className="rounded-xl border border-line p-4">
                    <Line line={l} />
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-lg text-fg">Everything counted matches what the store shows. Nothing to change.</p>
            )}
            {taken.length > 0 && (
              <p className="text-base text-fg-muted">
                Already taken off stock as used:{" "}
                {taken.map((l) => `${l.name}, ${counted(l, -l.difference)}`).join("; ")}.
              </p>
            )}
            {matched > 0 && differing.length > 0 && (
              <p className="text-base text-fg-muted">
                {matched} {matched === 1 ? "other thing matches" : "other things match"} what the store shows.
              </p>
            )}
            <ChoiceStep<"apply" | "discard">
              value={decision}
              onChoose={(d) => {
                setDecision(d);
                const after = reviewOrder({ decision: d, gains: gains.map((l) => l.itemId), extras }).order;
                go(after[1]);
              }}
              options={[
                {
                  value: "apply",
                  title: differing.length ? "Put the stock right" : "Mark it as checked",
                  detail: differing.length ? "Stock becomes what was counted" : "The count matches: nothing changes",
                  icon: <ClipboardCheck aria-hidden />,
                },
                {
                  value: "discard",
                  title: "Throw this count away",
                  detail: taken.length
                    ? "Miscounted, or counted twice: what it took off goes back"
                    : "Miscounted, or counted twice: nothing changes",
                  icon: <Trash2 aria-hidden />,
                },
              ]}
            />
          </div>
        </Question>
      )}

      {stepKind === "extra" && line && extra && (
        <Question
          title={`${words(line, line.difference).replace(/^./, (c) => c.toUpperCase())} more ${line.name} than the store showed. Where did ${line.difference === 1 ? "it" : "they"} come from?`}
        >
          <ChoiceStep<"bought" | "miscounted">
            value={extra.extra}
            onChoose={(e) => {
              setExtra(line.itemId, { extra: e });
              const after = reviewOrder({
                decision,
                gains: gains.map((l) => l.itemId),
                extras: { ...extras, [line.itemId]: { ...extra, extra: e } },
              }).order;
              go(after[after.indexOf(flow.at) + 1]);
            }}
            options={[
              { value: "bought", title: "Bought, and not recorded", detail: "It goes into spending" },
              { value: "miscounted", title: "Miscounted before", detail: "The stock is put right, with no spending" },
            ]}
          />
        </Question>
      )}

      {stepKind === "cost" && line && extra && (
        <Question
          title={`What did the ${words(line, line.difference)} of ${line.name} cost in all?`}
          hint={`For all ${words(line, line.difference)}, not for one.`}
        >
          <AmountStep
            id={`cost-${line.itemId}`}
            label="Cost in all"
            value={extra.costKobo}
            onChange={(costKobo) => setExtra(line.itemId, { costKobo })}
            invalid={tried && !!blocker()}
          />
        </Question>
      )}

      {stepKind === "paid" && line && extra && (
        <Question title={`Is the ${line.name} paid?`}>
          <ChoiceStep
            options={PAID}
            value={extra.paidBy}
            usual={usualMethod}
            onChoose={(paidBy) => {
              setExtra(line.itemId, { paidBy });
              go(order[flow.index + 1]);
            }}
          />
        </Question>
      )}

      {flow.at === "confirm" && sentence && (
        <Question title="Is this right?">
          <ConfirmSentence>{sentence}</ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}

function Line({ line }: { line: CountLineView }) {
  const short = line.difference < 0;
  return (
    <div className="space-y-1">
      <p className="font-semibold text-fg">{line.name}</p>
      <p className="text-sm text-fg-muted">
        Counted {counted(line, line.counted)}; the store showed {counted(line, line.expected)}.
      </p>
      <p className={short ? "text-sm font-semibold text-danger-fg" : "text-sm font-semibold text-warning-fg"}>
        {short
          ? `${counted(line, -line.difference)} missing: it comes off stock.`
          : `${counted(line, line.difference)} more than the store showed.`}
      </p>
    </div>
  );
}
