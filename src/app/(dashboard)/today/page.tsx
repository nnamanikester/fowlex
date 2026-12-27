import { Suspense } from "react";
import { redirect } from "next/navigation";

import { TileSkeleton, TodayTiles } from "./_components/today-board";
import { FarmPart, FeedPart, NeedsPart, OwedPart, SalesPart } from "./_components/today-parts";
import { PageSkeleton } from "../_components/require-permission";
import { ListCardSkeleton, PageHeader, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { can, homeFor } from "@/lib/auth/permissions";
import { requestToday } from "@/lib/page-data";

export default function TodayPage() {
  return (
    <Suspense fallback={<PageSkeleton />}>
      <TodayScreen />
    </Suspense>
  );
}

/** Today: what needs someone, then the farm's tiles, each part showing as soon as it's ready. */
async function TodayScreen() {
  const user = await requireUser();
  if (!can(user.role, "batch.read")) redirect(homeFor(user.role));
  const day = await requestToday();
  const part = { user, day };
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
      <div className="space-y-4">
        <Part fallback={<ListCardSkeleton rows={2} />} label="Needs you">
          <NeedsPart {...part} />
        </Part>
        <TodayTiles>
          <Part
            fallback={
              <>
                <TileSkeleton />
                <TileSkeleton />
              </>
            }
            label="The farm today"
            className="col-span-2"
          >
            <FarmPart {...part} />
          </Part>
          {can(user.role, "inventory.read") && (
            <Part fallback={<TileSkeleton />} label="Feed left">
              <FeedPart {...part} />
            </Part>
          )}
          {can(user.role, "sales.read") && (
            <Part fallback={<TileSkeleton />} label="Sales">
              <SalesPart {...part} />
            </Part>
          )}
          {can(user.role, "invoice.read") && (
            <Part fallback={<TileSkeleton />} label="Money owed">
              <OwedPart {...part} />
            </Part>
          )}
        </TodayTiles>
      </div>
    </>
  );
}
