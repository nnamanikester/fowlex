import { Suspense } from "react";
import type { Metadata } from "next";

import { BrandForm } from "./_components/brand-form";
import { PageSkeleton } from "../../_components/require-permission";
import { RequireFeature } from "../../_components/require-feature";
import { requireUser } from "@/lib/auth/current-user";
import { loadSettings } from "@/lib/page-data";
import { appNameOf } from "@/lib/settings/rules";
import { readBrand } from "@/lib/settings/service";

export const metadata: Metadata = { title: "Brand" };

export default function BrandPage() {
  return (
    <RequireFeature feature="branding">
      <Suspense fallback={<PageSkeleton />}>
        <Brand />
      </Suspense>
    </RequireFeature>
  );
}

async function Brand() {
  const actor = await requireUser();
  const [{ brand, logoUrl }, settings] = await Promise.all([
    readBrand(actor.businessId),
    loadSettings(actor.businessId),
  ]);
  return <BrandForm initial={brand} name={appNameOf(settings)} logoUrl={logoUrl} />;
}
