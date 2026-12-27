"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { CircleCheck, ClipboardList, CloudOff } from "lucide-react";
import { toast } from "sonner";

import { ConfirmSentence } from "@/components/flow";
import { EmptyState, Panel } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button, LinkButton } from "@/components/ui/button";
import { Select } from "@/components/ui/select";
import { Stepper } from "@/components/ui/stepper";
import { apiRequest, asProblem, type AuthError } from "@/lib/auth/client";
import { CHECK_MARGINS, COUNT_DAYS, countSentence, PARTS, partWords } from "@/lib/inventory/count-left";
import { quantity, type Unit } from "@/lib/inventory/rules";
import { bagCount } from "@/lib/logs/rules";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { cn } from "@/lib/utils";

/** A thing in the store to count. */
export type CountItem = { id: string; name: string; unit: string };
/** What's left of one thing: whole units and, for bags, part of another. Null until it's counted. */
type Left = { whole: number; part: number };

/** "12⅜ bags", "6 sachets": how a count reads. */
export const counted = (item: Pick<CountItem, "unit">, n: number) =>
  item.unit === "bag" ? bagCount(n, "0 bags") : quantity(n, item.unit as Unit);

/**
 * The count (Phase 14): one screen with every counted thing (feed, shavings, charcoal…), each said
 * in the units people think in: bags and half and quarter bags, or pieces and litres. "Feed: 3 bags
 * left. Charcoal: 1½." Anything not counted is left out. One sentence says it back, and Save sends
 * it: what's less than the store showed is what was used and comes off at once; more waits for an
 * owner or manager to say where it came from. With no signal it waits on the phone. Owners and
 * managers choose the day a phone reminder asks for it each week.
 */
export function StoreCount({
  items,
  today,
  canCheck,
  countDay = 0,
  checkMargin = null,
}: {
  /** An owner's store check margin (Phase 14.5), percent; null for anyone else. */
  checkMargin?: number | null;
  items: CountItem[];
  today: string;
  canCheck: boolean;
  /** The weekday the reminder asks for the count, 0 Sunday. */
  countDay?: number;
}) {
  const router = useRouter();
  const [left, setLeft] = React.useState<Record<string, Left>>({});
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ queued: boolean; over: string[] } | null>(null);
  const [requestId, renew] = useRequestId();

  if (!items.length)
    return (
      <Panel>
        <EmptyState
          icon={<ClipboardList />}
          title="Nothing to count yet"
          description="Feed, wood shavings, charcoal and the like are counted here once they're in the store."
        />
      </Panel>
    );

  const set = (id: string, change: Partial<Left>) =>
    setLeft((l) => ({ ...l, [id]: { ...(l[id] ?? { whole: 0, part: 0 }), ...change } }));
  const lines = items.flatMap((i) => (left[i.id] ? [{ item: i, counted: left[i.id].whole + left[i.id].part }] : []));
  const sentence = countSentence(lines.map((l) => ({ name: l.item.name, unit: l.item.unit, left: l.counted })));

  const send = async () => {
    if (!lines.length) {
      setFailure({ status: 400, code: "invalid", message: "Count at least one thing before saving." });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep<{ lines: { name: string; difference: number; applied: boolean }[] }>(
        "/api/inventory/counts",
        // The moment it was counted: sent later, it's checked against the store as it stood then.
        {
          date: today,
          countedAt: new Date().toISOString(),
          lines: lines.map((l) => ({ itemId: l.item.id, counted: l.counted })),
        },
        { requestId, label: "Store count" },
      );
      const over = sent.queued ? [] : (sent.result?.lines ?? []).filter((l) => !l.applied).map((l) => l.name);
      setDone({ queued: sent.queued, over });
      renew();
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
          {done.queued ? "Saved on this phone" : "Count saved"}
        </h2>
        <p className="text-lg text-fg-muted">
          {done.queued
            ? "It sends by itself when you're online."
            : done.over.length
              ? `What was used is off the store, shared across the batches. There's more ${done.over.join(" and ")} than the store showed: ${canCheck ? "say where it came from" : "a manager will say where it came from"}.`
              : "What was used is off the store, shared across the batches that had birds."}
        </p>
        {done.over.length > 0 && canCheck ? (
          <LinkButton size="lg" fullWidth href="/inventory?view=stock">
            Say where it came from
          </LinkButton>
        ) : (
          <LinkButton size="lg" fullWidth href={canCheck ? "/inventory" : "/log"}>
            Done
          </LinkButton>
        )}
      </div>
    );

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-4">
      <p className="text-base text-fg-muted">Say what&apos;s left of each. Skip anything you can&apos;t count now.</p>
      <ul className="space-y-3">
        {items.map((item) => (
          <li key={item.id}>
            <CountRow
              item={item}
              left={left[item.id] ?? null}
              onChange={(change) => set(item.id, change)}
              onClear={() => setLeft((l) => Object.fromEntries(Object.entries(l).filter(([id]) => id !== item.id)))}
            />
          </li>
        ))}
      </ul>

      {canCheck && (
        <CountDay
          day={countDay}
          onChange={async (day) => {
            try {
              await apiRequest("/api/inventory/count-day", "PATCH", { day });
              toast.success(`The weekly reminder comes on ${COUNT_DAYS[day]}s now.`);
              router.refresh();
            } catch (e) {
              toast.error(asProblem(e).message);
            }
          }}
        />
      )}

      {checkMargin !== null && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
          <label htmlFor="check-margin" className="text-sm text-fg-muted">
            Ask me to check the store when more feed goes than the birds eat, by over
          </label>
          <Select
            id="check-margin"
            className="w-28"
            value={String(checkMargin)}
            onChange={async (e) => {
              const margin = Number(e.target.value);
              try {
                await apiRequest("/api/inventory/check-margin", "PATCH", { margin });
                toast.success(`Fowlex asks you to check the store above ${margin}% over.`);
                router.refresh();
              } catch (err) {
                toast.error(asProblem(err).message);
              }
            }}
          >
            {[...new Set([...CHECK_MARGINS, checkMargin])]
              .sort((a, b) => a - b)
              .map((m) => (
                <option key={m} value={String(m)}>
                  {m}%
                </option>
              ))}
          </Select>
        </div>
      )}

      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-20 -mx-4 space-y-2 bg-canvas/90 px-4 py-3 backdrop-blur-md md:mx-0 md:px-0 lg:bottom-0">
        {sentence && <ConfirmSentence>{sentence}</ConfirmSentence>}
        <ActionFeedback action={{ failure }} />
        <Button size="lg" fullWidth changes loading={busy} onClick={() => void send()}>
          <CircleCheck /> Save the count
        </Button>
      </div>
    </div>
  );
}

/** One thing: whole units with − and +, and for bags the part of another bag, a tap each. */
function CountRow({
  item,
  left,
  onChange,
  onClear,
}: {
  item: CountItem;
  left: Left | null;
  onChange: (change: Partial<Left>) => void;
  onClear: () => void;
}) {
  const bags = item.unit === "bag";
  const total = left ? left.whole + left.part : null;
  return (
    <fieldset
      className={cn(
        "min-w-0 space-y-3 rounded-2xl border bg-surface p-4 transition-colors",
        left ? "border-brand/40" : "border-line",
      )}
    >
      <legend className="sr-only">{item.name}</legend>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-lg font-semibold text-fg" aria-hidden>
          {item.name}
        </span>
        <span className="flex shrink-0 items-baseline gap-3">
          <span className={cn("num text-base", left ? "font-semibold text-fg" : "text-fg-subtle")}>
            {total === null ? "Not counted" : `${counted(item, total)} left`}
          </span>
          {left && (
            <button
              type="button"
              onClick={onClear}
              aria-label={`Clear the count of ${item.name}`}
              className="focus-ring rounded text-sm font-semibold text-fg-muted underline-offset-4 hover:underline"
            >
              Clear
            </button>
          )}
        </span>
      </div>
      <Stepper
        id={`left-${item.id}`}
        label={bags ? `Bag of ${item.name}` : `${item.unit} of ${item.name}`}
        value={left ? left.whole : Number.NaN}
        onChange={(whole) => onChange({ whole: Number.isFinite(whole) ? whole : 0 })}
      />
      <div
        role="group"
        aria-label={bags ? `And part of a bag of ${item.name}` : `${item.name}: none left`}
        className="flex flex-wrap gap-2"
      >
        {/* Part of the open bag, a tap each; the same again takes it off. */}
        {bags &&
          PARTS.filter((p) => p > 0).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={!!left && left.part === p}
              onClick={() => onChange({ part: left?.part === p ? 0 : p })}
              className={chip(!!left && left.part === p)}
            >
              +{partWords(p)}
            </button>
          ))}
        <button
          type="button"
          aria-pressed={total === 0}
          onClick={() => onChange({ whole: 0, part: 0 })}
          className={chip(total === 0)}
        >
          None left
        </button>
      </div>
      <p className="sr-only" aria-live="polite">
        {total === null ? `${item.name} not counted` : `${item.name}: ${counted(item, total)} left`}
      </p>
    </fieldset>
  );
}

const chip = (on: boolean) =>
  cn(
    "focus-ring num min-h-11 rounded-xl border px-3 text-base font-semibold transition-colors",
    on ? "border-brand bg-brand-subtle text-brand-fg" : "border-line-strong bg-surface text-fg hover:border-fg-subtle",
  );

/** The day the weekly reminder asks for the count, for owners and managers. */
function CountDay({ day, onChange }: { day: number; onChange: (day: number) => void }) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-surface p-4">
      <label htmlFor="count-day" className="text-sm text-fg-muted">
        A phone reminder asks for the count every
      </label>
      <Select id="count-day" className="w-40" value={String(day)} onChange={(e) => onChange(Number(e.target.value))}>
        {COUNT_DAYS.map((d, i) => (
          <option key={d} value={String(i)}>
            {d}
          </option>
        ))}
      </Select>
    </div>
  );
}
