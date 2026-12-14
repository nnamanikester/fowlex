import { Suspense } from "react";
import type { Metadata } from "next";
import { connection } from "next/server";

import { BrandStyle } from "@/components/brand-style";
import { getCurrentUser } from "@/lib/auth/current-user";
import { paletteFor } from "@/lib/brand/palette";
import { loadSettings } from "@/lib/page-data";
import { appNameOf } from "@/lib/settings/rules";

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
    <div className="min-h-dvh bg-canvas">
      <Suspense>
        <PortalBrand />
      </Suspense>
      <main id="main" className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8 sm:py-12">
        {children}
      </main>
    </div>
  );
}

/** The business's own colours, for its customers (none for anyone else, or a business without any). */
export async function PortalBrand() {
  await connection();
  const user = await getCurrentUser();
  if (user?.role !== "customer") return null;
  return <BrandStyle palette={paletteFor(await loadSettings(user.businessId))} publicPage />;
}
