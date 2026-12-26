import { Suspense } from "react";
import { redirect } from "next/navigation";

import { TodayBoard } from "./_components/today-board";
import { PageSkeleton } from "../_components/require-permission";
import { PageHeader } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can, homeFor } from "@/lib/auth/permissions";
import { requestToday } from "@/lib/page-data";
import { today } from "@/lib/today/service";

export default function TodayPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TodayScreen />
    </Suspense>
  );
}

async function TodayScreen() {
  const user = await requireUser();
  if (!can(user.role, "batch.read")) redirect(homeFor(user.role));
  const data = await today(user, await requestToday());
  return (
    <>
      <PageHeader
        help="/today"
        title="Today"
        description={
          user.allFarms
            ? "Every farm at a glance. Tap any part to see all of it."
            : "The farm at a glance. Tap any part to see all of it."
        }
      />
      <TodayBoard data={data} />
    </>
  );
}
