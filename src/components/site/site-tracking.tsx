"use client";

import * as React from "react";
import { Analytics } from "@vercel/analytics/next";
import { track } from "@vercel/analytics";
import { SpeedInsights } from "@vercel/speed-insights/next";

import { SOURCE_KEYS, type Source, sourceFromParams } from "@/lib/onboarding/source";

const KEY = "fowlex.source";

/** The campaign tags this visit came with (the first page's), kept for the visit. */
function visitSource(): Source | null {
  try {
    const here = sourceFromParams(new URLSearchParams(window.location.search));
    if (here) sessionStorage.setItem(KEY, JSON.stringify(here));
    return here ?? JSON.parse(sessionStorage.getItem(KEY) ?? "null");
  } catch {
    return sourceFromParams(new URLSearchParams(window.location.search));
  }
}

/** A sign-up link with the visit's campaign tags added, so sign-up keeps where they came from. */
export function withSource(href: string, source: Source | null) {
  if (!source) return href;
  const url = new URL(href, window.location.href);
  for (const key of SOURCE_KEYS) if (source[key] && !url.searchParams.has(key)) url.searchParams.set(key, source[key]!);
  return url.toString();
}

/**
 * What the site measures, cookieless (Vercel Web Analytics and Speed Insights): clicks to sign up
 * (with the plan and interval chosen) and to WhatsApp. A sign-up link carries the visit's campaign
 * tags. One listener for the whole page: the links stay plain links that work with no script.
 */
export function SiteTracking() {
  React.useEffect(() => {
    const source = visitSource();
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]") as HTMLAnchorElement | null;
      if (!link) return;
      const url = new URL(link.href, window.location.href);
      if (url.pathname === "/auth/signup") {
        link.href = withSource(link.href, source);
        const plan = url.searchParams.get("plan");
        track("Sign-up click", {
          page: window.location.pathname,
          plan: plan ?? "none",
          interval: url.searchParams.get("interval") ?? "none",
          source: source?.utm_source ?? "none",
        });
        if (plan) track("Plan chosen", { plan, interval: url.searchParams.get("interval") ?? "monthly" });
      } else if (url.hostname === "wa.me") track("WhatsApp click", { page: window.location.pathname });
    };
    document.addEventListener("click", onClick, { capture: true });
    return () => document.removeEventListener("click", onClick, { capture: true });
  }, []);
  // Vercel serves them from /_vercel on the site's own address, so they load only when running on
  // Vercel (it sets NEXT_PUBLIC_VERCEL_ENV); anywhere else they'd 404, or load debug scripts from
  // Vercel's domain, which the content security policy refuses.
  if (!process.env.NEXT_PUBLIC_VERCEL_ENV) return null;
  return (
    <>
      <Analytics />
      <SpeedInsights />
    </>
  );
}
