import { Suspense } from "react";
import type { Metadata } from "next";

import { AlertsPart, BoardPart, BoardSkeleton } from "./_components/batches-parts";
import { RequirePermission } from "../_components/require-permission";
import { PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { ChooseFarm } from "@/components/choose-farm";
import { farmsInView } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Batches" };

export default function BatchesPage() {
  return (
    <RequirePermission permission="batch.read">
      <PageHeader help="/batches" title="Batches" description="Every group of chicks from placement to sale." />
      <Suspense fallback={<BoardSkeleton />}>
        <Batches />
      </Suspense>
    </RequirePermission>
  );
}

async function Batches() {
  const user = await requireUser();
  if (user.noFarm) return <ChooseFarm what="batches" />;
  const today = await requestToday();
  // Every farm in view (one, or all of theirs), each batch and house saying whose it is.
  const farms = await farmsInView(user);
  return (
    <Part fallback={<BoardSkeleton />} label="The batches">
      <BoardPart
        user={user}
        farms={farms}
        today={today}
        alerts={
          <Part fallback={null} label="Batches that need attention">
            <AlertsPart farms={farms} today={today} />
          </Part>
        }
      />
    </Part>
  );
}
