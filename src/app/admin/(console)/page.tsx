import { Suspense } from "react";
import { connection } from "next/server";

import { Dashboard } from "./_components/dashboard";
import { FarmHabits } from "./_components/farm-habits";
import { PeriodPicker } from "@/components/analytics/period-picker";
import { PageHeader } from "@/components/kit/page-header";
import { PageSkeleton } from "@/components/kit/skeletons";
import { requireAdminPage } from "@/lib/admin/guard";
import { defaultMetricOf } from "@/lib/admin/dashboard-keys";
import { companyMetrics, fowlexHabits, isMetricKey, metricsFor } from "@/lib/admin/metrics";
import { periodWords, readRange } from "@/lib/analytics/period";
import { today } from "@/lib/dates";

/** The periods the dashboard offers: from the last 30 days to last year. */
const OPTIONS = ["last-30", "month", "last-month", "3m", "6m", "12m", "year", "last-year"] as const;

/** The console's home (plan step 7.1): the company at a glance, for any period. */
export default function AdminHomePage({ searchParams }: PageProps<"/admin">) {
  return (
    <Suspense fallback={<PageSkeleton cards={4} chart />}>
      <Home searchParams={searchParams} />
    </Suspense>
  );
}

const greeting = (now: Date) => {
  const hour = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hourCycle: "h23", timeZone: "Africa/Lagos" }).format(now),
  );
  return hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
};

async function Home({ searchParams }: Pick<PageProps<"/admin">, "searchParams">) {
  // Per request, never prerendered: the session and the numbers are read now.
  await connection();
  const admin = await requireAdminPage();
  const query = await searchParams;
  const now = new Date();
  const day = today(now);
  const period = readRange(query, day, "last-30");
  // Only what this role may see leaves the server: no revenue or money for support or sales.
  const [metrics, habits] = await Promise.all([companyMetrics(period, now), fowlexHabits(now)]);
  const data = metricsFor(admin.role, metrics);
  const metric = isMetricKey(query.metric) && data.metrics[query.metric] ? query.metric : defaultMetricOf(data);
  const keep: Record<string, string> = {};
  for (const k of ["period", "from", "to"]) if (typeof query[k] === "string") keep[k] = query[k] as string;

  return (
    <>
      <PageHeader
        title={`${greeting(now)}, ${admin.name.split(" ")[0]}`}
        description={`Fowlex at a glance, ${periodWords(period)}. Money in naira, days in Lagos.`}
        actions={<PeriodPicker period={period} options={OPTIONS} today={day} />}
      />
      <Dashboard
        data={data}
        metric={metric}
        query={keep}
        comparedTo={period.period === "custom" ? "vs the days before" : `vs the ${periodBefore(period.period)}`}
      />
      {/* How often farms use Fowlex (12.5): always the last 7 and 28 days, whatever the period. */}
      <div className="mt-8">
        <FarmHabits habits={habits} />
      </div>
    </>
  );
}

/** What the period before is called: "vs the month before". */
function periodBefore(period: string) {
  switch (period) {
    case "month":
    case "last-month":
      return "month before";
    case "last-30":
      return "30 days before";
    case "year":
    case "last-year":
      return "year before";
    default:
      return "months before";
  }
}
