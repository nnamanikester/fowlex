"use client";

import * as React from "react";
import { CalendarClock } from "lucide-react";

import { FormAlert } from "@/components/auth";
import { EmptyState } from "@/components/kit/empty-state";
import { Panel } from "@/components/kit/panel";
import { ChartSkeleton } from "@/components/kit/skeletons";
import { StatCard } from "@/components/kit/stat-card";
import { type AuthError, authRequest } from "@/lib/auth/client";
import { formatNaira } from "@/lib/money";
import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";

type Forecast = {
  from: string;
  to: string;
  totalKobo: number;
  count: number;
  noCard: number;
  days: {
    date: string;
    count: number;
    totalKobo: number;
    items: { businessId: string; business: string; plan: string; amountKobo: number; withCard: boolean }[];
  }[];
};
const naira = (kobo: number) => formatNaira(kobo).replace(/\.00$/, "");
const dayName = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

/**
 * What the next 30 days will charge (the subscriptions redo): the total and how many, a bar for each
 * day, and each day's renewals, priced as they'll be charged; a renewal opens its subscription.
 */
export function RenewalsForecast({ onOpen }: { onOpen: (businessId: string) => void }) {
  const [data, setData] = React.useState<Forecast | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [chosen, setChosen] = React.useState<string | null>(null);
  React.useEffect(() => {
    let live = true;
    authRequest<Forecast>("/api/subscriptions/forecast", "GET")
      .then((d) => live && setData(d))
      .catch((e) => live && setFailure(e as AuthError));
    return () => {
      live = false;
    };
  }, []);
  if (failure) return <FormAlert title={failure.message} />;
  if (!data) return <ChartSkeleton />;
  if (!data.days.length)
    return (
      <EmptyState
        icon={<CalendarClock />}
        title="Nothing to charge in the next 30 days"
        description="Renewals and trials ending with a card show here, day by day, priced as they'll be charged."
      />
    );
  const top = Math.max(...data.days.map((d) => d.totalKobo));
  // Every day of the window, quiet days included, so the bars read as a calendar.
  const byDate = new Map(data.days.map((d) => [d.date, d]));
  const slots: { date: string; count: number; totalKobo: number }[] = [];
  for (let t = Date.parse(`${data.from}T12:00:00Z`); t <= Date.parse(`${data.to}T12:00:00Z`); t += 86_400_000) {
    const date = new Date(t).toISOString().slice(0, 10);
    slots.push(byDate.get(date) ?? { date, count: 0, totalKobo: 0 });
  }
  const shown = chosen ? data.days.filter((d) => d.date === chosen) : data.days;
  return (
    <div className="space-y-6">
      <section aria-label="The next 30 days" className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        <StatCard
          label="To be charged"
          value={naira(data.totalKobo)}
          hint="VAT included"
          className="col-span-2 lg:col-span-1"
        />
        <StatCard label="Renewals" value={data.count.toLocaleString("en-NG")} />
        <StatCard label="Without a card" value={data.noCard.toLocaleString("en-NG")} hint="They go to the retries" />
      </section>
      <Panel label="By day" title="By day" description="Tap a day to see its renewals.">
        <ol aria-label="Charges by day" className="flex h-40 items-end gap-1 overflow-x-auto pb-1">
          {slots.map((d) =>
            !d.count ? (
              <li key={d.date} aria-hidden className="flex h-full min-w-2 flex-1 flex-col justify-end">
                <span className="h-0.5 w-full rounded bg-line" />
              </li>
            ) : (
              <li key={d.date} className="flex h-full min-w-2 flex-1 flex-col justify-end">
                <button
                  type="button"
                  onClick={() => setChosen((c) => (c === d.date ? null : d.date))}
                  aria-pressed={chosen === d.date}
                  aria-label={`${dayName(d.date)}: ${counted(d.count, "renewal")}, ${naira(d.totalKobo)}`}
                  title={`${dayName(d.date)}: ${naira(d.totalKobo)}`}
                  className={cn(
                    "focus-ring w-full rounded-t-md bg-brand/70 transition hover:bg-brand",
                    chosen === d.date && "bg-brand",
                  )}
                  style={{ height: `${Math.max(6, (d.totalKobo / top) * 100)}%` }}
                />
              </li>
            ),
          )}
        </ol>
        <p className="mt-2 flex justify-between text-xs text-fg-muted">
          <span>{dayName(data.from)}</span>
          <span>{dayName(data.to)}</span>
        </p>
      </Panel>
      <div className="space-y-4">
        {shown.map((d) => (
          <section
            key={d.date}
            aria-label={dayName(d.date)}
            className="overflow-hidden rounded-xl border border-line bg-surface shadow-card"
          >
            <header className="flex items-baseline justify-between gap-3 border-b border-line bg-surface-subtle px-4 py-2.5 text-sm">
              <span className="font-semibold text-fg">{dayName(d.date)}</span>
              <span className="num text-fg-muted">
                {counted(d.count, "renewal")} · <span className="font-semibold text-fg">{naira(d.totalKobo)}</span>
              </span>
            </header>
            <ul className="divide-y divide-line text-sm">
              {d.items.map((i) => (
                <li key={i.businessId}>
                  <button
                    type="button"
                    onClick={() => onOpen(i.businessId)}
                    className="focus-ring flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left hover:bg-surface-subtle"
                  >
                    <span className="min-w-0">
                      <span className="block truncate font-medium text-fg">{i.business}</span>
                      <span className="block text-xs text-fg-muted">
                        {i.plan}
                        {!i.withCard && " · no card"}
                      </span>
                    </span>
                    <span className="num font-semibold text-fg">{naira(i.amountKobo)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        ))}
      </div>
    </div>
  );
}
