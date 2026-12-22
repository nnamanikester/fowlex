/**
 * The security headers every page and API answers with (next.config.ts), kept here so they're
 * tested (src/lib/security/headers.test.ts). See docs/security-review.md.
 *
 * - HSTS: browsers only ever use HTTPS for Fowlex's hosts, for two years.
 * - No framing (frame-ancestors, X-Frame-Options): nobody can put Fowlex in a frame to trick a click.
 * - nosniff: a file is only ever what its type says (an upload can't become a page).
 * - A content security policy: scripts, styles, fonts and images from Fowlex itself; data only to
 *   Fowlex (and Sentry, when it's on); no plugins; forms and the base only to Fowlex. Next.js's own
 *   inline scripts need 'unsafe-inline' for now (a nonce per request would end static pages).
 * - The browser features a page may ask for: the camera (receipt photos) and passkeys, on Fowlex
 *   only; never the microphone, location or payment handlers.
 */
export function contentSecurityPolicy({ dev = false }: { dev?: boolean } = {}) {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self' https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io${dev ? " ws: wss:" : ""}`,
    "frame-src 'self'",
    "frame-ancestors 'none'",
    "worker-src 'self' blob:",
    "manifest-src 'self'",
    "base-uri 'self'",
    "form-action 'self'",
    "object-src 'none'",
    ...(dev ? [] : ["upgrade-insecure-requests"]),
  ].join("; ");
}

export function securityHeaders({ dev = false }: { dev?: boolean } = {}) {
  return [
    { key: "Content-Security-Policy", value: contentSecurityPolicy({ dev }) },
    ...(dev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains" }]),
    { key: "X-Frame-Options", value: "DENY" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    {
      key: "Permissions-Policy",
      value:
        "camera=(self), microphone=(), geolocation=(), payment=(), usb=(), publickey-credentials-get=(self), publickey-credentials-create=(self)",
    },
    { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
  ];
}

/**
 * next.config.ts's headers(): the same headers on every path and host (the app, the console and the
 * marketing site alike; the site's motion is plain script, so it needs nothing more).
 */
export type HeaderRule = { source: string; headers: { key: string; value: string }[] };

export function headerRules({ dev = false }: { dev?: boolean } = {}): HeaderRule[] {
  return [{ source: "/:path*", headers: securityHeaders({ dev }) }];
}
