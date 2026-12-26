"use client";

import * as React from "react";
import { Check } from "lucide-react";

import { dayLabel } from "@/lib/shop/rules";
import type { Placed } from "@/lib/shop/service";

import { CallButton } from "./call-button";
import { birdsText, formatNaira } from "./helpers";

/** The order is in: what was ordered, what happens next, and a call button. */
export function Confirmation({ placed, today, onAgain }: { placed: Placed; today: string; onAgain: () => void }) {
  const heading = React.useRef<HTMLHeadingElement>(null);
  React.useEffect(() => heading.current?.focus(), []);
  const phone = /^\+234\d{10}$/.test(placed.phone)
    ? `0${placed.phone.slice(4, 7)} ${placed.phone.slice(7, 10)} ${placed.phone.slice(10)}`
    : placed.phone;
  return (
    <div className="min-h-dvh bg-canvas text-fg">
      <header className="bg-charcoal px-4 pb-14 pt-6 text-white">
        <div className="mx-auto max-w-xl">
          {/* eslint-disable-next-line @next/next/no-img-element -- an SVG logo, already the right size */}
          <img src="/brand/fowlex-logo-horizontal-reverse.svg" alt={placed.farm.name} className="h-7 w-auto" />
          <span aria-hidden className="mt-10 grid size-12 animate-pop-in place-items-center rounded-full bg-comb">
            <Check className="size-8" />
          </span>
          <h1 ref={heading} tabIndex={-1} className="mt-5 text-3xl font-extrabold tracking-tight outline-none">
            Order placed
          </h1>
          <p className="mt-2 text-lg text-white/70">
            Thank you, {placed.name.split(" ")[0]}. We&apos;ll call you on{" "}
            <span className="num whitespace-nowrap">{phone}</span> to confirm.
          </p>
        </div>
      </header>
      <main className="mx-auto max-w-xl space-y-6 px-4 py-8">
        <dl className="divide-y divide-line rounded-xl border border-line bg-surface">
          {[
            ["Order", placed.number],
            ["Birds", birdsText(placed.birds)],
            ["Day", dayLabel(placed.date, today)],
            ["How", placed.delivery ? "We deliver to you" : "You collect from the farm"],
            [placed.exact ? "Comes to" : "About", formatNaira(placed.estimateKobo)],
          ].map(([label, value]) => (
            <div key={label} className="flex justify-between gap-4 px-5 py-3.5">
              <dt className="text-fg-muted">{label}</dt>
              <dd className="num text-right font-semibold text-fg">{value}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-fg-muted">
          The final amount is worked out when your birds are weighed. You pay then, not now.
          {placed.email && ` A copy is on its way to ${placed.email}.`}
        </p>
        <div className="flex flex-col gap-2 sm:flex-row sm:justify-center">
          {placed.farm.phone && (
            <CallButton phone={placed.farm.phone} name={placed.farm.name} className="justify-center" />
          )}
          <button
            type="button"
            onClick={onAgain}
            className="focus-ring inline-flex min-h-12 items-center justify-center rounded-xl px-5 font-semibold text-brand-fg"
          >
            Order more birds
          </button>
        </div>
      </main>
    </div>
  );
}
