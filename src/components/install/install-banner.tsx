"use client";

import * as React from "react";
import { usePathname, useRouter } from "next/navigation";

import { useInstallFlow } from "./install";
import { Button } from "@/components/ui/button";
import { apiRequest } from "@/lib/auth/client";
import { countVisit, KEYS, readKey, runningInstalled, snoozedUntil, writeKey } from "@/lib/install/client";
import { AFTER_LOG, afterLogShows, bannerShows, snoozeUntil } from "@/lib/install/detect";
import { WHY } from "@/lib/install/steps";
import { useWorkspace } from "@/lib/workspace";
import { cn } from "@/lib/utils";

/** What this phone remembers for the nudge, read once when it's first drawn in the browser. */
type Memory = { now: number; visits: number; snoozedUntil: number | null; shownOn: string | null };
const remember = (): Memory | null =>
  typeof window === "undefined"
    ? null
    : {
        now: Date.now(),
        visits: countVisit(),
        snoozedUntil: snoozedUntil(),
        shownOn: readKey("sessionStorage", KEYS.shownOn),
      };

/**
 * A small, calm nudge to put Fowlex on the home screen, for people on a phone who haven't (and
 * never opened it from one). On a later visit only, never on the first page of a visit, never in a
 * flow (the daily log, the store count), at most once a visit, and "Not now" hides it for 14 days.
 * It sits in the page, so it never covers the tab bar.
 *
 * `placement="after-log"` is the same card on the daily log's "Saved" screen: the farm hands live
 * on the log, and the end of a log is the calm moment to ask.
 */
export function InstallBanner({ placement = "page" }: { placement?: "page" | "after-log" }) {
  const pathname = usePathname();
  const { me } = useWorkspace();
  const flow = useInstallFlow();
  const [memory, setMemory] = React.useState<Memory | null>(remember);
  // Pages opened in this visit, counted as the path changes (the shell stays as pages change).
  const [pages, setPages] = React.useState({ path: pathname, count: 1 });
  if (pages.path !== pathname) setPages({ path: pathname, count: pages.count + 1 });

  const where = placement === "after-log" ? AFTER_LOG : pathname;
  const state = memory && {
    env: flow.install?.env ?? null,
    known: !!me.onHomeScreen,
    now: memory.now,
    snoozedUntil: memory.snoozedUntil,
    visits: memory.visits,
    shownOn: memory.shownOn,
  };
  const shows =
    !!state &&
    flow.available &&
    (placement === "after-log" ? afterLogShows(state) : bannerShows({ ...state, pages: pages.count, path: pathname }));

  // Shown here: this visit, it shows nowhere else.
  if (shows && memory && memory.shownOn === null) setMemory({ ...memory, shownOn: where });
  React.useEffect(() => {
    if (shows) writeKey("sessionStorage", KEYS.shownOn, where);
  }, [shows, where]);

  if (!shows) return flow.sheet;

  function notNow() {
    const until = snoozeUntil(Date.now());
    writeKey("localStorage", KEYS.snooze, String(until));
    setMemory((m) => m && { ...m, snoozedUntil: until });
  }

  return (
    <>
      <section
        aria-label="Add Fowlex to your home screen"
        className={cn(
          "ob-item flex gap-3.5 rounded-2xl border border-line bg-surface p-4 shadow-card",
          placement === "page" && "mx-auto mb-5 w-full max-w-[72rem]",
          placement === "after-log" && "text-left",
        )}
      >
        {/* eslint-disable-next-line @next/next/no-img-element -- the app's own icon, as the home screen shows it */}
        <img src="/icons/icon-192.png" alt="" className="size-11 shrink-0 rounded-xl shadow-card" />
        <div className="min-w-0 flex-1 space-y-3">
          <div>
            <p className="text-[15px] font-bold text-fg-heading">
              {flow.guide.kind === "prompt" ? "Install Fowlex on this phone" : "Put Fowlex on your home screen"}
            </p>
            <p className="text-sm leading-5 text-fg-muted">{WHY}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button changes={false} size="sm" onClick={() => void flow.start()}>
              {flow.guide.kind === "prompt" ? "Install Fowlex" : "Show me how"}
            </Button>
            <Button size="sm" variant="ghost" onClick={notNow}>
              Not now
            </Button>
          </div>
        </div>
      </section>
      {flow.sheet}
    </>
  );
}

/**
 * Opened from the home screen: says so once (Account.homeScreenAt, a fact, never a click), so the
 * getting-started item ticks and the nudges stop on every phone. Then the page is drawn again with it.
 */
export function ReportHomeScreen({ known }: { known: boolean }) {
  const router = useRouter();
  React.useEffect(() => {
    if (known || !runningInstalled() || readKey("sessionStorage", KEYS.reported)) return;
    writeKey("sessionStorage", KEYS.reported, "1");
    apiRequest("/api/home-screen", "POST")
      .then(() => router.refresh())
      // Not now (no signal): the next opening says it again.
      .catch(() => writeKey("sessionStorage", KEYS.reported, ""));
  }, [known, router]);
  return null;
}
