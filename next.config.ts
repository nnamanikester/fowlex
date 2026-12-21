import type { NextConfig } from "next";
import { withSentryConfig } from "@sentry/nextjs/config";

import { headerRules } from "./src/lib/security/headers";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  // Read from disk at runtime, so shipped with the routes that read them: the PDF fonts
  // (src/lib/pdf.ts) everywhere; for the marketing site, its share images' fonts, pictures and logo
  // (src/lib/site/og.tsx) and the terms and privacy policy (src/lib/site/legal.ts).
  outputFileTracingIncludes: {
    "/**": ["./src/lib/pdf-fonts/*.ttf"],
    "/site/**": [
      "./src/lib/site/fonts/*.ttf",
      "./src/lib/site/og/*.jpg",
      "./public/brand/fowlex-logo-horizontal-color.svg",
      "./docs/legal/*.md",
    ],
  },
  partialPrefetching: true,
  // Pictures as AVIF where the browser takes it (about a third smaller than WebP), else WebP: the
  // marketing site's farm on mobile data, and the app's screenshots.
  // 60 is for large photos on mobile data (the site's hero), 75 Next's default for everything else.
  images: { formats: ["image/avif", "image/webp"], qualities: [60, 75] },
  // The admin console and the marketing site run on their own hosts; locally admin.localhost and
  // site.localhost (see src/proxy.ts).
  allowedDevOrigins: ["admin.localhost", "site.localhost"],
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
    return headerRules({ dev: process.env.NODE_ENV !== "production" });
  },
  async redirects() {
    return [{ source: "/settings/plan", destination: "/settings/billing", permanent: false }];
  },
};

/**
 * Source maps go to Sentry only when SENTRY_AUTH_TOKEN (with SENTRY_ORG and SENTRY_PROJECT) is
 * set, so readable stack traces are an option and a build never needs Sentry.
 */
export default process.env.SENTRY_AUTH_TOKEN
  ? withSentryConfig(nextConfig, {
      org: process.env.SENTRY_ORG,
      project: process.env.SENTRY_PROJECT,
      authToken: process.env.SENTRY_AUTH_TOKEN,
      silent: true,
      sourcemaps: { deleteSourcemapsAfterUpload: true },
      telemetry: false,
    })
  : nextConfig;
