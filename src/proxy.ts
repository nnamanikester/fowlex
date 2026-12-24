import { type NextRequest, NextResponse } from "next/server";

import {
  ADMIN_COOKIE,
  adminCookie,
  isAdminHost,
  refreshDue,
  signAdminSession,
  verifyAdminSession,
} from "@/lib/admin/session";
import { SESSION_COOKIE, verifySession } from "@/lib/auth/jwt";
import { homeFor } from "@/lib/auth/permissions";
import { SITE_URL } from "@/lib/legal";
import { isIndexedHost, isSiteHost, isWwwHost } from "@/lib/site/host";

/** Pages and APIs anyone may reach: sign-in, the offline page, the design system, the public order page, and the auth endpoints. */
// Webhooks prove who they are with a signature, not a session; cron jobs with CRON_SECRET.
const PUBLIC = [
  "/auth",
  "/offline",
  "/design",
  "/order",
  "/pay",
  "/dev",
  "/api/auth",
  "/api/dev",
  "/api/webhooks",
  "/api/cron",
  "/api/public",
  // For the uptime monitor: is the app up and its database answering (no secrets).
  "/api/healthz",
  // Search engines: nothing here is for them (src/app/robots.ts).
  "/robots.txt",
];
/** Where customers may go, and nobody else. */
const PORTAL = ["/portal", "/api/portal"];

const under = (pathname: string, prefixes: string[]) =>
  prefixes.some((p) => pathname === p || pathname.startsWith(`${p}/`));

/** The admin console's own pages and APIs, which exist only on its host. */
const ADMIN = ["/admin", "/api/admin"];
/** The marketing site's pages, which exist only on its hosts (see siteProxy). */
const SITE = ["/site"];
/** Where the installed app opens: sent on to the person's own home page. */
const START = "/start";
/** On the admin host, what anyone may reach: signing in, and clearing an ended session. */
const ADMIN_PUBLIC = ["/sign-in", "/api/sign-in", "/api/session/expired", "/api/healthz"];

const notFound = (pathname: string, request: NextRequest) =>
  pathname.startsWith("/api/")
    ? NextResponse.json({ error: { code: "not_found", message: "Not found." } }, { status: 404 })
    : // A path that is no page: the app's own "couldn't find that page", with a 404.
      NextResponse.rewrite(new URL("/_not-found", request.url));

/**
 * The admin console, on its own host (admin.fowlex.com). Every path is the console's: `/x` is
 * served from /admin/x and `/api/x` from /api/admin/x, so nothing of the business app answers here.
 * Only the admin cookie counts (a business session never does). Signed out, pages go to sign in
 * and APIs answer 401; signed in, each request moves the idle clock on (30 minutes, or 30 days when
 * remembered). A change sent from another site is refused (and the cookie, SameSite lax, isn't sent
 * with it).
 */
async function adminProxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const api = pathname === "/api" || pathname.startsWith("/api/");
  const origin = request.headers.get("origin");
  if (!["GET", "HEAD"].includes(request.method) && origin && hostOf(origin) !== hostOfRequest(request))
    return NextResponse.json({ error: { code: "forbidden", message: "Not from here." } }, { status: 403 });

  const session = await verifyAdminSession(request.cookies.get(ADMIN_COOKIE)?.value);
  if (session && pathname === "/sign-in") return NextResponse.redirect(new URL("/", request.url));
  if (!session && !under(pathname, ADMIN_PUBLIC)) {
    if (api)
      return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in first." } }, { status: 401 });
    const signIn = new URL("/sign-in", request.url);
    if (pathname !== "/") signIn.searchParams.set("redirect", pathname + search);
    return NextResponse.redirect(signIn);
  }

  const target = api ? `/api/admin${pathname.slice(4)}` : `/admin${pathname === "/" ? "" : pathname}`;
  const response = NextResponse.rewrite(new URL(target + search, request.url));
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  if (session && refreshDue(session))
    response.cookies.set(adminCookie(await signAdminSession(session), session.remember));
  return response;
}

/**
 * The marketing site, on the main domain (fowlex.com) and on `site.` hosts for a look before it
 * ships (site.dev.fowlex.com, site.localhost:3000). Every path is the site's: `/x` is served from
 * /site/x, so nothing of the app, the console or the portal answers here, and it has no APIs. No one
 * is ever asked to sign in. `www.` goes to the main domain, and only the main domain is indexed.
 */
function siteProxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const host = hostOfRequest(request);
  if (isWwwHost(host)) return NextResponse.redirect(new URL(pathname + search, SITE_URL), 308);
  if (pathname === "/api" || pathname.startsWith("/api/")) return notFound(pathname, request);
  // Next's own files for the site's pages (share images) already name /site: served as they are.
  const target = under(pathname, SITE) ? pathname : `/site${pathname === "/" ? "" : pathname}`;
  const response = NextResponse.rewrite(new URL(`${target}${search}`, request.url));
  if (!isIndexedHost(host)) response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/** The host the request was sent to (the Host header, as the platform passes it on). */
const hostOfRequest = (request: NextRequest) => request.headers.get("host") ?? request.nextUrl.host;

function hostOf(origin: string) {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

/**
 * The first check on every request. The admin console's host (adminProxy) and the marketing site's
 * (siteProxy) are handled apart; everything else is the app, never indexed.
 */
export async function proxy(request: NextRequest) {
  const host = hostOfRequest(request);
  if (isAdminHost(host)) return adminProxy(request);
  if (isSiteHost(host)) return siteProxy(request);
  const response = await appProxy(request);
  response.headers.set("X-Robots-Tag", "noindex, nofollow");
  return response;
}

/**
 * The app: a visitor without a valid session is sent to sign in (pages) or told 401 (APIs). It only
 * checks the token; pages and APIs check the user in the database too, so a turned-off account is
 * caught there.
 */
async function appProxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // A change sent from another site (even fowlex.com, which a browser counts as the same site and
  // so sends the session cookie to) is refused. Webhooks and cron send no Origin.
  const origin = request.headers.get("origin");
  if (!["GET", "HEAD", "OPTIONS"].includes(request.method) && origin && hostOf(origin) !== hostOfRequest(request))
    return NextResponse.json({ error: { code: "forbidden", message: "Not from here." } }, { status: 403 });
  // The console doesn't exist here: a business person never learns it's there.
  if (under(pathname, ADMIN)) return notFound(pathname, request);
  // Nor does the marketing site: it's only ever on its own host.
  if (under(pathname, SITE)) return notFound(pathname, request);
  const isPublic = under(pathname, PUBLIC);
  const session = await verifySession(request.cookies.get(SESSION_COOKIE)?.value);

  if (session && pathname === "/auth/login") return NextResponse.redirect(new URL(homeFor(session.role), request.url));
  // The installed app opens here (manifest.ts): each person's own home page.
  if (session && pathname === START) return NextResponse.redirect(new URL(homeFor(session.role), request.url));
  if (isPublic) return NextResponse.next();

  if (session) {
    // Customers live in the portal; everyone else in the dashboard. Pages check again on the server.
    const portal = under(pathname, PORTAL);
    if (portal === (session.role === "customer")) return NextResponse.next();
    if (pathname.startsWith("/api/"))
      return NextResponse.json({ error: { code: "forbidden", message: "Your role can't do this." } }, { status: 403 });
    return NextResponse.redirect(new URL(homeFor(session.role), request.url));
  }

  if (pathname.startsWith("/api/"))
    return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in first." } }, { status: 401 });
  const login = new URL("/auth/login", request.url);
  if (pathname !== "/") login.searchParams.set("redirect", pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything but Next's own files and the public folder's images.
  // The app's manifest, icons and service worker load for anyone (a phone installs it before signing in);
  // so do the help guides' committed screenshots (public/help/shots), nothing private in them, and the
  // marketing site's pictures (public/marketing), which every host serves as they are; and Vercel's
  // analytics (/_vercel).
  matcher: [
    "/((?!_next/static|_next/image|icon.png|apple-icon.png|brand/|icons/|help/shots/|marketing/|_vercel/|sw.js|manifest.webmanifest).*)",
  ],
};
