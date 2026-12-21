"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { ChevronRight, ClipboardCheck, Trash2 } from "lucide-react";

import { counted } from "../count/_components/store-count";
import { Field } from "@/components/auth";
import { ListPager } from "@/components/tables/list-params";
import { Panel } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Sheet } from "@/components/ui/sheet";
import { apiRequest } from "@/lib/auth/client";
import { formatRange } from "@/lib/dates";
import type { CountLineView, CountView } from "@/lib/inventory/counts";
import { formatNaira } from "@/lib/money";
import type { Paged } from "@/lib/paging";
import { useAction } from "@/lib/use-action";

const day = (d: string) => formatRange({ from: d, to: d });
type Extra = {
  extra: "bought" | "miscounted";
  unitCostKobo: number | null;
  paidBy: "cash" | "transfer" | "pos" | "later";
};

/**
 * Store counts waiting for an owner or manager: who counted, when, and how many things differed.
 * Each opens to check the differences and put the stock right, a page at a time (`param` keeps the
 * page in the address). Nothing when none are waiting.
 */
export function CountsToCheck({ counts, param = "counts" }: { counts: Paged<CountView>; param?: string }) {
  const [open, setOpen] = React.useState<CountView | null>(null);
  if (!counts.total) return null;
  return (
    <>
      <Panel
        title={
          <span className="flex items-center gap-2">
            <ClipboardCheck className="size-4 text-info-fg" aria-hidden /> Store counts to check
          </span>
        }
        description="Counted on the shelves: check the differences, then put the stock right."
        flush
      >
        <ul className="divide-y divide-line">
          {counts.rows.map((c) => {
            const differ = c.lines.filter((l) => l.difference !== 0).length;
            return (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setOpen(c)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block font-semibold text-fg">
                      {c.countedByName || "Someone"} counted {c.lines.length}{" "}
                      {c.lines.length === 1 ? "thing" : "things"} on {day(c.date)}
                    </span>
                    <span className="block text-sm text-fg-muted">
                      {differ
                        ? `${differ} ${differ === 1 ? "differs" : "differ"} from what Fowlex has`
                        : "Everything matches"}
                    </span>
                  </span>
                  <ChevronRight className="size-4 shrink-0 text-fg-subtle" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
        <div className="px-5 py-3 empty:hidden">
          <ListPager page={counts.page} size={counts.size} total={counts.total} param={param} />
        </div>
      </Panel>
      {open && <CountReview count={open} onClose={() => setOpen(null)} />}
    </>
  );
}

/**
 * One count, checked: each thing that differs, missing (it comes off stock) or more than expected
 * (bought and never recorded, which goes into spending, or miscounted before). Then put right, or
 * thrown away.
 */
function CountReview({ count, onClose }: { count: CountView; onClose: () => void }) {
  const router = useRouter();
  const action = useAction();
  const differing = count.lines.filter((l) => l.difference !== 0);
  const matched = count.lines.length - differing.length;
  const [extras, setExtras] = React.useState<Record<string, Extra>>(() =>
    Object.fromEntries(
      differing
        .filter((l) => l.difference > 0)
        .map((l) => [l.itemId, { extra: "bought", unitCostKobo: null, paidBy: "cash" } satisfies Extra]),
    ),
  );
  const setExtra = (id: string, change: Partial<Extra>) => setExtras((e) => ({ ...e, [id]: { ...e[id], ...change } }));
  const done = (message: string) => {
    onClose();
    router.refresh();
    return message;
  };

  return (
    <Sheet
      open
      onClose={() => !action.busy && onClose()}
      title="Check the count"
      subtitle={`${count.countedByName || "Someone"}, ${day(count.date)}`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={action} />
          <Button
            size="lg"
            fullWidth
            loading={action.isPending("apply")}
            disabled={action.busy}
            onClick={() =>
              void action.run(
                () =>
                  apiRequest(`/api/inventory/counts/${count.id}/apply`, "POST", {
                    version: count.version,
                    extras,
                  }),
                {
                  key: "apply",
                  success: () => done(differing.length ? "The stock is put right from the count." : "Count checked."),
                },
              )
            }
          >
            <ClipboardCheck /> {differing.length ? "Put the stock right" : "Mark as checked"}
          </Button>
          <Button
            changes
            variant="ghost"
            fullWidth
            className="text-danger-fg"
            loading={action.isPending("discard")}
            disabled={action.busy}
            onClick={() =>
              void action.run(
                () => apiRequest(`/api/inventory/counts/${count.id}/discard`, "POST", { version: count.version }),
                { key: "discard", success: () => done("Count thrown away. Nothing changed.") },
              )
            }
          >
            <Trash2 /> Throw this count away
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        {differing.length ? (
          <ul className="space-y-4">
            {differing.map((l) => (
              <li
                key={l.itemId}
                className="space-y-3 rounded-xl border border-line p-4"
                data-field={`extras.${l.itemId}`}
              >
                <Line line={l} />
                {l.difference > 0 && (
                  <div className="space-y-3">
                    <Segmented
                      label={`Where the extra ${l.name} came from`}
                      className="w-full"
                      value={extras[l.itemId].extra}
                      onChange={(extra) => setExtra(l.itemId, { extra })}
                      options={[
                        { value: "bought", label: "Bought, not recorded" },
                        { value: "miscounted", label: "Miscounted before" },
                      ]}
                    />
                    {extras[l.itemId].extra === "bought" ? (
                      <>
                        <Field
                          id={`cost-${l.itemId}`}
                          label={`What one ${l.unit} cost`}
                          error={action.fieldError(`extras.${l.itemId}`)}
                        >
                          {(a11y) => (
                            <MoneyInput
                              {...a11y}
                              value={extras[l.itemId].unitCostKobo}
                              onChange={(unitCostKobo) => setExtra(l.itemId, { unitCostKobo })}
                              placeholder="18,000.00"
                            />
                          )}
                        </Field>
                        <Segmented
                          label={`How the ${l.name} was paid`}
                          className="w-full"
                          value={extras[l.itemId].paidBy}
                          onChange={(paidBy) => setExtra(l.itemId, { paidBy })}
                          options={[
                            { value: "cash", label: "Cash" },
                            { value: "transfer", label: "Transfer" },
                            { value: "pos", label: "POS" },
                            { value: "later", label: "Still owed" },
                          ]}
                        />
                        {extras[l.itemId].unitCostKobo ? (
                          <p className="text-sm text-fg-muted">
                            {formatNaira(Math.round(l.difference * extras[l.itemId].unitCostKobo!))} goes into spending.
                          </p>
                        ) : null}
                      </>
                    ) : (
                      <p className="text-sm text-fg-muted">The stock is put right with no spending.</p>
                    )}
                  </div>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-fg">Everything counted matches what Fowlex has. Nothing to change.</p>
        )}
        {matched > 0 && differing.length > 0 && (
          <p className="text-sm text-fg-muted">
            {matched} {matched === 1 ? "other thing matches" : "other things match"} what Fowlex has.
          </p>
        )}
      </div>
    </Sheet>
  );
}

function Line({ line }: { line: CountLineView }) {
  const short = line.difference < 0;
  return (
    <div className="space-y-1">
      <p className="font-semibold text-fg">{line.name}</p>
      <p className="text-sm text-fg-muted">
        Counted {counted(line, line.counted)}; Fowlex had {counted(line, line.expected)}.
      </p>
      <p className={short ? "text-sm font-semibold text-danger-fg" : "text-sm font-semibold text-warning-fg"}>
        {short
          ? `${counted(line, -line.difference)} missing: it comes off stock.`
          : `${counted(line, line.difference)} more than expected.`}
      </p>
    </div>
  );
}
