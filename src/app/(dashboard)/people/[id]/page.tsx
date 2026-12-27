import { Suspense } from "react";
import type { Metadata } from "next";

import { PersonPart } from "./_components/person-part";
import { DetailSkeleton, Part } from "@/components/kit";
import { RequirePermission } from "../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";

export const metadata: Metadata = { title: "Person" };

export default function PersonPage({ params, searchParams }: PageProps<"/people/[id]">) {
  return (
    <RequirePermission permission="people.read">
      <Suspense fallback={<DetailSkeleton />}>
        <Person params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Person({ params, searchParams }: Pick<PageProps<"/people/[id]">, "params" | "searchParams">) {
  const user = await requireUser();
  const today = await requestToday();
  const { id } = await params;
  const query = await searchParams;
  return (
    <Part fallback={<DetailSkeleton />} label="This person">
      <PersonPart user={user} id={id} today={today} query={query} />
    </Part>
  );
}
