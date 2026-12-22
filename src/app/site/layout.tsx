import { Suspense } from "react";
import type { Metadata } from "next";

import { SiteFooter } from "@/components/site/site-footer";
import { JsonLd } from "@/components/site/json-ld";
import { SiteHeader } from "@/components/site/site-header";
import { SiteTracking } from "@/components/site/site-tracking";
import { SiteLevelProvider } from "@/components/site/scene/level";
import { SiteMotion } from "@/components/site/scene/site-motion";
import { WhatsappButton } from "@/components/site/whatsapp-button";
import { SITE_URL } from "@/lib/legal";
import { organizationLd } from "@/lib/site/seo";
import { LEVEL_SCRIPT } from "@/lib/site/tier";

import "./site.css";

/**
 * The marketing site, served only on its own hosts (fowlex.com, and `site.` hosts for a look before
 * it ships; see src/proxy.ts): the browser shows /x, the app serves /site/x. Words in HTML, no
 * script of its own, so it's fast on a mid-range phone on mobile data.
 */
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: { default: "Fowlex: run your poultry business in one place", template: "%s · Fowlex" },
  description: "Birds, feed, eggs, sales, money and staff for poultry farms, recorded as the day goes, on any phone.",
  openGraph: { type: "website", siteName: "Fowlex", locale: "en_NG" },
  twitter: { card: "summary_large_image" },
};

export default function SiteLayout({ children }: { children: React.ReactNode }) {
  return (
    <SiteLevelProvider>
      <div className="site">
        {/* Before anything paints: the level for this phone on <html data-level>, so the 3D's room is right from the start. */}
        <script dangerouslySetInnerHTML={{ __html: LEVEL_SCRIPT }} />
        <a className="s-skip" href="#main">
          Skip to content
        </a>
        <JsonLd data={organizationLd()} />
        <SiteHeader />
        <main id="main">{children}</main>
        <SiteFooter />
        <Suspense fallback={null}>
          <WhatsappButton />
        </Suspense>
        <SiteTracking />
        <SiteMotion />
      </div>
    </SiteLevelProvider>
  );
}
