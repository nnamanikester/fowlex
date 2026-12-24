import { NextRequest } from "next/server";
import { describe, expect, it } from "vitest";

import { ADMIN_COOKIE, signAdminSession } from "@/lib/admin/session";
import { SESSION_COOKIE, signSession } from "@/lib/auth/jwt";
import type { Role } from "@/lib/auth/permissions";
import { config, proxy } from "@/proxy";

process.env.JWT_SECRET = "test-secret-that-is-at-least-32-characters-long";
const BASE = "https://app.fowlex.com";

async function visit(path: string, role?: Role) {
  const headers = new Headers();
  if (role)
    headers.set(
      "cookie",
      `${SESSION_COOKIE}=${await signSession({ userId: "u1", accountId: "a1", sessionVersion: 0, memberVersion: 0, role })}`,
    );
  const response = await proxy(new NextRequest(`${BASE}${path}`, { headers }));
  return {
    status: response.status,
    location: response.headers.get("location")?.replace(BASE, ""),
    passes: response.headers.get("x-middleware-next") === "1",
    body: response.headers.get("content-type")?.includes("json") ? await response.json() : null,
  };
}

describe("proxy", () => {
  it("lets the uptime monitor reach the health check, and search engines robots.txt, signed out", async () => {
    expect((await visit("/api/healthz")).passes).toBe(true);
    expect((await visit("/robots.txt")).passes).toBe(true);
  });

  it("refuses a change sent from another site, fowlex.com included, and lets this host's and origin-less ones through", async () => {
    const send = (origin?: string, method = "POST") =>
      proxy(
        new NextRequest(`${BASE}/api/auth/login`, {
          method,
          headers: origin ? { origin } : {},
        }),
      );
    expect((await send("https://fowlex.com")).status).toBe(403);
    expect((await send("https://evil.example")).status).toBe(403);
    expect((await send("not a url")).status).toBe(403);
    expect((await send(BASE)).status).toBe(200);
    // A webhook or Vercel's cron sends no Origin; a read from anywhere is fine.
    expect((await send()).status).toBe(200);
    expect((await send("https://evil.example", "GET")).status).toBe(200);
  });

  it("lets anyone reach sign-in, the design system and the auth APIs", async () => {
    for (const path of ["/auth/login", "/auth/forgot-password", "/design", "/api/auth/login", "/api/dev/outbox"])
      expect((await visit(path)).passes).toBe(true);
  });

  it("lets anyone open a farm's order page and order from it, signed in or not", async () => {
    for (const path of [
      "/order/fowlex-farms",
      "/pay/aB3dE5gH7jK9mN1pQ3sT",
      "/dev/paystack/checkout",
      "/api/public/shop/fowlex-farms",
      "/api/public/shop/fowlex-farms/orders",
    ]) {
      expect((await visit(path)).passes).toBe(true);
      expect((await visit(path, "customer")).passes).toBe(true);
    }
    // Only the order page is open: not anything that merely starts with the same letters.
    expect((await visit("/orders")).status).toBe(307);
    // Only /pay itself is open, not anything that merely starts with it.
    expect((await visit("/payroll")).status).toBe(307);
  });

  it("sends signed-out visitors to sign in, keeping where they were going", async () => {
    expect(await visit("/invoices?status=overdue")).toMatchObject({
      status: 307,
      location: "/auth/login?redirect=%2Finvoices%3Fstatus%3Doverdue",
    });
    expect((await visit("/")).location).toBe("/auth/login");
  });

  it("answers 401 for APIs without a session", async () => {
    expect(await visit("/api/reports/summary")).toMatchObject({
      status: 401,
      body: { error: { code: "unauthenticated" } },
    });
  });

  it("treats a forged cookie as no session", async () => {
    const response = await proxy(
      new NextRequest(`${BASE}/batches`, { headers: { cookie: `${SESSION_COOKIE}=forged.token.here` } }),
    );
    expect(response.headers.get("location")).toContain("/auth/login");
  });

  it("sends the signed-in away from the sign-in page to their home", async () => {
    expect((await visit("/auth/login", "owner")).location).toBe("/today");
    expect((await visit("/auth/login", "staff")).location).toBe("/log");
    expect((await visit("/auth/login", "customer")).location).toBe("/portal");
  });

  it("opens the installed app on each person's own home page", async () => {
    expect((await visit("/start", "owner")).location).toBe("/today");
    expect((await visit("/start", "manager")).location).toBe("/today");
    expect((await visit("/start", "staff")).location).toBe("/log");
    expect((await visit("/start", "customer")).location).toBe("/portal");
    // Signed out, it asks them to sign in first.
    expect((await visit("/start")).location).toContain("/auth/login");
  });

  it("keeps customers in the portal and everyone else out of it", async () => {
    expect((await visit("/portal", "customer")).passes).toBe(true);
    expect((await visit("/batches", "customer")).location).toBe("/portal");
    expect(await visit("/api/reports/summary", "customer")).toMatchObject({ status: 403 });
    expect((await visit("/portal", "owner")).location).toBe("/today");
    expect(await visit("/api/portal/invoices", "manager")).toMatchObject({ status: 403 });
    expect((await visit("/batches", "staff")).passes).toBe(true);
  });

  it("doesn't run for Next's own files or public images", () => {
    const [matcher] = config.matcher;
    const runs = (path: string) =>
      new RegExp(`^${matcher.replace("/((?!", "/(?!(?:").replace(").*)", ")).*")}$`).test(path);
    expect(runs("/_next/static/chunk.js")).toBe(false);
    expect(runs("/brand/fowlex-icon-color.svg")).toBe(false);
    expect(runs("/icon.png")).toBe(false);
    expect(runs("/help/shots/batches.webp")).toBe(false);
    expect(runs("/marketing/app/overview.webp")).toBe(false);
    expect(runs("/_vercel/insights/script.js")).toBe(false);
    expect(runs("/help")).toBe(true);
    expect(runs("/help/book-a-batch")).toBe(true);
    expect(runs("/batches")).toBe(true);
    expect(runs("/api/auth/login")).toBe(true);
  });
});

const adminToken = (issuedMinutesAgo = 0) => {
  const now = Date.now() - issuedMinutesAgo * 60_000;
  return signAdminSession({ adminId: "p1", sessionVersion: 0, authTime: Math.floor(now / 1000) }, now);
};

describe("the admin console's host", () => {
  const ADMIN = "https://admin.fowlex.com";

  async function onAdmin(
    path: string,
    { cookie, method = "GET", origin }: { cookie?: string; method?: string; origin?: string } = {},
  ) {
    const headers = new Headers({ host: "admin.fowlex.com" });
    if (cookie) headers.set("cookie", cookie);
    if (origin) headers.set("origin", origin);
    const response = await proxy(new NextRequest(`${ADMIN}${path}`, { headers, method }));
    return {
      status: response.status,
      rewrite: response.headers.get("x-middleware-rewrite")?.replace(ADMIN, ""),
      location: response.headers.get("location")?.replace(ADMIN, ""),
      setCookie: response.headers.get("set-cookie"),
      robots: response.headers.get("x-robots-tag"),
    };
  }

  it("serves the console's pages from /admin and its APIs from /api/admin", async () => {
    const cookie = `${ADMIN_COOKIE}=${await adminToken()}`;
    expect((await onAdmin("/", { cookie })).rewrite).toBe("/admin");
    expect((await onAdmin("/audit?staff=p1", { cookie })).rewrite).toBe("/admin/audit?staff=p1");
    expect((await onAdmin("/api/staff", { cookie })).rewrite).toBe("/api/admin/staff");
    expect((await onAdmin("/", { cookie })).robots).toBe("noindex, nofollow");
    // Nothing of the business app answers here: its paths are the console's (and don't exist).
    expect((await onAdmin("/batches", { cookie })).rewrite).toBe("/admin/batches");
    expect((await onAdmin("/api/auth/login", { cookie })).rewrite).toBe("/api/admin/auth/login");
  });

  it("lets anyone reach sign-in, and sends everyone else there", async () => {
    expect((await onAdmin("/sign-in")).rewrite).toBe("/admin/sign-in");
    expect((await onAdmin("/api/sign-in", { method: "POST" })).rewrite).toBe("/api/admin/sign-in");
    expect((await onAdmin("/api/sign-in/code", { method: "POST" })).rewrite).toBe("/api/admin/sign-in/code");
    expect((await onAdmin("/api/session/expired")).rewrite).toBe("/api/admin/session/expired");
    // The uptime monitor watches the console's host too, signed out.
    expect((await onAdmin("/api/healthz")).rewrite).toBe("/api/admin/healthz");
    expect(await onAdmin("/audit?q=1")).toMatchObject({ status: 307, location: "/sign-in?redirect=%2Faudit%3Fq%3D1" });
    expect((await onAdmin("/")).location).toBe("/sign-in");
    expect((await onAdmin("/api/staff")).status).toBe(401);
  });

  it("never takes a business session for an admin one", async () => {
    const token = await signSession({
      userId: "u1",
      accountId: "a1",
      sessionVersion: 0,
      memberVersion: 0,
      role: "owner",
    });
    expect((await onAdmin("/", { cookie: `${SESSION_COOKIE}=${token}` })).location).toBe("/sign-in");
    expect((await onAdmin("/api/staff", { cookie: `${SESSION_COOKIE}=${token}` })).status).toBe(401);
    // Not even a business token in the admin cookie's place.
    expect((await onAdmin("/api/staff", { cookie: `${ADMIN_COOKIE}=${token}` })).status).toBe(401);
  });

  it("sends someone signed in away from sign-in", async () => {
    expect((await onAdmin("/sign-in", { cookie: `${ADMIN_COOKIE}=${await adminToken()}` })).location).toBe("/");
  });

  it("moves the idle clock on with each request, at most once a minute", async () => {
    expect((await onAdmin("/", { cookie: `${ADMIN_COOKIE}=${await adminToken()}` })).setCookie).toBeNull();
    const refreshed = await onAdmin("/", { cookie: `${ADMIN_COOKIE}=${await adminToken(5)}` });
    expect(refreshed.setCookie).toMatch(new RegExp(`^${ADMIN_COOKIE}=.+HttpOnly.+SameSite=lax`, "i"));
    expect(refreshed.setCookie).not.toMatch(/Domain=/i);
    // Idle for 31 minutes: over.
    expect((await onAdmin("/", { cookie: `${ADMIN_COOKIE}=${await adminToken(31)}` })).location).toBe("/sign-in");
  });

  it("keeps a remembered session remembered when it moves the clock on", async () => {
    const then = Date.now() - 2 * 86_400_000;
    const token = await signAdminSession(
      { adminId: "p1", sessionVersion: 0, authTime: Math.floor(then / 1000), remember: true },
      then,
    );
    // Two days without a request: still in, and the new cookie lasts 30 days.
    const refreshed = await onAdmin("/", { cookie: `${ADMIN_COOKIE}=${token}` });
    expect(refreshed.location).toBeUndefined();
    expect(refreshed.setCookie).toMatch(/Max-Age=2592000/i);
  });

  it("refuses a change sent from another site", async () => {
    const cookie = `${ADMIN_COOKIE}=${await adminToken()}`;
    expect((await onAdmin("/api/staff", { cookie, method: "POST", origin: "https://evil.example" })).status).toBe(403);
    expect((await onAdmin("/api/sign-in", { method: "POST", origin: "https://app.fowlex.com" })).status).toBe(403);
    expect((await onAdmin("/api/sign-in", { method: "POST", origin: "not a url" })).status).toBe(403);
    expect((await onAdmin("/api/staff", { cookie, method: "POST", origin: ADMIN })).rewrite).toBe("/api/admin/staff");
    expect((await onAdmin("/api/staff", { cookie, origin: "https://evil.example" })).rewrite).toBe("/api/admin/staff");
  });

  it("has no marketing site", async () => {
    const cookie = `${ADMIN_COOKIE}=${await adminToken()}`;
    // The console's own (missing) page, never the site.
    expect((await onAdmin("/site", { cookie })).rewrite).toBe("/admin/site");
  });

  it("works on admin.localhost while developing", async () => {
    const response = await proxy(
      new NextRequest("http://admin.localhost:3000/", { headers: { host: "admin.localhost:3000" } }),
    );
    expect(response.headers.get("location")).toBe("http://admin.localhost:3000/sign-in");
  });
});

describe("the marketing site's host", () => {
  async function onSite(path: string, { host = "fowlex.com", role }: { host?: string; role?: Role } = {}) {
    const headers = new Headers({ host });
    if (role)
      headers.set(
        "cookie",
        `${SESSION_COOKIE}=${await signSession({ userId: "u1", accountId: "a1", sessionVersion: 0, memberVersion: 0, role })}`,
      );
    const origin = `https://${host}`;
    const response = await proxy(new NextRequest(`${origin}${path}`, { headers }));
    return {
      status: response.status,
      rewrite: response.headers.get("x-middleware-rewrite")?.replace(origin, ""),
      location: response.headers.get("location"),
      robots: response.headers.get("x-robots-tag"),
      body: response.headers.get("content-type")?.includes("json") ? await response.json() : null,
    };
  }

  it("serves the site from /site to a signed-out visitor, never asking anyone to sign in", async () => {
    expect(await onSite("/")).toMatchObject({ status: 200, rewrite: "/site", location: null, robots: null });
    expect(await onSite("/pricing?interval=yearly")).toMatchObject({
      rewrite: "/site/pricing?interval=yearly",
      location: null,
    });
    // Signed in or not, it's the same site.
    expect((await onSite("/", { role: "owner" })).rewrite).toBe("/site");
    expect((await onSite("/", { role: "customer" })).rewrite).toBe("/site");
  });

  it("serves the site's own generated files, which already name /site, as they are", async () => {
    expect((await onSite("/site/opengraph-image")).rewrite).toBe("/site/opengraph-image");
    expect((await onSite("/site/features/hatchery/opengraph-image?abc")).rewrite).toBe(
      "/site/features/hatchery/opengraph-image?abc",
    );
    expect((await onSite("/sitemap.xml")).rewrite).toBe("/site/sitemap.xml");
    expect((await onSite("/robots.txt")).rewrite).toBe("/site/robots.txt");
  });

  it("sends www on to the main domain, keeping the path", async () => {
    expect(await onSite("/pricing?plan=growth", { host: "www.fowlex.com" })).toMatchObject({
      status: 308,
      location: "https://fowlex.com/pricing?plan=growth",
    });
  });

  it("has nothing of the app, the console, the portal or the APIs", async () => {
    // Every page path is the site's, so the app's own are pages the site doesn't have.
    for (const path of ["/admin", "/dashboard", "/batches", "/portal", "/auth/login"])
      expect((await onSite(path, { role: "owner" })).rewrite).toBe(`/site${path}`);
    for (const path of ["/api/billing", "/api/auth/login", "/api/healthz"])
      expect(await onSite(path)).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
  });

  it("shows itself on site. hosts before it ships, kept out of search", async () => {
    for (const host of ["site.dev.fowlex.com", "site.localhost:3000"])
      expect(await onSite("/", { host })).toMatchObject({ rewrite: "/site", robots: "noindex, nofollow" });
  });
});

describe("the app's host", () => {
  it("has no marketing site: /site is 404 for everyone", async () => {
    for (const role of [undefined, "owner", "customer"] as const)
      for (const path of ["/site", "/site/pricing"]) {
        const page = await visit(path, role);
        expect(page.status, path).toBe(200);
        expect(page.passes).toBe(false);
      }
    const response = await proxy(new NextRequest(`${BASE}/site`));
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${BASE}/_not-found`);
    // Only the site's own path: anything that merely starts with the same letters is the app's.
    expect((await visit("/sites")).status).toBe(307);
  });

  it("is never indexed", async () => {
    for (const path of ["/", "/auth/login", "/order/fowlex-farms", "/api/healthz"]) {
      const response = await proxy(new NextRequest(`${BASE}${path}`));
      expect(response.headers.get("x-robots-tag"), path).toBe("noindex, nofollow");
    }
  });

  it("has no admin console: /admin and /api/admin are 404 for everyone", async () => {
    for (const role of [undefined, "owner"] as const) {
      for (const path of ["/admin", "/admin/audit", "/admin/sign-in"]) {
        const page = await visit(path, role);
        expect(page.status, path).toBe(200);
        expect(page.passes).toBe(false);
      }
      for (const path of ["/api/admin", "/api/admin/sign-in", "/api/admin/staff"])
        expect(await visit(path, role)).toMatchObject({ status: 404, body: { error: { code: "not_found" } } });
    }
    const response = await proxy(
      new NextRequest(`${BASE}/admin`, { headers: { cookie: `${ADMIN_COOKIE}=${await adminToken()}` } }),
    );
    expect(response.headers.get("x-middleware-rewrite")).toBe(`${BASE}/_not-found`);
    // Only the console's own paths: anything that merely starts with the same letters is the app's.
    expect((await visit("/administration")).status).toBe(307);
  });

  it("never takes an admin session for a business one", async () => {
    const token = await adminToken();
    const page = await proxy(new NextRequest(`${BASE}/batches`, { headers: { cookie: `${ADMIN_COOKIE}=${token}` } }));
    expect(page.headers.get("location")).toContain("/auth/login");
    // And an admin token in the business cookie's place is no session either.
    const api = await proxy(
      new NextRequest(`${BASE}/api/reports/summary`, { headers: { cookie: `${SESSION_COOKIE}=${token}` } }),
    );
    expect(api.status).toBe(401);
  });
});
