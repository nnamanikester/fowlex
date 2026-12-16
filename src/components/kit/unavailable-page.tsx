import * as React from "react";
import { PauseCircle } from "lucide-react";

/**
 * What a business's customers see on its pay link or order page while Fowlex has suspended it
 * (src/lib/businesses/standing.ts): calm, no blame, and what to do instead.
 */
export function UnavailablePage({ name }: { name: string }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 text-center">
      <div className="max-w-sm space-y-3">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-surface-muted text-fg-muted" aria-hidden>
          <PauseCircle className="size-6" />
        </span>
        <h1 className="text-2xl font-bold text-fg-heading">{name} isn&apos;t available here right now</h1>
        <p className="text-fg-muted">
          Payments and orders through Fowlex are paused for {name}. Please contact them directly.
        </p>
      </div>
    </main>
  );
}
