import type { Metadata } from "next";
import { connection } from "next/server";

import { getCurrentUser } from "@/lib/auth/current-user";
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
      <main id="main" className="mx-auto w-full max-w-3xl space-y-5 px-4 py-8 sm:py-12">
        {children}
      </main>
    </div>
  );
}
