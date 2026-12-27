import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ItemPart } from "./_components/item-part";
import { RequirePermission } from "../../_components/require-permission";
import { DetailSkeleton, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";
import { requestToday } from "@/lib/page-data";
import { FarmFirst } from "@/components/choose-farm";
import { OnFarm } from "@/components/on-farm";
import { recordFarm } from "@/lib/farms/service";

export const metadata: Metadata = { title: "Stock item" };

export default function ItemPage({ params, searchParams }: PageProps<"/inventory/[id]">) {
  return (
    <RequirePermission permission="inventory.read">
      <Suspense fallback={<DetailSkeleton />}>
        <Item params={params} searchParams={searchParams} />
      </Suspense>
    </RequirePermission>
  );
}

async function Item({ params, searchParams }: PageProps<"/inventory/[id]">) {
  const signedIn = await requireUser();
  const today = await requestToday();
  const { id } = await params;
  const { buy } = await searchParams;
  if (signedIn.noFarm) return <FarmFirst title="Inventory" what="item" />;
  // Every farm in view: the item opens on its own farm (one of theirs), the switcher left alone.
  const user = await recordFarm(signedIn, "InventoryItem", id);
  if (!user) notFound();
  return (
    <OnFarm farmId={user.farmId}>
      <Part fallback={<DetailSkeleton />} label="The item">
        <ItemPart user={user} id={id} today={today} buy={buy === "1"} />
      </Part>
    </OnFarm>
  );
}
