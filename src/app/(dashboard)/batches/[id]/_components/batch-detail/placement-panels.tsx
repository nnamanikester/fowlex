"use client";

import Link from "next/link";

import { ChicksExpense } from "../costs-tab";
import { Panel } from "@/components/kit";
import { endOfLayOn, pointOfLayOn, targetDate } from "@/lib/batches/rules";
import type { BatchCosts } from "@/lib/batches/costs";
import type { BatchView } from "@/lib/batches/service";
import { formatNaira } from "@/lib/money";

import { Breeding } from "./breeding";
import { Fact } from "./fact";
import { day, n } from "./helpers";

/** The overview's placement and its targets (or, for a layer, its laying). */
export function PlacementPanels({
  batch: b,
  layer,
  costs,
  canSpend,
}: {
  batch: BatchView;
  layer: boolean;
  costs: BatchCosts | null;
  canSpend: boolean;
}) {
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Placement">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          <Fact label="Placed on" value={day(b.placedOn)} />
          <Fact
            label="House"
            value={
              <Link
                href={`/batches/houses/${b.houseId}`}
                className="focus-ring rounded font-medium text-brand-fg underline-offset-4 hover:underline"
              >
                {b.houseName}
              </Link>
            }
          />
          <Fact label="Chicks delivered" value={n(b.delivered)} />
          <Fact label="Dead on arrival" value={n(b.deadOnArrival)} />
          <Fact label="Free extras" value={n(b.freeExtras)} />
          <Fact label="Placed alive" value={n(b.placed)} />
          {b.shortfall > 0 && <Fact label="Short from the hatchery" value={`${n(b.shortfall)} chicks owed to you`} />}
          <Fact label="Price per chick" value={formatNaira(b.pricePerChickKobo)} />
          <Fact label={`Chicks cost (${n(b.paid)} paid)`} value={formatNaira(b.chickCostKobo)} />
          <Fact
            label="Hatchery"
            value={
              b.supplierId ? (
                <Link href={`/suppliers/${b.supplierId}`} className="focus-ring rounded-md text-brand-fg">
                  {b.supplierName}
                </Link>
              ) : (
                b.supplierName || "–"
              )
            }
          />
          {costs && <Fact label="Chicks expense" value={<ChicksExpense batch={b} canRecord={canSpend} />} />}
          <Fact label="Age when placed" value={b.ageAtPlacementDays ? `${b.ageAtPlacementDays} days` : "Day-old"} />
        </dl>
      </Panel>
      <Panel title={layer ? "Laying" : "Targets"}>
        <dl className="grid grid-cols-2 gap-x-4 gap-y-3 text-sm">
          {layer ? (
            <>
              <Fact label="Point of lay" value={`${Math.round((b.pointOfLayAgeDays / 7) * 10) / 10} weeks old`} />
              <Fact label="Around" value={day(pointOfLayOn(b))} />
              <Fact label="Laying for" value={`${b.layWeeks} weeks`} />
              <Fact label="Until" value={day(endOfLayOn(b))} />
            </>
          ) : (
            <>
              <Fact
                label="Sell at"
                value={`${b.targetSellAgeDays} days (${Math.round((b.targetSellAgeDays / 7) * 10) / 10} weeks)`}
              />
              <Fact label="Around" value={day(targetDate(b))} />
              <Fact label="Target weight" value={`${(b.targetWeightGrams / 1000).toFixed(2)} kg`} />
            </>
          )}
          <Fact label="Breed" value={b.breed} />
        </dl>
        {layer && b.breeder && <Breeding batch={b} />}
        {b.notes && (
          <p className="mt-4 whitespace-pre-line border-t border-line pt-3 text-sm text-fg-muted">{b.notes}</p>
        )}
      </Panel>
    </div>
  );
}
