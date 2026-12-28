"use client";

import * as React from "react";
import { CircleCheck } from "lucide-react";

import { UNIT_LABELS } from "./item-sheet";
import { Field } from "@/components/auth";
import {
  ChoiceStep,
  ConfirmSentence,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  PickStep,
  Question,
  useFlow,
} from "@/components/flow";
import { useFarmChoice } from "@/components/farm-choice";
import { HelpLink } from "@/components/help/help-link";
import { Button, LinkButton } from "@/components/ui/button";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { ADD_KINDS, addSentence, countedIn, KIND_DETAIL, kindOf, unitFor } from "@/lib/inventory/flow";
import type { ItemView } from "@/lib/inventory/items";
import type { Prefill, Queued } from "@/components/flow/frame";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import {
  type Category,
  CATEGORIES,
  CATEGORY_LABELS,
  type ItemInput,
  LIMITS,
  type Unit,
  UNITS,
  unitsOf,
  USE_OF,
  validateItem,
  WITHDRAWAL_CATEGORIES,
} from "@/lib/inventory/rules";

/** An item with nothing but a name: to check the name alone. */
const EMPTY: ItemInput = {
  name: "",
  category: "other",
  unit: "bag",
  unitKg: null,
  reorderLevel: null,
  withdrawalDays: null,
  notes: "",
};

type Step = "farm" | "name" | "kind" | "track" | "confirm";

/**
 * Adding something to the store, one question a screen (docs/flows.md): its name, what kind it is
 * (the unit follows the kind: feed in 25 kg bags, vaccines in vials), whether what's used is counted
 * in the store or logged every day (kinds the store counts only), then the sentence and Save.
 * While every farm is in view it first asks whose store it goes in. How it's counted, a reorder
 * level, a drug's withdrawal days and notes are "More detail".
 */
export function AddItemFlow({
  prefill = {},
  onClose,
  onAdded,
  onSaved,
}: {
  /** Added from a pick step: the name typed there (not asked again), and the kind when the step knows it. */
  prefill?: Prefill;
  onClose: () => void;
  onAdded?: () => void;
  /** The new item, instead of the saved screen: whatever asked for it carries on with it. */
  onSaved?: (item: ItemView & Queued, message: string) => void;
}) {
  const whose = useFarmChoice();
  const [name, setName] = React.useState(() => (typeof prefill.name === "string" ? prefill.name : ""));
  const given = CATEGORIES.includes(prefill.category as Category) ? (prefill.category as Category) : null;
  const [kind, setKind] = React.useState<Category | null>(() => given ?? (name.trim() ? kindOf(name) : null));
  // Counted in the store now and then, or logged every day (kinds the store counts only).
  const [logDaily, setLogDaily] = React.useState<boolean | null>(null);
  // What's known already (typed in a pick step, or the kind it asked for) isn't asked again.
  const [askName, setAskName] = React.useState(() => !name.trim() || !!validateItem({ ...EMPTY, name }).name);
  const [askKind] = React.useState(() => !given);
  // How it's counted follows the kind unless they change it under "More detail".
  const [counted, setCounted] = React.useState<Pick<ItemInput, "unit" | "unitKg"> | null>(null);
  const [reorderLevel, setReorderLevel] = React.useState<number | null>(null);
  const [withdrawalDays, setWithdrawalDays] = React.useState<number | null>(null);
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [added, setAdded] = React.useState<(ItemView & Queued) | null>(null);
  // One id and one request for this item: sent again (back online, a second tap), it's one.
  const [id] = React.useState(newObjectId);
  const [requestId] = useRequestId();

  // Feed has the daily log's own question; other counted kinds are counted or logged, as chosen.
  const counts = !!kind && USE_OF[kind] === "counted" && kind !== "feed";
  const order: Step[] = [
    ...(whose.asks ? (["farm"] as const) : []),
    ...(askName ? (["name"] as const) : []),
    ...(askKind ? (["kind"] as const) : []),
    ...(counts ? (["track"] as const) : []),
    "confirm",
  ];
  const flow = useFlow(order);
  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  const unit = counted ?? unitFor(kind ?? "other", name);
  const item: ItemInput = {
    name: name.trim().replace(/\s+/g, " "),
    category: kind ?? "other",
    ...unit,
    reorderLevel,
    withdrawalDays: kind && WITHDRAWAL_CATEGORIES.includes(kind) ? withdrawalDays : null,
    notes: notes.trim(),
    ...(counts && { logDaily: logDaily ?? false }),
  };
  const errors = validateItem(item);
  const blocker: Partial<Record<Step, string>> = {
    farm: whose.missing,
    name: errors.name,
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    // The kind the name says it is is chosen already, one tap to change.
    if (flow.at === "name" && !kind) setKind(kindOf(item.name));
    go(order[flow.index + 1]);
  };

  const save = async () => {
    const [field] = Object.keys(errors);
    if (field) {
      setFailure({ status: 400, code: "invalid", message: errors[field as keyof ItemInput]!, field });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      // With no signal it's kept on the phone under the id made here, so whatever asked for it can
      // use it now and be kept after it (docs/flows.md, "Added offline, used offline").
      const sent = await sendOrKeep<ItemView>(
        "/api/inventory/items",
        { ...item, id },
        {
          requestId,
          label: `New item: ${item.name}`,
          adds: { kind: "item", name: item.name },
          ...(whose.asks && { farm: whose.farm ?? null }),
        },
      );
      const made: ItemView & Queued = sent.queued
        ? {
            ...item,
            id,
            version: 0,
            archived: false,
            logDaily: !!item.logDaily,
            onHand: 0,
            valueKobo: 0,
            avgCostKobo: null,
            shortSince: null,
            low: false,
            lastBought: null,
            queued: requestId,
          }
        : sent.result;
      if (onSaved)
        return onSaved(
          made,
          sent.queued
            ? `${made.name} is saved on this phone. It's sent when the signal is back.`
            : `${made.name} added to the store.`,
        );
      setAdded(made);
      onAdded?.();
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      // A name the store already has: back to the name, saying so.
      if (problem.field === "name") {
        setAskName(true);
        flow.go("name");
      }
    } finally {
      setBusy(false);
    }
  };

  const title = "Add an item";
  if (added)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          title="Added"
          offline={!!added.queued}
          requestId={added.queued}
          actions={
            <div className="grid gap-3">
              {!added.queued && (
                <LinkButton size="lg" fullWidth href={`/inventory/${added.id}`}>
                  Say how much there is
                </LinkButton>
              )}
              <Button size="lg" variant="secondary" fullWidth onClick={onClose}>
                Done
              </Button>
            </div>
          }
        >
          <ConfirmSentence>
            {added.queued
              ? `${added.name} will be in the store once it sends, with nothing in stock yet. You can use it now: buy some, or say what's on the shelf.`
              : `${added.name} is in the store, with nothing in stock yet. Buy some, or say what's on the shelf now.`}
          </ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? { label: "Save", onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
      : flow.at === "name" || (flow.at === "kind" && kind) || (flow.at === "track" && logDaily !== null)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      help={<HelpLink screen="sheet:add-item" />}
      index={flow.index}
      // Until the kind is known, whether "counted or logged" is asked isn't: no total promised.
      count={kind ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "farm" && (
        <Question title="Which farm's store is it for?">
          <PickStep
            label="Search farms"
            value={whose.farmId || null}
            options={whose.farms.map((f) => ({ id: f.id, title: f.name }))}
            onPick={(id) => {
              whose.setFarmId(id);
              go("name");
            }}
          />
        </Question>
      )}

      {flow.at === "name" && (
        <Question title="What's it called?" hint="The name on the bag or the box, like Starter feed or Amprolium.">
          <Field id="name" label="Name">
            {(a11y) => (
              <Input
                {...a11y}
                value={name}
                maxLength={LIMITS.name}
                autoComplete="off"
                placeholder="Starter feed"
                aria-invalid={(tried && !!blocker.name) || undefined}
                onChange={(e) => {
                  setName(e.target.value);
                  // A new name may say a new kind: asked afresh.
                  setKind(null);
                  setCounted(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && next()}
                className="h-14 text-lg sm:text-lg"
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "kind" && (
        <Question title={`What kind of thing is ${item.name}?`} hint="So Fowlex knows how it's counted.">
          <ChoiceStep<Category>
            value={kind}
            onChoose={(k) => {
              setKind(k);
              setCounted(null);
              go(USE_OF[k] === "counted" && k !== "feed" ? "track" : "confirm");
            }}
            options={ADD_KINDS.map((k) => ({
              value: k,
              title: CATEGORY_LABELS[k],
              detail: `${KIND_DETAIL[k]} · ${countedIn(unitFor(k, item.name)).replace(/^c/, "C")}`,
            }))}
          />
        </Question>
      )}

      {flow.at === "track" && (
        <Question title={`How do you keep track of ${item.name}?`} hint="You can change it later on its page.">
          <ChoiceStep<"count" | "log">
            value={logDaily === null ? null : logDaily ? "log" : "count"}
            usual="count"
            onChoose={(t) => {
              setLogDaily(t === "log");
              go("confirm");
            }}
            options={[
              {
                value: "count",
                title: "Count what's left",
                detail: "Count the store now and then; what's gone is shared across the batches",
              },
              { value: "log", title: "Log it every day", detail: "The daily log asks how much was used" },
            ]}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>
              {addSentence(item)}
              {item.logDaily ? " The daily log asks how much was used." : ""}
            </ConfirmSentence>
            <MoreDetail>
              <div className="grid grid-cols-2 gap-3">
                <Field id="unit" label="Counted in">
                  {(a11y) => (
                    <Select
                      {...a11y}
                      value={item.unit}
                      onChange={(e) => {
                        const next = e.target.value as Unit;
                        setCounted({ unit: next, unitKg: next === "kg" ? null : item.unitKg });
                      }}
                    >
                      {UNITS.map((u) => (
                        <option key={u} value={u}>
                          {UNIT_LABELS[u]}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                {item.unit !== "kg" && (item.category === "feed" || item.unitKg !== null) && (
                  <Field id="unitKg" label={`Kg in a ${item.unit}`} error={errors.unitKg}>
                    {(a11y) => (
                      <DecimalInput
                        {...a11y}
                        className="num"
                        placeholder="25"
                        value={item.unitKg}
                        onValueChange={(n) => setCounted({ unit: item.unit, unitKg: n })}
                      />
                    )}
                  </Field>
                )}
              </div>
              <Field
                id="reorderLevel"
                label={`Tell me when it's below (${unitsOf(item.unit)})`}
                hint="Optional: a reminder to buy more"
                error={errors.reorderLevel}
              >
                {(a11y) => (
                  <DecimalInput
                    {...a11y}
                    className="num"
                    placeholder="10"
                    value={reorderLevel}
                    onValueChange={setReorderLevel}
                  />
                )}
              </Field>
              {kind && WITHDRAWAL_CATEGORIES.includes(kind) && (
                <Field
                  id="withdrawalDays"
                  label="Days before birds can be sold for meat"
                  hint="From the label. Every dose given then warns until it's over."
                  error={errors.withdrawalDays}
                >
                  {(a11y) => (
                    <Input
                      {...a11y}
                      inputMode="numeric"
                      className="num"
                      placeholder="5"
                      value={withdrawalDays === null ? "" : String(withdrawalDays)}
                      onChange={(e) => {
                        const digits = e.target.value.replace(/\D/g, "");
                        setWithdrawalDays(digits === "" ? null : Number(digits));
                      }}
                    />
                  )}
                </Field>
              )}
              <Field id="notes" label="Notes" hint="Optional: the brand, where it's kept">
                {(a11y) => (
                  <Input {...a11y} maxLength={LIMITS.notes} value={notes} onChange={(e) => setNotes(e.target.value)} />
                )}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
