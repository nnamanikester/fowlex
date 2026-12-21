import type { NextConfig } from "next";

import { securityHeaders } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // The PDF fonts are read from disk at runtime (src/lib/pdf.ts): ship them with every route.
  outputFileTracingIncludes: { "/**": ["./src/lib/pdf-fonts/*.ttf"] },
  partialPrefetching: true,
  // The admin console runs on its own host; locally that's admin.localhost (see src/proxy.ts).
  allowedDevOrigins: ["admin.localhost"],
  cacheLife: {
    // Per-person data in the browser: reused for 30 s while moving between pages (the least that
    // keeps prefetching), refreshed in the background after a minute, never older than 5.
    session: { stale: 30, revalidate: 60, expire: 300 },
  },
  // The dev-only Next.js badge sits bottom-left by default, over the sidebar's account menu. On a
  // phone every corner holds a control (bottom-right is the More tab), so e2e runs turn it off.
  devIndicators: process.env.PLAYWRIGHT ? false : { position: "bottom-right" },
  // The plan lives on Billing now (with what it includes, how much is used, and paying).
  // HSTS, no framing, nosniff, a content security policy and the browser features a page may use.
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders({ dev: process.env.NODE_ENV !== "production" }) }];
  },
  async redirects() {
    return [{ source: "/settings/plan", destination: "/settings/billing", permanent: false }];
  },
};

export default nextConfig;
