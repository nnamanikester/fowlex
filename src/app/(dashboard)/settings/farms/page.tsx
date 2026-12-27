import { Suspense } from "react";
import type { Metadata } from "next";

import { FarmsPart } from "./_components/farms-part";
import { ListCardSkeleton, Part } from "@/components/kit";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Farms" };

export default function FarmsPage() {
  return (
    <Suspense fallback={<ListCardSkeleton rows={2} />}>
      <Farms />
    </Suspense>
  );
}

async function Farms() {
  const user = await requireUser();
  return (
    <Part fallback={<ListCardSkeleton rows={2} />} label="The farms">
      <FarmsPart user={user} />
    </Part>
  );
}
