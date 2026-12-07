"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, ArrowRight, CircleCheck, CloudOff, ClipboardList } from "lucide-react";

import { Field } from "@/components/auth";
import { EmptyState, Panel } from "@/components/kit";
import { Count, Question } from "@/components/simple-flow";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { BagLevel } from "@/components/ui/bag-level";
import { Button, LinkButton } from "@/components/ui/button";
import { asProblem, type AuthError } from "@/lib/auth/client";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { bagCount, bagPart } from "@/lib/logs/rules";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";

/** A thing in the store to count. */
export type CountItem = { id: string; name: string; unit: string };
type Answer = { whole: number; part: number } | "skip";

/** "12⅜ bags", "6 sachets": how a count reads. */
export const counted = (item: Pick<CountItem, "unit">, n: number) =>
  item.unit === "bag" ? bagCount(n, "0 bags") : quantity(n, item.unit as Unit);

/**
 * Counting the store, one thing a screen: how many of each are there, in big counters (bags as
 * full bags and how full the open one is, judged on the bag), anything that can't be counted now
 * skipped. What Fowlex expects isn't shown, so the count is what's really there. Then the count in
 * plain words, and it's sent to be checked: nothing changes in stock until an owner or manager
 * does. With no signal it waits on the phone.
 */
export function StoreCount({ items, today, canCheck }: { items: CountItem[]; today: string; canCheck: boolean }) {
  const [at, setAt] = React.useState(-1);
  const [answers, setAnswers] = React.useState<Record<string, Answer>>({});
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ queued: boolean } | null>(null);
  const [requestId] = useRequestId();

  if (!items.length)
    return (
      <Panel>
        <EmptyState
          icon={<ClipboardList />}
          title="Nothing in the store to count"
          description="Once things are added to the store, they can be counted here."
        />
      </Panel>
    );

  const go = (i: number) => {
    setFailure(null);
    setAt(i);
    window.scrollTo?.({ top: 0 });
  };
  const item = items[at];
  const answer = item ? answers[item.id] : undefined;
  const value = answer && answer !== "skip" ? answer : { whole: 0, part: 0 };
  const set = (change: Partial<{ whole: number; part: number }>) =>
    setAnswers((a) => ({ ...a, [item.id]: { ...value, ...change } }));
  const total = (a: Answer) => (a === "skip" ? 0 : a.whole + a.part);
  const lines = items.flatMap((i) => {
    const a = answers[i.id];
    return a && a !== "skip" ? [{ itemId: i.id, counted: total(a) }] : [];
  });
  const checking = at === items.length;

  const send = async () => {
    if (!lines.length) {
      setFailure({ status: 400, code: "invalid", message: "Count at least one thing before sending." });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep(
        "/api/inventory/counts",
        { date: today, lines },
        { requestId, label: "Store count" },
      );
      setDone({ queued: sent.queued });
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="mx-auto max-w-md space-y-6 py-6 text-center">
        <span className="mx-auto grid size-20 place-items-center rounded-full bg-success-subtle text-success-fg">
          {done.queued ? <CloudOff className="size-10" aria-hidden /> : <CircleCheck className="size-10" aria-hidden />}
        </span>
        <h2 className="font-display text-2xl font-bold text-fg-heading">
          {done.queued ? "Saved on this phone" : "Count sent"}
        </h2>
        <p className="text-lg text-fg-muted">
          {done.queued
            ? "There's no signal. It sends by itself when there is."
            : canCheck
              ? "Check the differences on Inventory to put the stock right."
              : "A manager will check it and put the stock right."}
        </p>
        <LinkButton size="lg" fullWidth href={canCheck ? "/inventory?view=stock" : "/log"}>
          {canCheck ? "Check it now" : "Done"}
        </LinkButton>
      </div>
    );

  return (
    <div className="mx-auto max-w-md space-y-6 pb-4">
      {at >= 0 && (
        <p className="text-sm font-semibold text-fg-muted" aria-live="polite">
          {checking ? "Check" : `Thing ${at + 1} of ${items.length}`}
        </p>
      )}

      {at === -1 && (
        <Question
          title="Count the store"
          hint={`${items.length} ${items.length === 1 ? "thing" : "things"} to count, one at a time. Count what's really there.`}
        >
          <Button size="lg" fullWidth onClick={() => go(0)}>
            Start counting <ArrowRight />
          </Button>
        </Question>
      )}

      {item && (
        <Question
          title={item.unit === "bag" ? `How many bags of ${item.name}?` : `How many ${item.unit}s of ${item.name}?`}
          hint={item.unit === "bag" ? "Count the full bags, then show how full the open one is." : undefined}
        >
          <div className="space-y-8">
            <Count
              id={`count-${item.id}`}
              label={item.unit === "bag" ? "Full bags" : `${item.unit[0].toUpperCase()}${item.unit.slice(1)}s`}
              unit={item.unit}
              value={value.whole}
              onChange={(whole) => set({ whole })}
            />
            {item.unit === "bag" && (
              <Field id={`open-${item.id}`} label="And the open bag?">
                {(a11y) => (
                  <BagLevel
                    id={a11y.id}
                    label={`How full is the open bag of ${item.name}?`}
                    value={value.part}
                    onChange={(part) => set({ part })}
                    describe={(p) => (p ? `${bagPart(p)} of a bag` : "No open bag")}
                    describedBy={a11y["aria-describedby"]}
                  />
                )}
              </Field>
            )}
            <Button
              variant="ghost"
              fullWidth
              onClick={() => {
                setAnswers((a) => ({ ...a, [item.id]: "skip" }));
                go(at + 1);
              }}
            >
              I can&apos;t count it now
            </Button>
          </div>
        </Question>
      )}

      {checking && (
        <Question title="Is this right?">
          <ul className="space-y-2 rounded-2xl border border-line bg-surface p-5 text-lg text-fg">
            {items.map((i) => (
              <li key={i.id} className="flex justify-between gap-3">
                <span>{i.name}</span>
                <span className="num shrink-0 font-semibold">
                  {answers[i.id] && answers[i.id] !== "skip" ? counted(i, total(answers[i.id])) : "Not counted"}
                </span>
              </li>
            ))}
          </ul>
        </Question>
      )}

      {at >= 0 && (
        <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 space-y-2 bg-canvas/90 px-4 py-3 backdrop-blur-md md:mx-0 md:px-0 lg:bottom-0">
          <ActionFeedback action={{ failure }} />
          <div className="flex gap-3">
            <Button size="lg" variant="secondary" onClick={() => go(at - 1)} disabled={busy} aria-label="Back">
              <ArrowLeft />
            </Button>
            {checking ? (
              <Button size="lg" fullWidth loading={busy} onClick={() => void send()}>
                <CircleCheck /> Send the count
              </Button>
            ) : (
              <Button
                size="lg"
                fullWidth
                onClick={() => {
                  // Moving on counts what's shown, even 0 (nothing there).
                  setAnswers((a) => ({ ...a, [item.id]: answer && answer !== "skip" ? answer : value }));
                  go(at + 1);
                }}
              >
                Next <ArrowRight />
              </Button>
            )}
          </div>
          {!checking && (
            <Link href="/inventory" className="block text-center text-sm font-semibold text-fg-muted">
              Stop counting
            </Link>
          )}
        </div>
      )}
    </div>
  );
}
