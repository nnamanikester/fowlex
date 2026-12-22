import { readdirSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { JOBS } from "./jobs";
import { breadcrumbLd, faqLd, organizationLd, SITE_PAGES, siteUrl, softwareLd } from "./seo";

/** Every page the site has, from its page.tsx files under src/app/site (a page per job for [job]). */
function sitePages(dir = "src/app/site", at = ""): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    if (statSync(full).isDirectory()) {
      // Catch-alls aren't pages, and dev/ holds workbenches (the motion kit) never served in production.
      if (name.startsWith("[...") || (name === "dev" && !at)) continue;
      if (name === "[job]") out.push(...JOBS.map((j) => `${at}/${j.slug}`));
      else out.push(...sitePages(full, `${at}/${name}`));
    } else if (name === "page.tsx") out.push(at || "/");
  }
  return out;
}

describe("the site for search engines", () => {
  it("lists every page of the site in the sitemap, and nothing of the app", () => {
    expect(SITE_PAGES.map((p) => p.path).sort()).toEqual(
      sitePages()
        .filter((p) => !p.includes("["))
        .sort(),
    );
    for (const p of SITE_PAGES) expect(p.path, "an app path").not.toMatch(/^\/(auth|admin|api|portal|dashboard)/);
    expect(siteUrl("/")).toBe("https://fowlex.com");
    expect(siteUrl("/pricing")).toBe("https://fowlex.com/pricing");
  });

  it("says who Fowlex is, with its CAC number and phone", () => {
    expect(organizationLd()).toMatchObject({
      "@type": "Organization",
      legalName: "Fowlex Farms Ltd",
      identifier: "RC 10042758",
      url: "https://fowlex.com",
      contactPoint: { telephone: "+2348101584839" },
    });
  });

  it("prices the software in naira from the public plans, as Google needs for the rich result", () => {
    expect(
      softwareLd([{ monthlyKobo: 2_500_000 }, { monthlyKobo: 12_000_000 }, { monthlyKobo: 6_000_000 }]),
    ).toMatchObject({
      "@type": "SoftwareApplication",
      offers: { "@type": "AggregateOffer", priceCurrency: "NGN", lowPrice: 25_000, highPrice: 120_000, offerCount: 3 },
    });
    // No plans, or only free ones: no price to claim.
    expect(softwareLd([])).toBeNull();
    expect(softwareLd([{ monthlyKobo: 0 }])).toBeNull();
  });

  it("marks up questions and breadcrumbs", () => {
    expect(faqLd([{ q: "Is VAT included?", a: "No: it's added." }])).toEqual({
      "@context": "https://schema.org",
      "@type": "FAQPage",
      mainEntity: [
        {
          "@type": "Question",
          name: "Is VAT included?",
          acceptedAnswer: { "@type": "Answer", text: "No: it's added." },
        },
      ],
    });
    expect(breadcrumbLd([{ name: "Features", path: "/features" }]).itemListElement).toEqual([
      { "@type": "ListItem", position: 1, name: "Home", item: "https://fowlex.com" },
      { "@type": "ListItem", position: 2, name: "Features", item: "https://fowlex.com/features" },
    ]);
  });
});
