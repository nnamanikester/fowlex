"use client";

import { type Price } from "@/lib/billing/price";

import { money } from "./helpers";

export function PriceLines({ price, caption }: { price: Price; caption: string }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">{caption}</caption>
      <tbody className="divide-y divide-line">
        {price.lines.map((line) => (
          <tr key={line.kind}>
            <th scope="row" className="py-1.5 text-left font-normal text-fg-muted">
              {line.label}
            </th>
            <td className="num py-1.5 text-right text-fg">{money(line.amount)}</td>
          </tr>
        ))}
        <tr>
          <th scope="row" className="py-1.5 text-left font-semibold text-fg">
            Total
          </th>
          <td className="num py-1.5 text-right font-bold text-fg-heading">{money(price.total)}</td>
        </tr>
      </tbody>
    </table>
  );
}
