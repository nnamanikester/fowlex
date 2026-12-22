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
 * - The 3D pages only (the marketing host and the look-dev page, never the app or the console) add
 *   two local allowances: 'wasm-unsafe-eval', so the meshopt decoder can compile its WebAssembly, and
 *   blob: in connect-src, so the GLTF loader can read the textures it unpacks from a model into blob
 *   URLs. Never 'unsafe-eval': nothing the 3D loads may build code from strings (that's why its
 *   textures are PNG and WebP, not KTX2, whose Basis transcoder does).
 * - The browser features a page may ask for: the camera (receipt photos) and passkeys, on Fowlex
 *   only; never the microphone, location or payment handlers.
 */
export function contentSecurityPolicy({ dev = false, threeD = false }: { dev?: boolean; threeD?: boolean } = {}) {
  return [
    "default-src 'self'",
    `script-src 'self' 'unsafe-inline'${threeD ? " 'wasm-unsafe-eval'" : ""}${dev ? " 'unsafe-eval'" : ""}`,
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob:",
    "font-src 'self' data:",
    `connect-src 'self'${threeD ? " blob:" : ""} https://*.ingest.sentry.io https://*.ingest.us.sentry.io https://*.ingest.de.sentry.io${dev ? " ws: wss:" : ""}`,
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
 * Where the 3D runs: the marketing site's hosts (the main domain, its www, and any `site.` host for a
 * look before it ships, as src/lib/site/host.ts serves them; Next matches each as a pattern), and the
 * look-dev page (development and previews).
 */
export const MARKETING_HOSTS = ["fowlex\\.com", "www\\.fowlex\\.com", "site\\..+"];
export const THREE_D_PATHS = ["/dev/look-dev", "/dev/look-dev/:path*"];

/**
 * next.config.ts's headers(): every path gets the app's headers; the 3D's places then get the 3D
 * policy in its place (Next applies matching rules in order, and the last one for a key wins).
 */
export type HeaderRule = {
  source: string;
  has?: { type: "host"; value: string }[];
  headers: { key: string; value: string }[];
};

export function headerRules({ dev = false }: { dev?: boolean } = {}): HeaderRule[] {
  const threeD = [{ key: "Content-Security-Policy", value: contentSecurityPolicy({ dev, threeD: true }) }];
  return [
    { source: "/:path*", headers: securityHeaders({ dev }) },
    ...MARKETING_HOSTS.map((host) => ({
      source: "/:path*",
      has: [{ type: "host" as const, value: host }],
      headers: threeD,
    })),
    ...THREE_D_PATHS.map((source) => ({ source, headers: threeD })),
  ];
}
