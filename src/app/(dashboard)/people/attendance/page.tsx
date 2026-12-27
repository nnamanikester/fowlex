import { Suspense } from "react";
import type { Metadata } from "next";

import { AttendancePart } from "../_components/people-parts";
import { PeopleTabs } from "../_components/people-tabs";
import { RequirePermission } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { PageHeader, Part, TableSkeleton } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { isISODate, today as lagosToday } from "@/lib/dates";

export const metadata: Metadata = { title: "Attendance" };

export default function AttendancePage({ searchParams }: PageProps<"/people/attendance">) {
  return (
    <RequirePermission permission="people.read">
      <RequireFeature feature="payroll">
        <PageHeader title="People" description="Who came to work each day, for those paid by the day." />
        <PeopleTabs current="attendance" />
        <Suspense fallback={<TableSkeleton rows={6} columns={3} />}>
          <Sheet searchParams={searchParams} />
        </Suspense>
      </RequireFeature>
    </RequirePermission>
  );
}

async function Sheet({ searchParams }: Pick<PageProps<"/people/attendance">, "searchParams">) {
  const user = await requireUser();
  const today = lagosToday();
  const { date: asked } = await searchParams;
  const date = typeof asked === "string" && isISODate(asked) && asked <= today ? asked : today;
  return (
    <Part fallback={<TableSkeleton rows={6} columns={3} />} label="The day's sheet">
      <AttendancePart user={user} date={date} today={today} />
    </Part>
  );
}
