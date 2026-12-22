import type { MetadataRoute } from "next";

import { SITE_PAGES, siteUrl } from "@/lib/site/seo";

/** fowlex.com/sitemap.xml: every page of the site, and nothing of the app. */
export default function sitemap(): MetadataRoute.Sitemap {
  return SITE_PAGES.map((p) => ({ url: siteUrl(p.path), changeFrequency: "weekly", priority: p.priority }));
}
