import { SITE_URL } from "@/lib/legal";
import { isIndexedHost } from "@/lib/site/host";

/**
 * fowlex.com/robots.txt: search engines may read the whole site, with its sitemap. A `site.` host
 * (a preview) asks them to read nothing.
 */
export async function GET(request: Request) {
  const body = isIndexedHost(request.headers.get("host"))
    ? `User-agent: *\nAllow: /\n\nSitemap: ${SITE_URL}/sitemap.xml\n`
    : "User-agent: *\nDisallow: /\n";
  return new Response(body, { headers: { "content-type": "text/plain; charset=utf-8" } });
}
