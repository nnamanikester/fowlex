"use client";

import { cn } from "@/lib/utils";
import { counted } from "@/lib/words";

import { naira } from "../plan-words";
import { type Preview } from "./helpers";

/** Each business on the plan: what it pays now and on the new terms. */
export function MoveTable({ preview }: { preview: Preview }) {
  return (
    <div className="max-h-72 overflow-y-auto rounded-xl border border-line">
      <table className="w-full text-sm">
        <caption className="sr-only">Who this affects</caption>
        <thead className="sticky top-0 bg-surface-subtle text-xs text-fg-muted">
          <tr>
            <th scope="col" className="px-3 py-2 text-left font-semibold">
              Business
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              Pays now
            </th>
            <th scope="col" className="px-3 py-2 text-right font-semibold">
              On the new terms
            </th>
          </tr>
        </thead>
        <tbody>
          {preview.businesses.map((b) => (
            <tr key={b.id} className="border-t border-line">
              <th scope="row" className="px-3 py-2 text-left font-normal">
                <span className="block text-fg">{b.name}</span>
                <span className="block text-xs text-fg-muted">
                  v{b.version}
                  {b.interval ? ` · ${b.interval} · ${counted(b.farms ?? 1, "farm")}` : " · no subscription yet"}
                  {b.hasDeal ? " · deal" : ""}
                </span>
              </th>
              <td className="num px-3 py-2 text-right text-fg-muted">{b.nowKobo == null ? "–" : naira(b.nowKobo)}</td>
              <td
                className={cn(
                  "num px-3 py-2 text-right font-semibold",
                  b.afterKobo != null && b.nowKobo != null && b.afterKobo > b.nowKobo ? "text-warning-fg" : "text-fg",
                )}
              >
                {b.afterKobo == null ? "–" : naira(b.afterKobo)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
