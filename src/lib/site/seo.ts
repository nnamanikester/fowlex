// Safe for the browser: data only.

import { COMPANY } from "./company";
import { JOBS } from "./jobs";
import type { PublicPlan } from "@/lib/plans/service";
import { SITE_URL } from "@/lib/legal";

/** Every page of fowlex.com, for the sitemap: the site's own pages only, never the app's. */
export const SITE_PAGES = [
  { path: "/", priority: 1 },
  { path: "/pricing", priority: 0.9 },
  { path: "/features", priority: 0.9 },
  ...JOBS.map((j) => ({ path: `/features/${j.slug}`, priority: 0.8 })),
  { path: "/about", priority: 0.6 },
  { path: "/security", priority: 0.6 },
  { path: "/contact", priority: 0.6 },
  { path: "/terms", priority: 0.3 },
  { path: "/privacy", priority: 0.3 },
] as const;

/** A page's full address on the main domain, as search engines should know it. */
export const siteUrl = (path: string) => `${SITE_URL}${path === "/" ? "" : path}`;

/** Who Fowlex is, for search results (schema.org Organization). */
export function organizationLd() {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Fowlex",
    legalName: COMPANY.name,
    url: SITE_URL,
    logo: `${SITE_URL}/brand/fowlex-icon-color.svg`,
    identifier: `RC ${COMPANY.rcNumber}`,
    address: { "@type": "PostalAddress", addressCountry: "NG" },
    contactPoint: {
      "@type": "ContactPoint",
      telephone: COMPANY.phone,
      contactType: "customer support",
      areaServed: "NG",
    },
  };
}

/**
 * Fowlex as software with its prices (schema.org SoftwareApplication): Google needs a price for
 * the rich result, so the offer spans the public plans' monthly prices, in naira. Null with no plans.
 */
export function softwareLd(plans: Pick<PublicPlan, "monthlyKobo">[]) {
  const prices = plans.map((p) => p.monthlyKobo / 100).filter((n) => n > 0);
  if (!prices.length) return null;
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "Fowlex",
    applicationCategory: "BusinessApplication",
    operatingSystem: "Web, Android, iOS",
    url: SITE_URL,
    description:
      "Poultry farm management for Nigeria: the daily log, stock and feed, sales and invoices, payments, staff and profit by batch.",
    offers: {
      "@type": "AggregateOffer",
      priceCurrency: "NGN",
      lowPrice: Math.min(...prices),
      highPrice: Math.max(...prices),
      offerCount: prices.length,
    },
  };
}

/** Questions and answers as search engines read them (schema.org FAQPage). */
export function faqLd(items: { q: string; a: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: items.map((i) => ({
      "@type": "Question",
      name: i.q,
      acceptedAnswer: { "@type": "Answer", text: i.a },
    })),
  };
}

/** Where a page sits (schema.org BreadcrumbList): Home, then each step down. */
export function breadcrumbLd(steps: { name: string; path: string }[]) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [{ name: "Home", path: "/" }, ...steps].map((s, i) => ({
      "@type": "ListItem",
      position: i + 1,
      name: s.name,
      item: siteUrl(s.path),
    })),
  };
}
