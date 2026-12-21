import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { BrandStyle } from "@/components/brand-style";
import { getCurrentUser } from "@/lib/auth/current-user";
import { paletteFor } from "@/lib/brand/palette";
import { loadEntitlements, loadSettings } from "@/lib/page-data";
import { allows } from "@/lib/plans/entitlements";
import { appNameOf } from "@/lib/settings/rules";
import { Providers } from "@/providers";

/** The portal's tabs carry the business's name ("Customer portal · Green Acres"), not Fowlex's. */
export async function generateMetadata(): Promise<Metadata> {
  await connection();
  const user = await getCurrentUser();
  const name = user?.role === "customer" ? appNameOf(await loadSettings(user.businessId)) : "";
  return name ? { title: { template: `%s · ${name}`, default: name } } : {};
}

/** The customer portal: its own plain frame, away from the farm's dashboard. */
export default function PortalLayout({ children }: LayoutProps<"/portal">) {
  return (
    <Providers>
      <div className="min-h-dvh bg-canvas">
        <Suspense>
          <PortalBrand />
        </Suspense>
        <main id="main" className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8 sm:py-12">
          <Suspense>
            <PortalOpen>{children}</PortalOpen>
          </Suspense>
        </main>
      </div>
    </Providers>
  );
}

/**
 * The portal is part of contracts: when the business's plan doesn't include them, its customers
 * are told calmly to ask the farm, instead of an error. Their invoices and payments are kept.
 */
export async function PortalOpen({ children }: { children: React.ReactNode }) {
  await connection();
  const user = await getCurrentUser();
  if (user?.role !== "customer" || allows(await loadEntitlements(user.businessId), "contracts")) return children;
  const name = appNameOf(await loadSettings(user.businessId));
  return (
    <div className="mx-auto max-w-md space-y-2 py-16 text-center">
      <h1 className="text-2xl font-bold text-fg-heading">The customer portal is closed for now</h1>
      <p className="text-fg-muted">
        {name || "The farm"} isn&apos;t using the customer portal at the moment. Ask them for your invoices and
        statement; nothing you had here is lost.
      </p>
    </div>
  );
}

/** The business's own colours, for its customers (none for anyone else, or a business without any). */
export async function PortalBrand() {
  await connection();
  const user = await getCurrentUser();
  if (user?.role !== "customer") return null;
  const [settings, entitlements] = await Promise.all([
    loadSettings(user.businessId),
    loadEntitlements(user.businessId),
  ]);
  return <BrandStyle palette={paletteFor(settings, entitlements)} publicPage />;
}
