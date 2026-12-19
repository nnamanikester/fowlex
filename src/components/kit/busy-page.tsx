import * as React from "react";
import { Clock } from "lucide-react";

import { waitWords } from "@/lib/rate-limit/words";

/**
 * What a public page shows someone who opened it many times in a few minutes (src/lib/rate-limit):
 * no blame, and when it opens again.
 */
export function BusyPage({ retryAfter }: { retryAfter: number }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 text-center">
      <div className="max-w-sm space-y-3">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-surface-muted text-fg-muted" aria-hidden>
          <Clock className="size-6" />
        </span>
        <h1 className="text-2xl font-bold text-fg-heading">This page was opened a lot just now</h1>
        <p className="text-fg-muted">To keep it safe, it rests for a little while. {waitWords(retryAfter)}</p>
      </div>
    </main>
  );
}
