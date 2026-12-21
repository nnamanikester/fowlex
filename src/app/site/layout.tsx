import type { Metadata } from "next";

import { SITE_URL } from "@/lib/legal";

/**
 * The marketing site, served only on its own hosts (fowlex.com, and `site.` hosts for a look before
 * it ships; see src/proxy.ts): the browser shows /x, the app serves /site/x.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Fowlex: run your poultry business in one place", template: "%s · Fowlex" },
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return children;
}
