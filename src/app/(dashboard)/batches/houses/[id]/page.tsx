import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { HouseBoard } from "./_components/house-board";
import { PageSkeleton, RequirePermission } from "../../../_components/require-permission";
import { requireUser } from "@/lib/auth/current-user";
import { can } from "@/lib/auth/permissions";
import { houseDetail } from "@/lib/houses/detail";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { farmOfRecord } from "@/lib/farms/service";

export const metadata: Metadata = { title: "House" };

export default function HousePage({ params }: PageProps<"/batches/houses/[id]">) {
  return (
    <RequirePermission permission="batch.read">
      <Suspense fallback={<PageSkeleton />}>
        <House params={params} />
      </Suspense>
    </RequirePermission>
  );
}

async function House({ params }: Pick<PageProps<"/batches/houses/[id]">, "params">) {
  const [{ id }, user, today] = await Promise.all([params, requireUser(), requestToday()]);
  if (user.allFarms || user.noFarm)
    return <FarmFirst title="House" what="house" farmId={await farmOfRecord("House", id, user.businessId)} />;
  const detail = /^[a-f\d]{24}$/i.test(id) ? await houseDetail(user.farmId, id, today) : null;
  if (!detail) notFound();
  return <HouseBoard detail={detail} today={today} canEdit={can(user.role, "settings.manage")} />;
}
