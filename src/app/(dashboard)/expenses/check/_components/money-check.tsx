"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleCheck } from "lucide-react";
import { toast } from "sonner";

import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  DayStep,
  FlowBar,
  FlowSheet,
  nextAction,
  PickStep,
  Question,
  TextStep,
  useFlow,
} from "@/components/flow";
import { EmptyState, Panel, StatCard } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { dayWords } from "@/lib/flows/words";
import { useAction } from "@/lib/use-action";
import { formatNaira } from "@/lib/money";
import {
  CHECKABLE,
  FIX_OF,
  GAP_HEADINGS,
  GAP_HELP,
  GAP_KINDS,
  type Gap,
  PAID_WAY_LABELS,
  PAID_WAYS,
  type PaidWay,
} from "@/lib/money-check/rules";

type Category = { key: string; name: string };

/**
 * The money check: what cost money but isn't in spending, by kind, each with its fix. Fixed or
 * marked checked, it leaves the list.
 */
export function MoneyCheck({ gaps, today, categories }: { gaps: Gap[]; today: string; categories: Category[] }) {
  const router = useRouter();
  const [fixing, setFixing] = React.useState<Gap | null>(null);
  const [checking, setChecking] = React.useState<string | null>(null);
  const missing = gaps.filter((g) => g.kind !== "waiting");
  const known = missing.reduce((n, g) => n + (g.amountKobo ?? 0), 0);

  const markChecked = async (gap: Gap) => {
    setChecking(gap.key);
    try {
      await apiRequest("/api/money-check/checked", "POST", { key: gap.key });
      toast.success(`${gap.title}: marked checked.`);
      router.refresh();
    } catch (e) {
      toast.error((e as AuthError).message);
    } finally {
      setChecking(null);
    }
  };

  if (!gaps.length)
    return (
      <EmptyState
        icon={<CircleCheck />}
        title="Everything is in spending"
        description="Nothing on the farm cost money without an expense behind it."
      />
    );

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <StatCard
          label="To put right"
          value={missing.length.toLocaleString("en-NG")}
          hint={missing.length === 1 ? "record with no spending" : "records with no spending"}
        />
        <StatCard label="Known missing" value={formatNaira(known)} hint="More where the price isn't known yet" />
      </div>

      {GAP_KINDS.map((kind) => {
        const rows = gaps.filter((g) => g.kind === kind);
        if (!rows.length) return null;
        return (
          <Panel key={kind} title={GAP_HEADINGS[kind]} description={GAP_HELP[kind]} flush>
            <ul aria-label={GAP_HEADINGS[kind]} className="divide-y divide-line">
              {rows.map((g) => (
                <li key={g.key} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-semibold text-fg">
                      {g.href ? (
                        <Link href={g.href} className="focus-ring rounded hover:underline">
                          {g.title}
                        </Link>
                      ) : (
                        g.title
                      )}
                    </p>
                    <p className="text-sm text-fg-muted">{g.detail}</p>
                  </div>
                  {g.amountKobo !== null && (
                    <span className="num font-semibold text-fg">{formatNaira(g.amountKobo)}</span>
                  )}
                  <div className="flex gap-2">
                    {CHECKABLE.includes(kind) && (
                      <Button
                        changes
                        size="sm"
                        variant="ghost"
                        loading={checking === g.key}
                        aria-label={`Mark ${g.title} checked`}
                        onClick={() => void markChecked(g)}
                      >
                        It&apos;s fine
                      </Button>
                    )}
                    {FIX_OF[kind] !== "none" ? (
                      <Button size="sm" aria-label={`Put ${g.title} right`} onClick={() => setFixing(g)}>
                        Put right
                      </Button>
                    ) : (
                      kind === "waiting" &&
                      g.href && (
                        <Link
                          href={g.href}
                          className="focus-ring rounded text-sm font-semibold text-brand hover:underline"
                        >
                          Review them
                        </Link>
                      )
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </Panel>
        );
      })}

      {fixing && (
        <FixSheet
          gap={fixing}
          today={today}
          categories={categories}
          onClose={() => setFixing(null)}
          onDone={() => {
            setFixing(null);
            toast.success(`${fixing.title}: recorded in spending.`);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}

type FixStep = "cost" | "cock" | "for" | "details" | "paid" | "day" | "check";

/** The questions a fix asks, worked out from the gap: what's known already isn't asked. */
export function fixSteps(gap: Gap): FixStep[] {
  const fix = FIX_OF[gap.kind];
  const askCost = fix === "purchase" && !(gap.kind === "opening" && gap.unitCostKobo);
  return [
    ...(askCost ? (["cost"] as const) : []),
    ...(fix === "cocks" ? (["cock"] as const) : []),
    ...(fix === "paystack" ? (["for", "details"] as const) : (["paid"] as const)),
    ...(gap.kind === "short" ? (["day"] as const) : []),
    "check",
  ];
}

/**
 * Putting one right, one question a screen (docs/flows.md): what one cost (when it isn't known),
 * how it was paid (or, for money Paystack took, what it was for), the day it was bought (for stock
 * that ran short), then the sentence and "Record in spending".
 */
function FixSheet({
  gap,
  today,
  categories,
  onClose,
  onDone,
}: {
  gap: Gap;
  today: string;
  categories: Category[];
  onClose: () => void;
  onDone: () => void;
}) {
  const fix = FIX_OF[gap.kind];
  const order = fixSteps(gap);
  const flow = useFlow(order);
  const [unitCostKobo, setUnitCostKobo] = React.useState<number | null>(gap.unitCostKobo ?? null);
  const [pricePerCockKobo, setPricePerCockKobo] = React.useState<number | null>(null);
  const [paidBy, setPaidBy] = React.useState<PaidWay | null>(null);
  const [date, setDate] = React.useState(today);
  const usualCategory =
    gap.title.toLowerCase().includes("fee") || gap.detail.startsWith("Taken") ? "bank-charges" : null;
  const [category, setCategory] = React.useState(usualCategory ?? "");
  const [description, setDescription] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const action = useAction();

  const total =
    fix === "purchase" && gap.quantity && unitCostKobo
      ? Math.round(gap.quantity * unitCostKobo)
      : fix === "cocks" && gap.quantity && pricePerCockKobo
        ? gap.quantity * pricePerCockKobo
        : gap.amountKobo;

  const blocker =
    flow.at === "cost" && !unitCostKobo
      ? "Enter what one cost."
      : flow.at === "cock" && !pricePerCockKobo
        ? "Enter what one cock cost."
        : undefined;
  const next = () => {
    setTried(true);
    if (blocker) return;
    setTried(false);
    flow.next();
  };
  const STEP_OF: Record<string, FixStep> = {
    unitCostKobo: "cost",
    pricePerCockKobo: "cock",
    category: "for",
    description: "details",
    paidBy: "paid",
    date: "day",
  };
  const save = () =>
    void action.run(
      () =>
        apiRequest("/api/money-check/fix", "POST", {
          key: gap.key,
          paidBy: paidBy ?? "cash",
          ...(order.includes("cost") && { unitCostKobo }),
          ...(gap.kind === "short" && { date }),
          ...(fix === "cocks" && { pricePerCockKobo }),
          ...(fix === "paystack" && { category, description }),
        }).catch((e) => {
          // A refused answer is said on its own question.
          const step = STEP_OF[(e as AuthError).field ?? ""];
          if (step && order.includes(step)) flow.go(step);
          throw e;
        }),
      { onSuccess: onDone },
    );

  const sentence = [
    `Record ${total !== null ? formatNaira(total) : "it"} in spending for ${gap.title}`,
    fix === "paystack"
      ? `, as ${categories.find((c) => c.key === category)?.name.toLowerCase() ?? "spending"}`
      : paidBy === "later"
        ? ", still owed"
        : paidBy
          ? `, paid by ${PAID_WAY_LABELS[paidBy].toLowerCase()}`
          : "",
    gap.kind === "short" ? `, bought ${dayWords(date, today)}` : "",
    ".",
  ].join("");

  return (
    <FlowSheet
      title="Put it right"
      onClose={() => !action.busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={flow.back}
          busy={action.busy}
          problem={action.failure?.message ?? (tried ? blocker : undefined)}
          primary={
            flow.at === "check"
              ? { label: "Record in spending", onClick: save, loading: action.busy }
              : flow.at === "paid" || flow.at === "for"
                ? null
                : nextAction(next)
          }
        />
      }
    >
      {flow.at === "cost" && (
        <Question title={`What did one ${gap.unit ?? "of them"} cost?`} hint={gap.detail}>
          <AmountStep
            id="unitCostKobo"
            label={`Cost per ${gap.unit ?? "one"}`}
            value={unitCostKobo}
            onChange={(k) => {
              action.clear();
              setUnitCostKobo(k);
            }}
            invalid={tried && !!blocker}
          />
        </Question>
      )}
      {flow.at === "cock" && (
        <Question title="What did one cock cost?" hint={gap.detail}>
          <AmountStep
            id="pricePerCockKobo"
            label="Price per cock"
            value={pricePerCockKobo}
            onChange={(k) => {
              action.clear();
              setPricePerCockKobo(k);
            }}
            invalid={tried && !!blocker}
          />
        </Question>
      )}
      {flow.at === "for" && (
        <Question title="What was it for?" hint={gap.detail}>
          <PickStep
            label="Search the categories"
            options={categories.map((c) => ({ id: c.key, title: c.name }))}
            value={category || null}
            usual={usualCategory}
            onPick={(key) => {
              action.clear();
              setCategory(key);
              flow.next();
            }}
          />
        </Question>
      )}
      {flow.at === "details" && (
        <Question title="Anything to say about it?" hint="Who was paid, or what for. You can leave it empty.">
          <TextStep
            id="description"
            label="Details"
            value={description}
            maxLength={200}
            placeholder="Paid the vet"
            onChange={(v) => {
              action.clear();
              setDescription(v);
            }}
            onDone={next}
          />
        </Question>
      )}
      {flow.at === "paid" && (
        <Question title="How was it paid?" hint={order[0] === "paid" ? gap.detail : undefined}>
          <ChoiceStep
            options={PAID_WAYS.map((w) => ({ value: w, title: PAID_WAY_LABELS[w] }))}
            value={paidBy}
            usual="cash"
            onChoose={(w) => {
              action.clear();
              setPaidBy(w);
              flow.next();
            }}
          />
        </Question>
      )}
      {flow.at === "day" && (
        <Question title="When was it bought?" hint="Your best guess.">
          <DayStep value={date} today={today} onChange={setDate} />
        </Question>
      )}
      {flow.at === "check" && (
        <Question title="Record it?">
          <ConfirmSentence>{sentence}</ConfirmSentence>
        </Question>
      )}
    </FlowSheet>
  );
}
