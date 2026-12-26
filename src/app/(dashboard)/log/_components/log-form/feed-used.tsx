"use client";

import Link from "next/link";

import { Field } from "@/components/auth";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { BagLevel } from "@/components/ui/bag-level";
import { Stepper } from "@/components/ui/stepper";
import { DecimalInput } from "@/components/ui/decimal-input";
import { bagWords, bags, FEED_TYPES, suggestedFeed } from "@/lib/logs/rules";

import { type LogFormModel } from "./log-form-actions";

/** The feed used, in kg or by bags opened and how full the open bag is. */
export function FeedUsed({ m }: { m: LogFormModel }) {
  const {
    feeds,
    over,
    age,
    feedLeft,
    before,
    feedCounted,
    values,
    setValues,
    bagKg,
    bagUse,
    feedKg,
    overStock,
    show,
    set,
  } = m;
  return (
    <>
      {feedCounted && !(values.feedKg > 0 || values.feedItemId) ? (
        <section className="space-y-1">
          <h2 className="text-sm font-semibold text-fg">Feed</h2>
          <p className="text-sm text-fg-muted">
            Feed is counted in the store, so it isn&apos;t logged here: say what&apos;s left when you count, and
            it&apos;s shared across the batches. To log a feed every day instead, open it in{" "}
            <Link href="/inventory" className="font-semibold text-brand-fg underline-offset-4 hover:underline">
              Inventory
            </Link>
            .
          </p>
        </section>
      ) : (
        <fieldset className="min-w-0 space-y-4">
          {/* The legend names the group, so it's its first child; the visible title sits beside the switch. */}
          <legend className="sr-only">Feed used{over}</legend>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm font-semibold text-fg" aria-hidden>
              Feed used{over}
            </span>
            <Segmented
              label="Feed counted in"
              value={values.feedSource}
              onChange={(source) =>
                setValues((v) => ({
                  ...v,
                  feedSource: source,
                  feedBags: source === "bags" ? (v.feedBags ?? 0) : null,
                  bagLeftBefore: source === "bags" ? (v.bagLeftBefore ?? before) : null,
                  bagLeft: source === "bags" ? v.bagLeft : null,
                }))
              }
              options={[
                { value: "kg", label: "In kg" },
                { value: "bags", label: "In bags" },
              ]}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            {values.feedSource === "kg" ? (
              <Field
                id="feedKg"
                label={`Feed used (kg)${over}`}
                error={show("feedKg")}
                hint={
                  overStock
                    ? `More than the ${feedLeft(values.feedItemId)!.replace(/ left$/, "")} in store. Record the feed bought in Spend money, so what it cost counts.`
                    : Number.isFinite(values.feedKg) && values.feedKg > 0
                      ? `= ${bags(values.feedKg)}`
                      : "25 kg a bag"
                }
              >
                {(a11y) => (
                  <DecimalInput
                    {...a11y}
                    className="num h-14 text-xl"
                    placeholder="0"
                    decimals={1}
                    value={Number.isFinite(values.feedKg) ? values.feedKg : null}
                    onValueChange={(n) => set("feedKg", n ?? Number.NaN)}
                  />
                )}
              </Field>
            ) : (
              <Field
                id="feedBags"
                label="New bags opened"
                error={show("feedBags")}
                hint={
                  overStock
                    ? `More than the ${feedLeft(values.feedItemId)!.replace(/ left$/, "")} in store. Record the feed bought in Spend money, so what it cost counts.`
                    : `${bagKg} kg a bag`
                }
              >
                {(a11y) => (
                  <Stepper
                    id={a11y.id}
                    label="Bag"
                    value={values.feedBags ?? 0}
                    onChange={(n) => set("feedBags", n)}
                    invalid={a11y["aria-invalid"]}
                    describedBy={a11y["aria-describedby"]}
                  />
                )}
              </Field>
            )}
            {feeds.length ? (
              <Field id="feedItemId" label="Feed" error={show("feedItemId")} hint={feedLeft(values.feedItemId)}>
                {(a11y) => (
                  <Select
                    {...a11y}
                    className="h-14"
                    value={values.feedItemId ?? ""}
                    onChange={(e) => {
                      const item = feeds.find((f) => f.id === e.target.value);
                      setValues((v) => ({
                        ...v,
                        feedItemId: item?.id ?? null,
                        feedType: item?.name ?? suggestedFeed(age),
                      }));
                    }}
                  >
                    {feeds
                      .filter((f) => f.logDaily || f.id === values.feedItemId)
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
            ) : (
              <Field id="feedType" label="Feed" error={show("feedType")}>
                {(a11y) => (
                  <Select
                    {...a11y}
                    className="h-14"
                    value={values.feedType}
                    onChange={(e) => set("feedType", e.target.value)}
                  >
                    {[...new Set([...FEED_TYPES, values.feedType].filter(Boolean))].map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
          </div>
          {values.feedSource === "bags" && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field
                id="bagLeftBefore"
                label="The open bag at the start"
                error={show("bagLeftBefore")}
                hint={before !== null && values.bagLeftBefore === before ? "Where the last log left it" : undefined}
              >
                {(a11y) => (
                  <BagLevel
                    id={a11y.id}
                    label="How full was the open bag at the start?"
                    value={values.bagLeftBefore}
                    onChange={(n) => set("bagLeftBefore", n)}
                    invalid={a11y["aria-invalid"]}
                    describedBy={a11y["aria-describedby"]}
                  />
                )}
              </Field>
              <Field id="bagLeft" label="The open bag now" error={show("bagLeft")}>
                {(a11y) => (
                  <BagLevel
                    id={a11y.id}
                    label="How full is the open bag now?"
                    value={values.bagLeft}
                    onChange={(n) => set("bagLeft", n)}
                    invalid={a11y["aria-invalid"]}
                    describedBy={a11y["aria-describedby"]}
                  />
                )}
              </Field>
              {bagUse !== null && bagUse >= 0 && (
                <p className="num text-sm font-semibold text-fg sm:col-span-2" aria-live="polite">
                  Used: {bagWords(bagUse)}, {feedKg.toLocaleString("en-NG")} kg
                </p>
              )}
            </div>
          )}
        </fieldset>
      )}
    </>
  );
}
