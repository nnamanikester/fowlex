"use client";

import * as React from "react";
import { FileText } from "lucide-react";

import type { ContractDashboard } from "@/lib/contracts/dashboard";
import { DELIVERY_LABELS, PER_UNIT } from "@/lib/contracts/rules";

import { birds, day, naira } from "./helpers";
import { Party } from "./party";

/** The agreement, laid out as it was signed: the parties, then each term as a numbered clause. */
export function Agreement({ data }: { data: ContractDashboard }) {
  const { contract: c, farm, customer } = data;
  const clauses: [string, React.ReactNode][] = [
    [
      "Price",
      <>
        <strong className="num">{naira(c.priceKobo)}</strong> {PER_UNIT[c.pricing]}
        {c.pricing === "perKg" ? ", weighed on the day of delivery." : ", whatever each one weighs."}
      </>,
    ],
    [
      "Quantity",
      c.minBirds ? (
        <>
          At least <strong className="num">{birds(c.minBirds)}</strong> a {c.minPer}.
        </>
      ) : (
        "As many birds as the buyer orders; no minimum."
      ),
    ],
    ["Deliveries", `${DELIVERY_LABELS[c.deliveryEvery]}.`],
    [
      "Payment",
      <>
        Within <strong className="num">{c.termsDays} days</strong> of each invoice.
      </>,
    ],
    [
      "Term",
      <>
        From <strong>{day(c.startDate)}</strong> to <strong>{day(c.endDate)}</strong>
        {c.terminatedOn ? `, ended early on ${day(c.terminatedOn)}` : ""}.
      </>,
    ],
    ...(c.reviewOn ? [["Price review", `The price may be reviewed on ${day(c.reviewOn)}.`] as [string, string]] : []),
    ...(c.notes ? [["Also agreed", c.notes] as [string, string]] : []),
  ];
  return (
    <article className="overflow-hidden rounded-xl border border-line bg-surface shadow-card">
      <div className="space-y-6 p-5 sm:p-6">
        <header className="space-y-1.5 text-center">
          <p className="text-sm text-fg-muted">Supply agreement</p>
          <h2 className="text-lg font-bold text-fg-heading">Broilers for {customer.name}</h2>
          <p className="font-mono text-sm text-fg-muted">{c.number}</p>
        </header>
        <div className="grid gap-4 sm:grid-cols-2">
          <Party role="Seller" name={farm.name} lines={[farm.address, farm.phone, farm.email]} />
          <Party
            role="Buyer"
            name={customer.name}
            lines={[
              customer.contactName && `Attn: ${customer.contactName}`,
              customer.address,
              customer.phone,
              customer.email,
            ]}
          />
        </div>
        <ol className="space-y-5">
          {clauses.map(([title, body], i) => (
            <li key={title} className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2">
              <span className="num pt-0.5 text-sm font-semibold text-fg-muted">{i + 1}.</span>
              <div className="space-y-1">
                <h3 className="font-semibold text-fg-heading">{title}</h3>
                <p className="text-fg">{body}</p>
              </div>
            </li>
          ))}
        </ol>
        <footer className="grid gap-6 border-t border-line pt-6 sm:grid-cols-2">
          {[farm.name, customer.name].map((who) => (
            <div key={who} className="space-y-2">
              <div className="h-10 border-b border-dashed border-line-strong" aria-hidden />
              <p className="text-sm text-fg-muted">For {who}</p>
            </div>
          ))}
          {c.document && (
            <a
              href={c.document.url}
              target="_blank"
              rel="noreferrer"
              className="focus-ring inline-flex items-center gap-2 rounded-lg text-sm font-semibold text-brand-fg hover:underline sm:col-span-2"
            >
              <FileText className="size-4" aria-hidden /> The signed copy{c.document.name ? `: ${c.document.name}` : ""}
            </a>
          )}
        </footer>
      </div>
    </article>
  );
}
