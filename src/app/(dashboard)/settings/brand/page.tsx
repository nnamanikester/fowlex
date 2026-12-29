import { Suspense } from "react";
import type { Metadata } from "next";

import { BrandPart } from "./_components/brand-part";
import { ListCardSkeleton, Part } from "@/components/kit";
import { RequireFeature } from "../../_components/require-feature";
import { requireUser } from "@/lib/auth/current-user";

export const metadata: Metadata = { title: "Brand" };

export default function BrandPage() {
  return (
    <RequireFeature feature="branding">
      <Suspense fallback={<ListCardSkeleton rows={3} />}>
        <Brand />
      </Suspense>
    </RequireFeature>
  );
}

async function Brand() {
  const user = await requireUser();
  return (
    <Part fallback={<ListCardSkeleton rows={3} />} label="The brand">
      <BrandPart user={user} />
    </Part>
  );
}
