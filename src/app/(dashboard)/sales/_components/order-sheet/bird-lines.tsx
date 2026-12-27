"use client";

import * as React from "react";
import { Plus, X } from "lucide-react";
import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { formatNaira } from "@/lib/money";
import { kg, lineAmount } from "@/lib/sales/rules";
import { decimalText } from "@/lib/numbers";

import type { OrderSheetState } from "./use-order-sheet";
import { nextKey, toGrams } from "./helpers"; /** The birds: a line a batch, with how many and their weight. */
export function BirdLines({ s }: { s: OrderSheetState }) {
  const { batchFor, setRows, rows, pricing, price, lines, estimate, priced, lineError, batches } = s;
  return (
    <section className="space-y-3">
      <h3 className="text-sm font-semibold text-fg">Birds</h3>
      {rows.map((r, i) => {
        const b = batchFor(r.batchId);
        const short = b && lines[i].birds > b.liveBirds;
        return (
          <div key={r.key} className="space-y-3 rounded-xl border border-line p-3">
            <div className="flex items-end gap-2">
              <Field id={`lines.${i}.batchId`} label="From batch" error={lineError(i, "batchId")}>
                {(a11y) => (
                  <Select
                    {...a11y}
                    value={r.batchId}
                    onChange={(e) =>
                      setRows((list) => list.map((x) => (x.key === r.key ? { ...x, batchId: e.target.value } : x)))
                    }
                  >
                    <option value="">Choose the batch</option>
                    {batches.map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.code} · {x.liveBirds.toLocaleString("en-NG")} birds
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              {rows.length > 1 && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label={`Remove line ${i + 1}`}
                  onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
                >
                  <X />
                </Button>
              )}
            </div>
            <div className="grid grid-cols-2 gap-3">
              <Field
                id={`lines.${i}.birds`}
                label="Birds"
                error={
                  lineError(i, "birds") ?? (short ? `Only ${b!.liveBirds.toLocaleString("en-NG")} left` : undefined)
                }
              >
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="numeric"
                    className="num"
                    placeholder="200"
                    value={r.birds}
                    onChange={(e) =>
                      setRows((list) =>
                        list.map((x) =>
                          x.key === r.key ? { ...x, birds: e.target.value.replace(/\D/g, "").slice(0, 7) } : x,
                        ),
                      )
                    }
                  />
                )}
              </Field>
              <Field
                id={`lines.${i}.weightGrams`}
                label="Total weight (kg)"
                error={lineError(i, "weightGrams")}
                hint={
                  pricing === "perKg" && !toGrams(r.kg) && r.batchId && Number(r.birds)
                    ? `Not weighed: about ${kg(estimate(lines[i]))}`
                    : "Optional"
                }
              >
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="decimal"
                    className="num"
                    placeholder="440"
                    value={r.kg}
                    onChange={(e) =>
                      setRows((list) =>
                        list.map((x) => (x.key === r.key ? { ...x, kg: decimalText(e.target.value).slice(0, 9) } : x)),
                      )
                    }
                  />
                )}
              </Field>
            </div>
            {price ? (
              <p className="num text-right text-sm text-fg-muted">
                {pricing === "perKg" && !lines[i].weightGrams
                  ? `About ${formatNaira(lineAmount(priced(lines[i])))}`
                  : formatNaira(lineAmount(lines[i]))}
              </p>
            ) : null}
          </div>
        );
      })}
      <Button
        variant="secondary"
        size="sm"
        disabled={rows.length >= 20}
        reason="That's the most lines on one order."
        onClick={() => setRows((list) => [...list, { key: nextKey(), batchId: "", birds: "", kg: "" }])}
      >
        <Plus /> Birds from another batch
      </Button>
    </section>
  );
}
