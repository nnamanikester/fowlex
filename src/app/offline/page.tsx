import type { Metadata } from "next";

import { OfflineActions } from "./offline-actions";

export const metadata: Metadata = { title: "Offline" };

/**
 * What the app shows for a page it hasn't kept for offline: say so, and point to what works.
 * Kept by the service worker when it's installed, so it opens with no signal at all.
 */
export default function OfflinePage() {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 text-center">
      <div className="max-w-sm space-y-3">
        <h1 className="text-2xl font-bold text-fg-heading">No signal</h1>
        <p className="text-fg-muted">
          This page hasn&apos;t been opened on this phone yet, so it can&apos;t show offline. Pages you&apos;ve opened
          before still work, and anything you record is kept here and sent when the signal is back.
        </p>
        <OfflineActions />
      </div>
    </main>
  );
}
