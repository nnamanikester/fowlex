"use client";

import * as React from "react";

import type { GuideCard } from "@/lib/help/service";
import { readSnapshot, keepSnapshot, type Snapshot } from "@/lib/offline/snapshots";
import type { Later } from "@/lib/use-later";

/** The published guides as this phone last saw them (docs/offline.md, "Settings, account and help"). */
export const GUIDES = { part: "help.guides" } as const;
const KEPT_DAY = "fowlex_help_kept";

/** Asks the service worker to keep every guide's page (and so its pictures), once a day. */
function keepGuidePages(guides: GuideCard[]) {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator) || !navigator.onLine) return;
  const today = new Date().toDateString();
  try {
    if (window.localStorage.getItem(KEPT_DAY) === today) return;
    window.localStorage.setItem(KEPT_DAY, today);
  } catch {
    // No note to keep: kept anyway.
  }
  void navigator.serviceWorker.ready
    .then((reg) => reg.active?.postMessage({ type: "warm", paths: ["/help", ...guides.map((g) => `/help/${g.slug}`)] }))
    .catch(() => undefined);
}

/**
 * The guides to show and search: the server's as they land (kept on the phone, and every guide's
 * page kept for reading); with no signal, what this phone kept, with when.
 */
export function useGuidesOnPhone(later: Later<GuideCard[]>) {
  const [kept, setKept] = React.useState<Snapshot<GuideCard[]> | null>(null);
  const landed = later.state === "landed" ? later.value : null;
  React.useEffect(() => {
    if (landed) {
      void keepSnapshot(GUIDES, landed);
      keepGuidePages(landed);
    } else if (later.state === "failed") void readSnapshot<GuideCard[]>(GUIDES).then(setKept);
  }, [landed, later.state]);
  return landed ? { guides: landed, takenAt: null } : kept ? { guides: kept.data, takenAt: kept.takenAt } : null;
}
