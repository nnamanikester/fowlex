"use client";

import { Phone } from "lucide-react";

import { priceEstimate, priceLabel } from "@/lib/shop/prices";
import { dayLabel } from "@/lib/shop/rules";
import type { Offer } from "@/lib/shop/service";

import { formatNaira, kg } from "./helpers";

/** The supply board: what's ready, how heavy and what it costs, in the farm's own colours. */
export function Board({ offer, today }: { offer: Offer; today: string }) {
  const next = offer.days.find((d) => d.birds > offer.readyNow);
  const [only] = offer.prices.length === 1 ? offer.prices : [];
  const cheapest = Math.min(...offer.prices.map((p) => priceEstimate(p, 1, offer.weightGrams)));
  const orderable = offer.days[offer.days.length - 1]?.birds ?? 0;
  return (
    <header className="bg-charcoal text-white">
      <div className="mx-auto max-w-5xl px-4 pb-10 pt-6 sm:pb-14">
        <div className="flex items-center justify-between gap-3">
          {/* eslint-disable-next-line @next/next/no-img-element -- an SVG logo, already the right size */}
          <img src="/brand/fowlex-logo-horizontal-reverse.svg" alt={offer.farm.name} className="h-7 w-auto" />
          {offer.farm.phone && (
            <a
              href={`tel:${offer.farm.phone.replace(/\s/g, "")}`}
              className="focus-ring inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm text-white/80 hover:text-white"
            >
              <Phone className="size-4" aria-hidden /> {offer.farm.phone}
            </a>
          )}
        </div>
        <h1 className="mt-10 max-w-2xl text-3xl font-extrabold leading-tight sm:text-4xl tracking-tight">
          {offer.readyNow > 0 ? (
            <>
              <span className="num text-[rgb(var(--comb-on-dark))]">{offer.readyNow.toLocaleString("en-NG")}</span>{" "}
              broilers ready today
            </>
          ) : offer.days[0] ? (
            <>
              Broilers ready from{" "}
              {dayLabel(offer.days[0].date, today).toLowerCase() === "tomorrow"
                ? "tomorrow"
                : dayLabel(offer.days[0].date, today)}
            </>
          ) : (
            "Fresh broilers, straight from the farm"
          )}
        </h1>
        <p className="mt-3 max-w-xl text-lg text-white/70">
          From {offer.farm.name}. Order here in a minute; we call you to confirm.
        </p>
        <dl className="mt-8 grid max-w-2xl grid-cols-3 border-t border-white/15">
          {[
            ["Each bird", `about ${kg(offer.weightGrams)}`],
            only ? ["Price", priceLabel(only)] : ["Prices", `from ${formatNaira(cheapest)} a bird`],
            only?.pricing === "perKg"
              ? ["A bird comes to", `about ${formatNaira(cheapest)}`]
              : ["To order", `${orderable.toLocaleString("en-NG")} birds`],
          ].map(([label, value]) => (
            <div
              key={label}
              className="min-w-0 border-r border-white/15 py-4 pr-3 last:border-r-0 [&:not(:first-child)]:pl-3 sm:pr-5 [&:not(:first-child)]:sm:pl-5"
            >
              <dt className="text-xs text-white/60 sm:text-sm">{label}</dt>
              <dd className="num mt-1 text-base font-bold [overflow-wrap:anywhere] sm:text-xl">{value}</dd>
            </div>
          ))}
        </dl>
        {next && offer.readyNow > 0 && (
          <p className="mt-3 text-sm text-white/60">
            {(next.birds - offer.readyNow).toLocaleString("en-NG")} more from {dayLabel(next.date, today)}.
          </p>
        )}
      </div>
    </header>
  );
}
