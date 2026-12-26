import * as React from "react";
import Link from "next/link";
import { CalendarCheck, NotebookPen, PhoneCall } from "lucide-react";

import { quietBadge } from "../businesses/_components/habits-section";
import { EmptyState } from "@/components/kit/empty-state";
import { Panel } from "@/components/kit/panel";
import { type FowlexHabits, QUIET_DAYS, STEADY_LOG_DAYS, STEADY_OPEN_DAYS } from "@/lib/admin/dashboard-keys";
import { counted } from "@/lib/words";

const share = (n: number, of: number) => (of ? Math.round((n / of) * 100) : 0);

/**
 * How often farms use Fowlex, across Fowlex (plan step 12.5): how many farms log most days and how
 * many owners come back, to see the daily reminders work; then the farms going quiet, the longest
 * without a log first, each opening its business for a call.
 */
export function FarmHabits({ habits }: { habits: FowlexHabits }) {
  const tiles = [
    {
      label: "Farms logging most days",
      icon: <NotebookPen />,
      n: habits.farms.steady,
      of: habits.farms.of,
      what: `${habits.farms.steady} of ${counted(habits.farms.of, "farm")} with birds`,
      about: `Logged on ${STEADY_LOG_DAYS} or more of the last 7 days.`,
    },
    {
      label: "Owners coming back",
      icon: <CalendarCheck />,
      n: habits.owners.steady,
      of: habits.owners.of,
      what: `${habits.owners.steady} of ${counted(habits.owners.of, "owner")}`,
      about: `Opened Fowlex on ${STEADY_OPEN_DAYS} or more of the last 7 days.`,
    },
  ];
  return (
    <section aria-label="Every day on Fowlex" className="space-y-3">
      <h2 className="text-xs font-bold uppercase tracking-[0.14em] text-fg-subtle">Every day on Fowlex</h2>
      <div className="grid gap-3 sm:grid-cols-2 sm:gap-4">
        {tiles.map((t) => (
          <div key={t.label} className="rounded-xl border border-line bg-surface p-4 shadow-card">
            <p className="flex items-center gap-2 text-sm font-semibold text-fg-muted [&_svg]:size-4 [&_svg]:text-brand-fg">
              {t.icon}
              {t.label}
            </p>
            <p className="num mt-2 text-3xl font-extrabold tracking-tight text-fg-heading">{share(t.n, t.of)}%</p>
            <p className="mt-1 text-sm text-fg">{t.what}</p>
            <p className="text-xs text-fg-subtle">{t.about}</p>
          </div>
        ))}
      </div>
      <Panel
        label="Farms going quiet"
        title={
          <span className="flex items-center gap-2">
            <PhoneCall className="size-4 text-brand-fg" aria-hidden />
            Farms going quiet
          </span>
        }
        description={`Farms with birds, the longest without a log first. No log for ${QUIET_DAYS} days is worth a call.`}
        flush
        footer={habits.moreQuiet > 0 ? `And ${counted(habits.moreQuiet, "more farm")} not listed.` : undefined}
      >
        {habits.quiet.length ? (
          <ul className="divide-y divide-line">
            {habits.quiet.map((f) => (
              <li key={f.farmId}>
                <Link
                  href={`/businesses/${f.businessId}`}
                  className="focus-ring flex items-center justify-between gap-3 px-5 py-3 text-sm hover:bg-surface-subtle"
                >
                  <span className="min-w-0">
                    <span className="block truncate font-semibold text-fg">{f.businessName}</span>
                    <span className="block truncate text-xs text-fg-subtle">
                      {f.farmName} · logged <span className="num">{f.week}/7</span> days,{" "}
                      <span className="num">{f.month}/28</span>
                    </span>
                  </span>
                  {quietBadge(f)}
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon={<NotebookPen />}
            title="Every farm is logging"
            description="Farms with birds that miss days show here, the longest first."
          />
        )}
      </Panel>
    </section>
  );
}
