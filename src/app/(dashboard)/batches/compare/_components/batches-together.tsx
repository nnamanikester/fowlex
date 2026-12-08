"use client";

import * as React from "react";
import Link from "next/link";
import { ArrowLeft, Bird, ChevronRight } from "lucide-react";

import { EmptyState, Panel } from "@/components/kit";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { LinkButton } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { PHASE_LABELS } from "@/lib/batches/rules";
import { type BatchLine, bestAndWorst, type Measure, together } from "@/lib/batches/together";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";

type Show = "farm" | "closed" | "all";
const n = (v: number) => v.toLocaleString("en-NG");
/** Naira to the whole naira: a summary, not an account. */
const naira = (kobo: number) => formatNaira(Math.round(kobo / 100) * 100).replace(/\.00$/, "");
/** Big amounts short: "₦4.2M". */
const short = (kobo: number) => formatNaira(Math.round(kobo / 100) * 100, { compact: true });
const kg = (grams: number) => `${(Math.round(grams / 100) / 10).toLocaleString("en-NG")} kg`;
const PHASE_TONE: Record<BatchLine["phase"], BadgeTone> = {
  planned: "neutral",
  active: "brand",
  selling: "info",
  closed: "neutral",
};

/**
 * How the batches are doing, at a glance: first all of them together as if they were one batch
 * (in one sentence, then the few numbers that matter), then batch by batch with the best and worst
 * on each measure pointed out. The batches in the houses, the closed ones, or all.
 */
export function BatchesTogether({ lines }: { lines: BatchLine[] }) {
  const onFarm = lines.filter((b) => b.phase !== "closed");
  const closed = lines.filter((b) => b.phase === "closed");
  const [show, setShow] = React.useState<Show>(
    onFarm.length && closed.length ? "all" : onFarm.length ? "farm" : "closed",
  );
  const shown = show === "farm" ? onFarm : show === "closed" ? closed : lines;
  const all = together(shown);
  const marks = Object.fromEntries(
    (["diedPct", "fcr", "weight", "perChick", "profit"] as Measure[]).map((m) => [m, bestAndWorst(shown, m)]),
  ) as Record<Measure, ReturnType<typeof bestAndWorst>>;

  if (!lines.length)
    return (
      <Panel>
        <EmptyState
          icon={<Bird />}
          title="No batches to compare yet"
          description="Once chicks are placed, every batch shows here side by side."
          action={
            <LinkButton href="/batches" size="sm" variant="secondary">
              <ArrowLeft /> Back to batches
            </LinkButton>
          }
        />
      </Panel>
    );

  return (
    <div className="space-y-6">
      <Segmented
        label="Which batches"
        value={show}
        onChange={setShow}
        options={[
          { value: "farm", label: `In the houses (${onFarm.length})` },
          { value: "closed", label: `Closed (${closed.length})` },
          { value: "all", label: `All (${lines.length})` },
        ]}
      />

      {!shown.length ? (
        <p className="py-8 text-center text-fg-muted">
          {show === "farm" ? "No batches in the houses right now." : "No batch has closed yet."}
        </p>
      ) : (
        <>
          <section aria-labelledby="together" className="space-y-4">
            <div className="space-y-1">
              <h2 id="together" className="font-display text-xl font-bold text-fg-heading">
                {shown.length === 1 ? "This batch" : `All ${shown.length} batches, as one`}
              </h2>
              <p className="max-w-3xl text-lg text-fg">{sentence(all)}</p>
            </div>
            <dl className="grid grid-cols-2 gap-3 lg:grid-cols-3">
              <Big label="Chicks placed" value={n(all.placed)} hint={`${n(all.liveBirds)} alive now`} />
              <Big
                label="Died or culled"
                value={all.diedPct === null ? "–" : `${all.diedPct}%`}
                hint={`${n(all.lost)} birds${all.sick ? ` · ${n(all.sick)} fell sick` : ""}`}
              />
              {all.money && (
                <>
                  <Big
                    label="Spent"
                    value={short(all.money.costKobo)}
                    hint={all.money.perChickKobo === null ? undefined : `${naira(all.money.perChickKobo)} a chick`}
                  />
                  <Big label="Sales" value={short(all.money.salesKobo)} />
                  <Big
                    label={all.money.profitKobo >= 0 ? "Profit so far" : "Still to make back"}
                    value={short(Math.abs(all.money.profitKobo))}
                    tone={toneOf(all.money.profitKobo)}
                  />
                  <Big
                    label="Break-even"
                    value={
                      all.money.covered
                        ? "Made back"
                        : all.money.breakEvenKobo === null
                          ? "–"
                          : `${naira(all.money.breakEvenKobo)} a bird`
                    }
                    hint={
                      all.money.covered
                        ? "The birds left are all profit"
                        : !all.money.costKobo
                          ? "Once costs are recorded"
                          : all.liveBirds
                            ? `The least for each of the ${n(all.liveBirds)} birds left`
                            : "No birds left to sell"
                    }
                    tone={all.money.covered ? "good" : undefined}
                  />
                </>
              )}
            </dl>
          </section>

          <section aria-labelledby="each" className="space-y-3">
            <div className="space-y-1">
              <h2 id="each" className="font-display text-xl font-bold text-fg-heading">
                Batch by batch
              </h2>
              {shown.length >= 3 && (
                <p className="text-fg-muted">
                  <Badge tone="success">Best</Badge> and <Badge tone="warning">Worst</Badge> mark the batches at either
                  end on each number.
                </p>
              )}
            </div>
            <ul className="grid gap-3 xl:grid-cols-2">
              {shown.map((b) => (
                <li key={b.id}>
                  <BatchRow batch={b} marks={marks} />
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
}

/** Profit in green, a loss in red, nothing at all plain. */
const toneOf = (kobo: number) => (kobo > 0 ? ("good" as const) : kobo < 0 ? ("bad" as const) : undefined);

/** All of them in one plain sentence: what they cost, what they made, and what's left to do. */
function sentence(all: ReturnType<typeof together>) {
  const birds = `${n(all.placed)} chicks placed, ${n(all.liveBirds)} alive now`;
  const died = all.diedPct === null ? "" : `, ${all.diedPct}% died or culled`;
  if (!all.money) return `${birds}${died}.`;
  const m = all.money;
  if (!m.costKobo && !m.salesKobo) return `${birds}${died}. No costs or sales recorded for them yet.`;
  const cost = `They've cost ${naira(m.costKobo)}${m.perChickKobo === null ? "" : ` (${naira(m.perChickKobo)} a chick)`} and sold ${naira(m.salesKobo)}.`;
  const next = m.covered
    ? m.profitKobo > 0
      ? ` ${naira(m.profitKobo)} profit so far: the birds left are all profit.`
      : " Sales have made back the cost."
    : m.breakEvenKobo !== null
      ? ` To break even, sell the ${n(all.liveBirds)} birds left at ${naira(m.breakEvenKobo)} or more each.`
      : ` ${naira(Math.abs(m.profitKobo))} wasn't made back.`;
  return `${birds}${died}. ${cost}${next}`;
}

function Big({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "bad" }) {
  return (
    <div className="rounded-2xl border border-line bg-surface p-4 sm:p-5">
      <dt className="text-sm font-semibold text-fg-muted">{label}</dt>
      <dd
        className={cn(
          "num mt-1 font-display text-2xl font-bold sm:text-3xl",
          tone === "good" ? "text-success-fg" : tone === "bad" ? "text-danger-fg" : "text-fg-heading",
        )}
      >
        {value}
      </dd>
      {hint && <dd className="mt-1 text-sm text-fg-muted">{hint}</dd>}
    </div>
  );
}

/** One batch: where it is, then its numbers, each marked when it's the best or worst. */
function BatchRow({ batch: b, marks }: { batch: BatchLine; marks: Record<Measure, ReturnType<typeof bestAndWorst>> }) {
  const mark = (m: Measure) => {
    const bw = marks[m];
    return bw?.best === b.id ? "best" : bw?.worst === b.id ? "worst" : null;
  };
  return (
    <Link
      href={`/batches/${b.id}`}
      className="focus-ring block rounded-2xl border border-line bg-surface p-4 transition-colors hover:border-line-strong sm:p-5"
    >
      <span className="flex items-start justify-between gap-3">
        <span className="min-w-0">
          <span className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-base font-semibold text-fg-heading">{b.code}</span>
            <Badge tone={PHASE_TONE[b.phase]}>{PHASE_LABELS[b.phase]}</Badge>
          </span>
          <span className="block text-sm text-fg-muted">
            {b.houseName} ·{" "}
            {b.phase === "closed" ? `${n(b.placed)} chicks` : `Day ${b.ageDays} · ${n(b.liveBirds)} birds`}
          </span>
        </span>
        <ChevronRight className="mt-1 size-4 shrink-0 text-fg-subtle" aria-hidden />
      </span>
      <dl className="mt-4 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-3">
        <Num
          label="Died or culled"
          value={b.diedPct === null ? "–" : `${b.diedPct}%`}
          hint={b.sick ? `${n(b.sick)} fell sick` : undefined}
          mark={mark("diedPct")}
        />
        <Num
          label="Feed for 1 kg of bird"
          value={b.fcr === null ? "–" : `${b.fcr.toLocaleString("en-NG")} kg`}
          // It needs the birds weighed and the feed logged most days up to then.
          hint={
            b.fcr !== null ? undefined : b.weightGrams === null ? "Weigh birds to see it" : "Log feed daily to see it"
          }
          mark={mark("fcr")}
        />
        <Num
          label="Weight"
          value={b.weightGrams === null ? "–" : kg(b.weightGrams)}
          hint={b.weightGrams === null ? "Not weighed yet" : `Aim ${kg(b.targetWeightGrams)}`}
          mark={mark("weight")}
        />
        {b.money && (
          <>
            <Num
              label="Cost a chick"
              value={b.money.perChickKobo === null ? "–" : naira(b.money.perChickKobo)}
              mark={mark("perChick")}
            />
            <Num
              label={b.money.profitKobo >= 0 ? "Profit" : "Loss so far"}
              value={naira(Math.abs(b.money.profitKobo))}
              tone={toneOf(b.money.profitKobo)}
              hint={`Sold ${short(b.money.salesKobo)} · cost ${short(b.money.costKobo)}`}
              mark={mark("profit")}
            />
            <Num
              label="Break-even"
              value={
                b.money.covered ? "Made back" : b.money.breakEvenKobo === null ? "–" : `${naira(b.money.breakEvenKobo)}`
              }
              hint={
                b.money.covered
                  ? undefined
                  : !b.money.costKobo
                    ? "No costs yet"
                    : b.money.breakEvenKobo === null
                      ? "No birds left"
                      : "the least a bird"
              }
              tone={b.money.covered ? "good" : undefined}
            />
          </>
        )}
      </dl>
    </Link>
  );
}

function Num({
  label,
  value,
  hint,
  tone,
  mark,
}: {
  label: string;
  value: string;
  hint?: string;
  tone?: "good" | "bad";
  mark?: "best" | "worst" | null;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-fg-muted">{label}</dt>
      <dd className="flex flex-wrap items-center gap-1.5">
        <span
          className={cn(
            "num text-lg font-bold",
            tone === "good" ? "text-success-fg" : tone === "bad" ? "text-danger-fg" : "text-fg",
          )}
        >
          {value}
        </span>
        {mark && <Badge tone={mark === "best" ? "success" : "warning"}>{mark === "best" ? "Best" : "Worst"}</Badge>}
      </dd>
      {hint && <dd className="text-xs text-fg-muted">{hint}</dd>}
    </div>
  );
}
