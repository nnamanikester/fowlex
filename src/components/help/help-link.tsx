"use client";

import * as React from "react";
import { usePathname } from "next/navigation";
import { CircleHelp, MessageCircle } from "lucide-react";

import { GuideBody } from "./markdown";
import { LinkButton } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { apiRequest } from "@/lib/auth/client";
import { contactHref } from "@/lib/help/contact-links";
import type { HelpScreen } from "@/lib/help/catalog";
import type { ScreenGuide, ScreenGuides } from "@/lib/help/screens";
import { screenOfPath } from "@/lib/help/screens";
import { cn } from "@/lib/utils";

/** Each screen's guide, asked for once and kept for a few minutes (a fix in the console shows soon). */
const KEEP_MS = 5 * 60_000;
let known: { at: number; screens: Promise<ScreenGuides> } | null = null;
function screens() {
  if (!known || Date.now() - known.at > KEEP_MS)
    known = {
      at: Date.now(),
      screens: apiRequest<{ screens: ScreenGuides }>("/api/help/screens", "GET")
        .then((r) => r.screens ?? {})
        .catch(() => {
          // Offline or refused: no links now, and ask again next time.
          known = null;
          return {};
        }),
    };
  return known.screens;
}
/** Forgets what was asked (tests). */
export const forgetHelpLinks = () => {
  known = null;
};

/**
 * "How this works": a small, quiet link on a page's header or a sheet that opens the guide for
 * that screen in a sheet (from the side on a computer, from the bottom on a phone), without
 * leaving what you were doing, with the full guide and "Contact us" a tap away. When no published
 * guide explains the screen (for this person's role), there's no link at all, never a broken one.
 */
export function HelpLink({ screen, className }: { screen: HelpScreen; className?: string }) {
  const [guide, setGuide] = React.useState<ScreenGuide | null>(null);
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    void screens().then((map) => live && setGuide(map[screen] ?? null));
    return () => {
      live = false;
    };
  }, [screen]);

  if (!guide) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={cn(
          "focus-ring inline-flex items-center gap-1.5 rounded-md text-sm font-semibold text-fg-subtle transition-colors hover:text-brand-fg",
          className,
        )}
      >
        <CircleHelp className="size-4" aria-hidden />
        How this works
      </button>
      <Sheet
        open={open}
        onClose={() => setOpen(false)}
        title={guide.title}
        subtitle={guide.summary}
        footer={
          <div className="flex flex-wrap items-center justify-between gap-2">
            <LinkButton
              href={contactHref(typeof window === "undefined" ? null : window.location.pathname)}
              variant="ghost"
              size="sm"
            >
              <MessageCircle className="size-4" aria-hidden />
              Contact us
            </LinkButton>
            <LinkButton href={`/help/${guide.slug}`} variant="secondary" size="sm">
              Open full guide
            </LinkButton>
          </div>
        }
      >
        <GuideSteps slug={guide.slug} />
      </Sheet>
    </>
  );
}

/** The link for whichever screen the current path is (a layout over several pages, like Settings). */
export function PathHelpLink({ className }: { className?: string }) {
  const screen = screenOfPath(usePathname());
  return screen ? <HelpLink key={screen} screen={screen} className={className} /> : null;
}

function GuideSteps({ slug }: { slug: string }) {
  const [body, setBody] = React.useState<string | null>(null);
  const [failed, setFailed] = React.useState(false);
  React.useEffect(() => {
    let live = true;
    apiRequest<{ guide: { body: string } }>(`/api/help/guides/${encodeURIComponent(slug)}`, "GET")
      .then((r) => live && setBody(r.guide.body))
      .catch(() => live && setFailed(true));
    return () => {
      live = false;
    };
  }, [slug]);
  if (failed)
    return <p className="text-sm text-fg-muted">The guide didn&apos;t load. Open the full guide, or try again.</p>;
  if (body === null)
    return (
      <div className="space-y-3" aria-busy="true">
        <Skeleton className="h-5 w-4/5" />
        <Skeleton className="h-5 w-3/5" />
        <Skeleton className="h-5 w-2/3" />
      </div>
    );
  return <GuideBody source={body} />;
}
