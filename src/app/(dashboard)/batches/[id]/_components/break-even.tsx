import Link from "next/link";

import { Panel } from "@/components/kit";
import type { BatchCosts } from "@/lib/batches/costs";
import { breakEven } from "@/lib/batches/break-even";
import type { BatchView } from "@/lib/batches/service";
import { formatNaira } from "@/lib/money";

/** To the naira: a price to set, not an account to settle. */
const naira = (kobo: number) => formatNaira(Math.round(kobo / 100) * 100).replace(/\.00$/, "");

/**
 * The least to sell this batch's birds at, from what it has cost so far less what its birds have
 * already sold for: so a price can be set, or an offer weighed, at a glance.
 */
export function BreakEvenPanel({
  batch,
  costs,
  costsHref,
}: {
  batch: BatchView;
  costs: BatchCosts;
  /** On the overview, a way to what makes up the cost. */
  costsHref?: string;
}) {
  const b = breakEven({
    costKobo: costs.totalKobo,
    soldKobo: costs.soldKobo,
    liveBirds: batch.liveBirds,
    weightGrams: batch.totals.lastWeight?.grams ?? null,
  });
  if (b.perBirdKobo === null || costs.totalKobo === 0) return null;
  const birds = `${batch.liveBirds.toLocaleString("en-NG")} bird${batch.liveBirds === 1 ? "" : "s"}`;

  return (
    <Panel
      label="Break-even price"
      title="Break-even price"
      description="The least to sell at so everything this batch has cost so far is made back."
      actions={
        costsHref && (
          <Link href={costsHref} className="focus-ring rounded text-sm font-semibold text-brand hover:underline">
            See the costs
          </Link>
        )
      }
    >
      <div className="space-y-3 px-5 py-4">
        {b.covered ? (
          <p className="text-fg" role="status">
            Sales have already made back the {naira(costs.totalKobo)} it cost. Whatever the {birds} left sell for is
            profit.
          </p>
        ) : (
          <>
            <dl className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <dt className="text-sm text-fg-muted">A bird</dt>
                <dd className="num text-2xl font-bold text-fg-heading">{naira(b.perBirdKobo)}</dd>
              </div>
              <div>
                <dt className="text-sm text-fg-muted">A kg live weight</dt>
                <dd className="num text-2xl font-bold text-fg-heading">
                  {b.perKgKobo === null ? (
                    <span className="text-base font-semibold text-fg-muted">Weigh a few birds to see it</span>
                  ) : (
                    naira(b.perKgKobo)
                  )}
                </dd>
              </div>
            </dl>
            <p className="text-sm text-fg-muted">
              {naira(costs.totalKobo)} spent so far
              {costs.soldKobo > 0 ? `, less ${naira(costs.soldKobo)} its birds have already sold for` : ""}:{" "}
              {naira(b.toCoverKobo)} to make back from the {birds} left
              {b.perKgKobo !== null && batch.totals.lastWeight
                ? ` at ${(batch.totals.lastWeight.grams / 1000).toLocaleString("en-NG")} kg a bird`
                : ""}
              . Sell above it to make a profit.
            </p>
          </>
        )}
      </div>
    </Panel>
  );
}
