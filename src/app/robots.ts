import type { MetadataRoute } from "next";

/** The app's robots.txt (app.fowlex.com): nothing here is for search engines. The site has its own. */
export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: "*", disallow: "/" } };
}
