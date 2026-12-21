import { SITE_URL } from "@/lib/legal";

/**
 * The marketing site's hosts. It lives on the main domain (fowlex.com, from SITE_URL), and on any
 * `site.` host for looking at it before it ships (site.dev.fowlex.com, site.localhost:3000), the way
 * the console lives on `admin.` hosts. `www.` is the main domain's, redirected to it.
 */
const nameOf = (host: string | null | undefined) => (host ?? "").toLowerCase().replace(/:\d+$/, "");

/** The main domain, where the site is the real one (fowlex.com). */
export const siteHostname = () => new URL(SITE_URL).hostname.toLowerCase();

/** True on a host that serves the marketing site, whatever the port. */
export function isSiteHost(host: string | null | undefined): boolean {
  const name = nameOf(host);
  return name === siteHostname() || name === `www.${siteHostname()}` || name.startsWith("site.");
}

/** The `www.` host, sent on to the main domain so the site has one address. */
export const isWwwHost = (host: string | null | undefined) => nameOf(host) === `www.${siteHostname()}`;

/** Only the main domain is indexed: a `site.` host is a preview and stays out of search. */
export const isIndexedHost = (host: string | null | undefined) =>
  nameOf(host) === siteHostname() && !nameOf(host).startsWith("site.");
