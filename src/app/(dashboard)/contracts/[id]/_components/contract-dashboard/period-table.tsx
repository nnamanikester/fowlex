"use client";

import * as React from "react";

import { Badge } from "@/components/ui/badge";
import type { ContractDashboard } from "@/lib/contracts/dashboard";

import { short } from "./helpers";
/** Every period that has started: promised, ordered, delivered, and who fell short. */
export function PeriodTable({
  periods,
  label,
  unit,
}: {
  periods: ContractDashboard["fulfilment"]["periods"];
  label: (start: string, i: number) => string;
  unit: string;
}) {
  const [all, setAll] = React.useState(false);
  const started = periods.map((p, i) => ({ ...p, i })).filter((p) => p.state !== "future");
  if (!started.length) return null;
  const shown = all ? started : started.slice(-6);
  return (
    <div className="mt-6 space-y-3 border-t border-line pt-5">
      <div className="-mx-5 overflow-x-auto px-5">
        <table className="w-full min-w-[34rem] text-sm">
          <caption className="sr-only">Each {unit} so far</caption>
          <thead>
            <tr className="border-b border-line text-left text-xs text-fg-muted">
              <th scope="col" className="py-2.5 pr-3 font-semibold">
                {unit === "month" ? "Month" : "Week"}
              </th>
              <th scope="col" className="py-2.5 pr-3 text-right font-semibold">
                Promised
              </th>
              <th scope="col" className="py-2.5 pr-3 text-right font-semibold">
                Ordered
              </th>
              <th scope="col" className="py-2.5 pr-3 text-right font-semibold">
                Delivered
              </th>
              <th scope="col" className="py-2.5 font-semibold">
                How it went
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {shown.map((p) => (
              <tr key={p.start}>
                <td className="py-3 pr-3">
                  <span className="block font-semibold text-fg">{label(p.start, p.i)}</span>
                  <span className="num block text-xs text-fg-muted">
                    {short(p.start)} to {short(p.end)}
                  </span>
                </td>
                <td className="num py-3 pr-3 text-right text-fg">{p.promised ?? "None"}</td>
                <td className="num py-3 pr-3 text-right text-fg">{p.ordered}</td>
                <td className="num py-3 pr-3 text-right font-semibold text-fg-heading">{p.delivered}</td>
                <td className="py-3">
                  {p.state === "current" ? (
                    <Badge tone="info">Running now</Badge>
                  ) : p.farmShort ? (
                    <Badge tone="danger">We were {p.farmShort} short</Badge>
                  ) : p.customerShort ? (
                    <Badge tone="warning">They ordered {p.customerShort} under</Badge>
                  ) : (
                    <Badge tone="success">Kept</Badge>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {started.length > 6 && (
        <button
          type="button"
          onClick={() => setAll((a) => !a)}
          className="focus-ring rounded text-sm font-semibold text-brand-fg hover:underline"
        >
          {all ? "Show the last 6" : `Show all ${started.length} ${unit}s`}
        </button>
      )}
    </div>
  );
}
