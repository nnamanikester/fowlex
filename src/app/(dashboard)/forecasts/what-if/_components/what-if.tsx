"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { RotateCcw, Trash2 } from "lucide-react";

import { TrendChart } from "@/components/charts";
import { Panel, StatCard } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiRequest } from "@/lib/auth/client";
import type { Baseline } from "@/lib/forecast/baseline";
import { cumulative, LEVERS, type Lever, plan, type Plan, type PlanInput } from "@/lib/forecast/planner";
import type { ScenarioView } from "@/lib/forecast/scenarios";
import { formatNaira } from "@/lib/money";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { Figure } from "../../../reports/_components/reports-board";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const short = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(2, 4)}`;
const long = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} ${month.slice(0, 4)}`;
const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");

/** How each lever's value reads. */
const show = (lever: Lever, v: number) =>
  lever === "deathPct" ? `${v}%` : lever === "batchesPerMonth" ? `${v}` : naira(v);

const ORDER: Lever[] = ["chickKobo", "feedBagKobo", "deathPct", "priceKoboPerKg", "batchesPerMonth"];

const FIXED: { key: keyof PlanInput; label: string; show: (v: number) => string }[] = [
  { key: "chicksPerBatch", label: "Chicks a batch", show: (v) => v.toLocaleString("en-NG") },
  { key: "weightGrams", label: "Weight at sale", show: (v) => `${(v / 1000).toFixed(2)} kg` },
  { key: "fcr", label: "FCR", show: (v) => String(v) },
  { key: "otherKoboPerChick", label: "Drugs, labour and the rest, a chick", show: naira },
  { key: "sharedKoboPerMonth", label: "Shared costs a month", show: naira },
];

const paidBackLabel = (b: string | null) => (b === "now" ? "Already" : b ? long(b) : "Not in 2 years");

/**
 * The what-if planner: five sliders, starting from the farm as it is, and what each plan makes a
 * batch and a month, the price that breaks even, and when everything spent is paid back. Plans can
 * be kept under a name and compared.
 */
export function WhatIf({
  baseline,
  scenarios,
  startKobo,
  months,
}: {
  baseline: Baseline;
  scenarios: ScenarioView[];
  /** Profit to date, the running total the plan carries on from. */
  startKobo: number;
  /** The 24 months ahead, from this one. */
  months: string[];
}) {
  const router = useRouter();
  const [input, setInput] = React.useState<PlanInput>(baseline.input);
  const [name, setName] = React.useState("");
  const action = useAction();
  const now = plan(baseline.input);
  const p = plan(input);
  const run = cumulative(startKobo, p.monthProfitKobo, months);
  const asIs = cumulative(startKobo, now.monthProfitKobo, months);
  const moved = ORDER.some((k) => input[k] !== baseline.input[k]);
  const diff = p.monthProfitKobo - now.monthProfitKobo;

  const save = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    // What's in the box, even if it was typed faster than the state caught up.
    const typed = String(new FormData(e.currentTarget).get("name") ?? name);
    void action.run(() => apiRequest<ScenarioView>("/api/forecasts/scenarios", "POST", { name: typed, input }), {
      key: "save",
      success: (s) => `Kept "${s.name}" to compare.`,
      toastError: true,
      onSuccess: () => {
        setName("");
        router.refresh();
      },
    });
  };
  const remove = (s: ScenarioView) =>
    action.run(() => apiRequest(`/api/forecasts/scenarios/${s.id}`, "DELETE"), {
      key: `delete-${s.id}`,
      success: `Deleted "${s.name}".`,
      toastError: true,
      onSuccess: () => router.refresh(),
    });

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatCard
          label="Profit a month"
          value={<Figure kobo={p.monthProfitKobo} />}
          hint={
            !moved || diff === 0 ? "As things are" : `${naira(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than now`
          }
        />
        <StatCard
          label="Profit a batch"
          value={<Figure kobo={p.batchProfitKobo} />}
          hint={`${p.birdsSold.toLocaleString("en-NG")} birds sold`}
        />
        <StatCard
          label="Break-even price"
          value={p.breakEvenKoboPerKg === null ? "–" : `${naira(p.breakEvenKoboPerKg)}`}
          hint={`A kg; selling at ${naira(input.priceKoboPerKg)}`}
        />
        <StatCard label="Paid back" value={paidBackLabel(run.breakEven)} hint="Everything spent, from profit so far" />
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <Panel
          title="What if"
          description="Move a number and everything updates."
          actions={
            moved ? (
              <Button size="sm" variant="ghost" onClick={() => setInput(baseline.input)}>
                <RotateCcw aria-hidden className="size-4" />
                Back to my farm
              </Button>
            ) : null
          }
        >
          <div className="space-y-5">
            {ORDER.map((lever) => (
              <Slider
                key={lever}
                lever={lever}
                value={input[lever]}
                start={baseline.input[lever]}
                fromFarm={baseline.sources[lever] === "farm"}
                onChange={(v) => setInput((i) => ({ ...i, [lever]: v }))}
              />
            ))}
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 border-t border-line pt-4 text-sm">
              {FIXED.map((f) => (
                <div key={f.key}>
                  <dt className="text-xs font-semibold text-fg-muted">{f.label}</dt>
                  <dd className="num text-fg">{f.show(input[f.key])}</dd>
                  <dd className="text-xs text-fg-subtle">
                    {baseline.sources[f.key] === "farm" ? "From your farm" : "A typical farm's"}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </Panel>

        <div className="space-y-4">
          <Panel
            title="Profit added up"
            description={
              run.breakEven && run.breakEven !== "now"
                ? `On this plan, everything spent is paid back in ${long(run.breakEven)}.`
                : run.breakEven === "now"
                  ? "Everything spent is paid back already; this is what comes on top."
                  : "On this plan, it isn't paid back within two years."
            }
          >
            <TrendChart
              title="Profit added up on this plan, and as things are"
              data={run.points.map((pt, i) => ({
                label: short(pt.month),
                plan: pt.kobo,
                now: asIs.points[i].kobo,
              }))}
              series={[
                { key: "plan", label: "This plan" },
                { key: "now", label: "As things are" },
              ]}
              marker={
                run.breakEven && run.breakEven !== "now" ? { at: short(run.breakEven), label: "Paid back" } : undefined
              }
            />
          </Panel>
          <Panel title="A batch on this plan">
            <Breakdown p={p} />
          </Panel>
        </div>
      </div>

      <Panel title="Plans kept" description="Keep this plan under a name, to compare with others." flush>
        <form onSubmit={save} className="flex flex-wrap items-end gap-3 border-b border-line px-5 py-4">
          <label className="min-w-0 flex-1 space-y-1.5 text-sm font-semibold text-fg">
            <span>Name this plan</span>
            <Input
              name="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Feed up 10%"
              maxLength={60}
              aria-invalid={action.fieldError("name") ? true : undefined}
            />
          </label>
          <Button type="submit" loading={action.isPending("save")}>
            Keep this plan
          </Button>
          {action.fieldError("name") && <p className="w-full text-sm text-danger-fg">{action.fieldError("name")}</p>}
        </form>
        {scenarios.length ? (
          <ul aria-label="Plans kept" className="divide-y divide-line">
            {scenarios.map((s) => {
              const r = plan(s.input);
              const facts = [
                { label: "Feed a bag", value: naira(s.input.feedBagKobo) },
                { label: "Price a kg", value: naira(s.input.priceKoboPerKg) },
                {
                  label: "Profit a month",
                  value: formatNaira(r.monthProfitKobo),
                  tone: r.monthProfitKobo < 0 ? "text-danger-fg" : "text-fg",
                },
                { label: "Break-even", value: r.breakEvenKoboPerKg === null ? "–" : naira(r.breakEvenKoboPerKg) },
                {
                  label: "Paid back",
                  value: paidBackLabel(cumulative(startKobo, r.monthProfitKobo, months).breakEven),
                },
              ];
              return (
                <li key={s.id} className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center">
                  <div className="flex items-center justify-between gap-3 lg:w-48 lg:shrink-0">
                    <p className="min-w-0 truncate font-semibold text-fg">{s.name}</p>
                  </div>
                  <dl className="grid flex-1 grid-cols-2 gap-x-4 gap-y-2 text-sm sm:grid-cols-5">
                    {facts.map((f) => (
                      <div key={f.label}>
                        <dt className="text-xs text-fg-muted">{f.label}</dt>
                        <dd className={cn("num font-semibold", f.tone ?? "text-fg")}>{f.value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="flex gap-2 lg:shrink-0">
                    <Button size="sm" variant="secondary" onClick={() => setInput(s.input)}>
                      Try it
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={`Delete ${s.name}`}
                      loading={action.isPending(`delete-${s.id}`)}
                      onClick={() => void remove(s)}
                    >
                      <Trash2 aria-hidden className="size-4" />
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="px-5 py-4 text-sm text-fg-muted">No plans kept yet.</p>
        )}
      </Panel>
    </div>
  );
}

function Slider({
  lever,
  value,
  start,
  fromFarm,
  onChange,
}: {
  lever: Lever;
  value: number;
  start: number;
  fromFarm: boolean;
  onChange: (v: number) => void;
}) {
  const { label, min, max, step } = LEVERS[lever];
  const id = `lever-${lever}`;
  const change = start ? Math.round(((value - start) / start) * 1000) / 10 : 0;
  return (
    <div className="space-y-1.5">
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-fg">
          {label}
        </label>
        <output htmlFor={id} className="num text-sm font-semibold text-fg">
          {show(lever, value)}
        </output>
      </div>
      <input
        id={id}
        type="range"
        // The steps are counted from the farm's own number, so it sits on one and every step
        // moves by exactly `step`.
        min={start - Math.max(0, Math.floor((start - min) / step)) * step}
        max={Math.max(max, start)}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-valuetext={show(lever, value)}
        className="focus-ring h-6 w-full cursor-pointer accent-brand-solid"
      />
      <p className="text-xs text-fg-subtle">
        {value === start
          ? fromFarm
            ? "Your farm now"
            : "A typical farm's"
          : `${change > 0 ? "+" : ""}${change}% on ${show(lever, start)}`}
      </p>
    </div>
  );
}

function Breakdown({ p }: { p: Plan }) {
  const rows = [
    { label: "Sales", value: p.revenueKobo, note: `${p.kgSold.toLocaleString("en-NG")} kg` },
    { label: "Chicks", value: -p.chicksKobo },
    { label: "Feed", value: -p.feedKobo, note: `${p.feedKg.toLocaleString("en-NG")} kg` },
    { label: "Drugs, labour and the rest", value: -p.otherKobo },
  ];
  return (
    <dl className="divide-y divide-line text-sm">
      {rows.map((r) => (
        <div key={r.label} className="flex items-baseline justify-between gap-3 py-2">
          <dt className="text-fg-muted">
            {r.label}
            {r.note && <span className="ml-1.5 text-xs text-fg-subtle">{r.note}</span>}
          </dt>
          <dd className="num text-fg">{formatNaira(r.value)}</dd>
        </div>
      ))}
      <div className="flex items-baseline justify-between gap-3 py-2 font-semibold">
        <dt className="text-fg">Profit a batch</dt>
        <dd className={cn("num", p.batchProfitKobo < 0 ? "text-danger-fg" : "text-fg")}>
          {formatNaira(p.batchProfitKobo)}
        </dd>
      </div>
    </dl>
  );
}
