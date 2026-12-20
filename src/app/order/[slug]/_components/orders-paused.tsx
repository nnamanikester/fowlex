import { PauseCircle } from "lucide-react";

/**
 * The order page while the business only reads (its Fowlex subscription isn't paid): no new
 * orders, said plainly, and what to do instead. Nothing about Fowlex's billing: that's the farm's
 * business, not its customers'.
 */
export function OrdersPaused({ name, phone }: { name: string; phone?: string | null }) {
  return (
    <main className="grid min-h-dvh place-items-center bg-canvas px-4 text-center">
      <div className="max-w-sm space-y-3">
        <span className="mx-auto grid size-12 place-items-center rounded-xl bg-surface-muted text-fg-muted" aria-hidden>
          <PauseCircle className="size-6" />
        </span>
        <h1 className="text-2xl font-bold text-fg-heading">{name} isn&apos;t taking orders here right now</h1>
        <p className="text-fg-muted">
          Please contact them directly to order
          {phone ? (
            <>
              {" "}
              on{" "}
              <a href={`tel:${phone.replace(/\s+/g, "")}`} className="font-semibold text-fg underline">
                {phone}
              </a>
            </>
          ) : null}
          .
        </p>
      </div>
    </main>
  );
}
