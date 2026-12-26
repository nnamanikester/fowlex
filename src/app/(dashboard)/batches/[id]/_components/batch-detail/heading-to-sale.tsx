"use client";

import Link from "next/link";

import { Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { PRICE_SOURCE_LABELS } from "@/lib/forecast/batch-projection";
import type { BatchProjection } from "@/lib/forecast/projections";
import { priceLabel } from "@/lib/shop/prices";
import { formatNaira } from "@/lib/money";

import { day, n } from "./helpers";
import { Kpi } from "./kpi";

/** Where the batch ends up if it carries on as it is: its sale, and the profit it leaves. */
export function HeadingToSale({ p }: { p: BatchProjection }) {
  const ahead = Math.round((p.growthRatio - 1) * 100);
  const growth = ahead === 0 ? "On its target" : `${Math.abs(ahead)}% ${ahead > 0 ? "ahead of" : "behind"} its target`;
  const priced = p.price
    ? `At ${priceLabel(p.price)}, ${PRICE_SOURCE_LABELS[p.price.source].toLowerCase()}`
    : "No price yet";
  return (
    <Panel
      title="Heading to sale"
      description="Where this batch ends up if it carries on as it is."
      actions={
        p.missing.length ? null : p.profitKobo >= 0 ? (
          <Badge tone="success">Profit</Badge>
        ) : (
          <Badge tone="danger">Loss</Badge>
        )
      }
    >
      <div className="space-y-4">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-4 sm:grid-cols-3">
          <Kpi
            label="Sells around"
            value={day(p.saleOn)}
            hint={p.daysLeft ? `In ${p.daysLeft} day${p.daysLeft === 1 ? "" : "s"}` : "Ready now"}
          />
          <Kpi label="Birds at sale" value={n(p.birdsAtSale)} hint={`${p.survivalPct}% of the ${n(p.liveBirds)} now`} />
          <Kpi label="Weight at sale" value={`${(p.weightAtSaleGrams / 1000).toFixed(2)} kg`} hint={growth} />
          <Kpi label="Sales to come" value={p.price ? formatNaira(p.salesKobo) : "–"} hint={priced} />
          <Kpi
            label="Still to spend"
            value={p.missing.includes("feed price") ? "–" : formatNaira(p.costToComeKobo)}
            hint={`${n(Math.round(p.feedKg))} kg of feed and shared costs`}
          />
          <Kpi
            label="Profit at sale"
            value={p.missing.length ? "–" : formatNaira(p.profitKobo)}
            hint={
              p.missing.length
                ? "Once it can all be priced"
                : `${formatNaira(p.incomeKobo)} in, ${formatNaira(p.costKobo)} out`
            }
          />
        </dl>
        {p.missing.length > 0 && (
          <ul className="space-y-1 border-t border-line pt-3 text-sm text-fg-muted">
            {p.missing.includes("selling price") && (
              <li>
                No price to sell at yet: add one on{" "}
                <Link href="/sales" className="focus-ring rounded-md text-brand-fg">
                  Sales
                </Link>
                , and the sales to come will show.
              </li>
            )}
            {p.missing.includes("feed price") && (
              <li>
                No feed bought yet to price the feed still needed: record a purchase in{" "}
                <Link href="/inventory" className="focus-ring rounded-md text-brand-fg">
                  Inventory
                </Link>
                .
              </li>
            )}
          </ul>
        )}
        <p className="text-xs text-fg-subtle">
          {p.fcrKnown
            ? `FCR ${p.fcr} from its own feed and weights`
            : `FCR ${p.fcr}, a typical broiler's, until it's weighed`}
          , and its own death rate so far.
        </p>
      </div>
    </Panel>
  );
}
