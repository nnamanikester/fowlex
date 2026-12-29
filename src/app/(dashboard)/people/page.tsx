import { Suspense } from "react";
import type { Metadata } from "next";

import { PeoplePart } from "./_components/people-parts";
import { PeopleTabs } from "./_components/people-tabs";
import { PageSkeleton, RequirePermission } from "../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requestToday } from "@/lib/page-data";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "People" };

export default function PeoplePage({ searchParams }: PageProps<"/people">) {
  return (
    <RequirePermission permission="people.read">
      <PageHeader
        help="/people"
        title="People"
        description="Who works on the farm, how they're paid, and their bank accounts."
      />
      <PeopleTabs current="people" />
      <Suspense fallback={<PageSkeleton title={false} />}>
        <People searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function People({ searchParams }: Pick<PageProps<"/people">, "searchParams">) {
  const query = await searchParams;
  const user = await requireUser();
  const today = await requestToday();
  return (
    <Part fallback={<PageSkeleton title={false} cards={0} />} label="The people">
      <PeoplePart user={user} today={today} query={query} />
    </Part>
  );
}
