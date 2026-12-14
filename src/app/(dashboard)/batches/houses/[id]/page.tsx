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
import { OnFarm } from "@/components/on-farm";
import { recordFarm } from "@/lib/farms/service";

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
  const [{ id }, signedIn, today] = await Promise.all([params, requireUser(), requestToday()]);
  if (signedIn.noFarm) return <FarmFirst title="House" what="house" />;
  // While every farm is in view, the house opens on its own farm (if it's one of theirs).
  const user = await recordFarm(signedIn, "House", id);
  const detail = user && /^[a-f\d]{24}$/i.test(id) ? await houseDetail(user.farmId, id, today) : null;
  if (!user || !detail) notFound();
  return (
    <OnFarm farmId={signedIn.allFarms ? user.farmId : null}>
      <HouseBoard detail={detail} today={today} canEdit={can(user.role, "settings.manage")} />
    </OnFarm>
  );
}
