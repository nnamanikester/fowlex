"use client";

import * as React from "react";
import Link from "next/link";
import { useFormik } from "formik";
import { Warehouse } from "lucide-react";

import { Field, useFocusFirstError } from "@/components/auth";
import { EmptyState } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { ToggleSwitch } from "@/components/ui/toggle-switch";
import { DecimalInput } from "@/components/ui/decimal-input";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { FarmField, useFarmChoice } from "@/components/farm-choice";
import {
  ageOn,
  type BatchInput,
  BATCH_TYPE_LABELS,
  type BatchType,
  BREEDS,
  chickCostKobo,
  daysBetween,
  DEFAULTS,
  formatAge,
  LAYER_BREEDS,
  LAYER_DEFAULTS,
  MATING,
  hensPerCock,
  endOfLayOn,
  paidCount,
  pointOfLayOn,
  placedCount,
  targetDate,
  validateBatch,
} from "@/lib/batches/rules";
import type { BatchView, PlacementWarning } from "@/lib/batches/service";
import { formatRange } from "@/lib/dates";
import type { HouseView } from "@/lib/houses/service";
import { formatNaira } from "@/lib/money";

import { PlacementCheck } from "./placement-check";

const n = (x: number) => x.toLocaleString("en-NG");
const ORDER = [
  "type",
  "houseId",
  "placedOn",
  "breed",
  "delivered",
  "deadOnArrival",
  "freeExtras",
  "pricePerChickKobo",
  "supplierName",
  "targetSellAgeDays",
  "targetWeightGrams",
  "pointOfLayAgeDays",
  "layWeeks",
  "breeder",
  "cocks",
  "pricePerCockKobo",
  "ageAtPlacementDays",
  "notes",
] as const;

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * The full form: edits a batch, or places a new one when the Chicks go in flow (`chicks-flow.tsx`)
 * hands over for what it doesn't ask (a breeder flock with cocks), with its answers in `defaults`.
 * In a bottom sheet on phones. Warnings the server raises (over
 * capacity, a resting house…) show inside the sheet to confirm. A retried submission carries the
 * same request id, so a double tap or a dropped connection never creates two batches.
 */
/** The hatchery isn't a saved supplier: its name is typed in. */
const OTHER = "__other";

export function BatchSheet({
  open,
  onClose,
  onSaved,
  houses,
  today,
  batch,
  canManageHouses,
  hatcheries = [],
  defaults,
}: {
  /** A new batch's answers so far, from the Chicks go in flow. */
  defaults?: Partial<BatchInput>;
  /** Saved suppliers to pick the hatchery from (chick sellers first). */
  hatcheries?: { id: string; name: string; chicks: boolean }[];
  open: boolean;
  onClose: () => void;
  onSaved: (batch: BatchView, created: boolean) => void;
  /** The houses to place in; each says its farm while every farm is in view. */
  houses: (HouseView & { farmId?: string })[];
  today: string;
  batch?: BatchView;
  canManageHouses: boolean;
}) {
  // While every farm is in view, a new batch asks which farm first; its houses are that farm's.
  const choice = useFarmChoice();
  const asks = choice.asks && !batch;
  const [farmError, setFarmError] = React.useState<string>();
  const [requestId, setRequestId] = React.useState(newRequestId);
  // How the chicks were paid for, recorded as an expense with a new batch.
  const [paidBy, setPaidBy] = React.useState<"transfer" | "cash" | "pos" | "later">("transfer");
  const [otherHatchery, setOtherHatchery] = React.useState(!batch?.supplierId && !!batch?.supplierName);
  const [warnings, setWarnings] = React.useState<PlacementWarning[] | null>(null);
  const [failure, setFailure] = React.useState<AuthError | null>(null);

  // Each opening starts clean, with a new request id: reset while rendering.
  const [wasOpen, setWasOpen] = React.useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setRequestId(newRequestId());
      setWarnings(null);
      setFailure(null);
      setFarmError(undefined);
    }
  }

  const usable = houses.filter(
    (h) => (h.status !== "retired" || h.id === batch?.houseId) && (!asks || h.farmId === choice.farmId),
  );
  const initial: BatchInput = batch
    ? {
        type: batch.type,
        houseId: batch.houseId,
        placedOn: batch.placedOn,
        breed: batch.breed,
        delivered: batch.delivered,
        deadOnArrival: batch.deadOnArrival,
        freeExtras: batch.freeExtras,
        pricePerChickKobo: batch.pricePerChickKobo,
        supplierName: batch.supplierName,
        supplierId: batch.supplierId ?? null,
        ageAtPlacementDays: batch.ageAtPlacementDays,
        targetSellAgeDays: batch.targetSellAgeDays,
        targetWeightGrams: batch.targetWeightGrams,
        pointOfLayAgeDays: batch.pointOfLayAgeDays,
        layWeeks: batch.layWeeks,
        breeder: batch.breeder,
        cocks: batch.cocks,
        pricePerCockKobo: batch.pricePerCockKobo,
        notes: batch.notes,
      }
    : {
        type: "broiler",
        // Asked for a farm first: the house follows once it's chosen.
        houseId: asks ? "" : firstHouse(usable),
        placedOn: today,
        breed: "",
        delivered: Number.NaN,
        deadOnArrival: 0,
        freeExtras: 0,
        pricePerChickKobo: Number.NaN,
        supplierName: "",
        supplierId: null,
        ageAtPlacementDays: 0,
        targetSellAgeDays: DEFAULTS.targetSellAgeDays,
        targetWeightGrams: DEFAULTS.targetWeightGrams,
        pointOfLayAgeDays: LAYER_DEFAULTS.pointOfLayAgeDays,
        layWeeks: LAYER_DEFAULTS.layWeeks,
        breeder: false,
        cocks: 0,
        pricePerCockKobo: 0,
        notes: "",
        ...defaults,
      };

  const submit = async (values: BatchInput, confirm: boolean) => {
    setFailure(null);
    if (asks && choice.missing) return setFarmError(choice.missing);
    try {
      const saved = batch
        ? await apiRequest<BatchView>(`/api/batches/${batch.id}`, "PATCH", {
            ...values,
            version: batch.version,
            confirm,
          })
        : await apiRequest<BatchView>(
            "/api/batches",
            "POST",
            { ...values, confirm, requestId, chicksPaidBy: paidBy },
            { farm: asks ? choice.farm : undefined },
          );
      setWarnings(null);
      onSaved(saved, !batch);
    } catch (e) {
      const error = e as AuthError;
      if (error.code === "needs_confirmation")
        setWarnings((error.details as { warnings: PlacementWarning[] }).warnings);
      else if (error.field === "farmId") setFarmError(error.message);
      else if (error.field) form.setFieldError(error.field, error.message);
      else setFailure(error);
    }
  };

  const form = useFormik<BatchInput>({
    enableReinitialize: true,
    initialValues: initial,
    validate: (values) => validateBatch(values, today),
    onSubmit: (values) => submit(values, false),
  });
  const pickFarm = (farmId: string) => {
    choice.setFarmId(farmId);
    setFarmError(undefined);
    setWarnings(null);
    void form.setFieldValue("houseId", firstHouse(houses.filter((h) => h.status !== "retired" && h.farmId === farmId)));
  };
  useFocusFirstError(form, ORDER);

  const error = (name: keyof BatchInput) =>
    (form.submitCount > 0 || form.touched[name]) && typeof form.errors[name] === "string"
      ? form.errors[name]
      : undefined;
  const numberField = (name: keyof BatchInput) => ({
    name,
    inputMode: "numeric" as const,
    className: "num",
    value: Number.isFinite(form.values[name] as number) ? String(form.values[name]) : "",
    onBlur: form.handleBlur,
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
      setWarnings(null);
      void form.setFieldValue(name, e.target.value === "" ? Number.NaN : Number(e.target.value.replace(/[,\s]/g, "")));
    },
  });

  const v = form.values;
  const counts = Number.isSafeInteger(v.delivered) && v.delivered > 0;
  const placed = counts ? placedCount(v) : 0;
  const cost = counts && Number.isSafeInteger(v.pricePerChickKobo) ? chickCostKobo(v) : null;
  const age = /^\d{4}-\d{2}-\d{2}$/.test(v.placedOn) ? ageOn(v, today) : null;
  const layer = v.type === "layer";
  const sellOn = !layer && age !== null && Number.isSafeInteger(v.targetSellAgeDays) ? targetDate(v) : null;
  const layOn = layer && age !== null && Number.isSafeInteger(v.pointOfLayAgeDays) ? pointOfLayOn(v) : null;
  const layEnds = layOn && Number.isSafeInteger(v.layWeeks) ? endOfLayOn(v) : null;
  const day = (d: string) => formatRange({ from: d, to: d });

  /** A weeks field stored in days (point of lay) or in weeks (the laying period). */
  const weeksField = (name: "pointOfLayAgeDays" | "layWeeks", perWeek: number) => ({
    name,
    className: "num",
    decimals: 1,
    value: Number.isFinite(v[name]) ? Math.round((v[name] / perWeek) * 10) / 10 : null,
    onBlur: form.handleBlur,
    onValueChange: (n: number | null) =>
      void form.setFieldValue(name, n === null ? Number.NaN : Math.round(n * perWeek)),
  });

  const title = batch ? `Edit ${batch.code}` : "New batch";

  if (!houses.length)
    return (
      <Sheet open={open} onClose={onClose} title={title} subtitle="Chicks go into a house">
        <EmptyState
          icon={<Warehouse />}
          title="Add a house first"
          description={
            canManageHouses
              ? "Batches are placed in houses. Add your houses, with how many birds each holds."
              : "Batches are placed in houses. Ask an owner to add the farm's houses in Settings."
          }
          action={
            canManageHouses ? (
              <Link href="/settings/houses" className="font-semibold text-brand-fg underline">
                Add houses
              </Link>
            ) : undefined
          }
        />
      </Sheet>
    );

  return (
    <Sheet
      open={open}
      onClose={() => !form.isSubmitting && onClose()}
      title={title}
      subtitle={batch ? `${batch.houseName} · ${batch.breed}` : "Chicks placed in a house"}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={{ failure }} />
          {warnings ? (
            <PlacementCheck
              warnings={warnings}
              busy={form.isSubmitting}
              goLabel={batch ? "Save anyway" : "Place anyway"}
              onBack={() => setWarnings(null)}
              onGo={async () => {
                form.setSubmitting(true);
                await submit(form.values, true);
                form.setSubmitting(false);
              }}
            />
          ) : (
            <>
              {counts && (
                <p className="num text-center text-xs text-fg-muted" aria-live="polite">
                  {n(placed)} placed
                  {cost !== null && (
                    <>
                      {" · "}
                      {formatNaira(cost)} for {n(paidCount(v))} paid chick{paidCount(v) === 1 ? "" : "s"}
                    </>
                  )}
                </p>
              )}
              <Button type="submit" form="batch-form" fullWidth size="lg" loading={form.isSubmitting}>
                {batch ? "Save changes" : "Place batch"}
              </Button>
            </>
          )}
        </div>
      }
    >
      <form id="batch-form" noValidate onSubmit={form.handleSubmit} className="space-y-6">
        {!batch && (
          <div className="space-y-1.5">
            <span className="text-sm font-semibold text-fg">What they&apos;re for</span>
            <Segmented<BatchType>
              label="What they're for"
              value={v.type}
              onChange={(t) => void form.setFieldValue("type", t)}
              options={[
                { value: "broiler", label: `${BATCH_TYPE_LABELS.broiler}: meat` },
                { value: "layer", label: `${BATCH_TYPE_LABELS.layer}: eggs` },
              ]}
            />
          </div>
        )}

        <fieldset className="space-y-4">
          <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Where and when</legend>
          {asks && (
            <FarmField
              value={choice.farmId}
              onChange={pickFarm}
              error={farmError ?? (form.submitCount > 0 ? choice.missing : undefined)}
            />
          )}
          <Field
            id="houseId"
            label="House"
            error={error("houseId")}
            hint={asks && choice.farmId && !usable.length ? "This farm has no houses yet." : undefined}
          >
            {(a11y) => (
              <Select {...a11y} {...form.getFieldProps("houseId")}>
                {usable.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name} — {n(h.occupied)} of {n(h.capacity)} in use
                    {h.status === "maintenance" ? " (maintenance)" : h.status === "retired" ? " (retired)" : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field
            id="placedOn"
            label="Placed on"
            error={error("placedOn")}
            hint={
              age === null ? undefined : age < 0 ? (
                <>
                  Planned: arrives in {-age} day{age === -1 ? "" : "s"}.
                </>
              ) : (
                <>{formatAge(age)} today.</>
              )
            }
          >
            {(a11y) => <Input {...a11y} {...form.getFieldProps("placedOn")} type="date" />}
          </Field>
        </fieldset>

        <fieldset className="space-y-4">
          <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Chicks</legend>
          <Field id="breed" label="Breed" error={error("breed")}>
            {(a11y) => (
              <>
                <Input
                  {...a11y}
                  {...form.getFieldProps("breed")}
                  list="breeds"
                  placeholder={layer ? "Isa Brown" : "Arbor Acres"}
                  autoComplete="off"
                />
                <datalist id="breeds">
                  {(layer ? LAYER_BREEDS : BREEDS).map((b) => (
                    <option key={b} value={b} />
                  ))}
                </datalist>
              </>
            )}
          </Field>
          <Field
            id="delivered"
            label="Chicks delivered"
            error={error("delivered")}
            hint="Everything in the boxes, dead or alive."
          >
            {(a11y) => <Input {...a11y} {...numberField("delivered")} placeholder="1000" />}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="deadOnArrival" label="Dead on arrival" error={error("deadOnArrival")}>
              {(a11y) => <Input {...a11y} {...numberField("deadOnArrival")} />}
            </Field>
            <Field id="freeExtras" label="Free extras" error={error("freeExtras")} hint="Not charged for">
              {(a11y) => <Input {...a11y} {...numberField("freeExtras")} />}
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field id="pricePerChickKobo" label="Price per chick" error={error("pricePerChickKobo")}>
              {(a11y) => (
                <MoneyInput
                  {...a11y}
                  value={Number.isFinite(v.pricePerChickKobo) ? v.pricePerChickKobo : null}
                  onChange={(kobo) => void form.setFieldValue("pricePerChickKobo", kobo ?? Number.NaN)}
                  placeholder="850.00"
                />
              )}
            </Field>
            <Field
              id="supplierId"
              label="Hatchery"
              error={error("supplierId") ?? error("supplierName")}
              hint="Optional"
            >
              {(a11y) =>
                hatcheries.length ? (
                  <Select
                    {...a11y}
                    value={v.supplierId ?? (otherHatchery ? OTHER : "")}
                    onChange={(e) => {
                      const id = e.target.value;
                      const chosen = hatcheries.find((h) => h.id === id);
                      setOtherHatchery(id === OTHER);
                      void form.setValues({
                        ...v,
                        supplierId: chosen ? chosen.id : null,
                        supplierName: chosen ? chosen.name : id === OTHER ? v.supplierName : "",
                      });
                    }}
                  >
                    <option value="">Not saying</option>
                    {[...hatcheries]
                      .sort((a, b) => Number(b.chicks) - Number(a.chicks) || a.name.localeCompare(b.name))
                      .map((h) => (
                        <option key={h.id} value={h.id}>
                          {h.name}
                        </option>
                      ))}
                    <option value={OTHER}>Someone else…</option>
                  </Select>
                ) : (
                  <Input {...a11y} {...form.getFieldProps("supplierName")} placeholder="Amo Byng" maxLength={80} />
                )
              }
            </Field>
          </div>
          {hatcheries.length > 0 && !v.supplierId && otherHatchery && (
            <Field id="supplierName" label="Hatchery's name" error={error("supplierName")}>
              {(a11y) => (
                <Input {...a11y} {...form.getFieldProps("supplierName")} placeholder="Amo Byng" maxLength={80} />
              )}
            </Field>
          )}
          {!batch && (
            <div className="space-y-2">
              <p className="text-sm font-semibold text-fg">The chicks: paid for?</p>
              <Segmented
                label="The chicks: paid for?"
                className="w-full"
                value={paidBy === "later" ? "later" : "paid"}
                onChange={(next) => setPaidBy(next === "later" ? "later" : "transfer")}
                options={[
                  { value: "paid", label: "Paid already" },
                  { value: "later", label: "Owed to the hatchery" },
                ]}
              />
              {paidBy !== "later" && (
                <Select
                  aria-label="Paid by"
                  value={paidBy}
                  onChange={(e) => setPaidBy(e.target.value as typeof paidBy)}
                >
                  <option value="transfer">Bank transfer</option>
                  <option value="cash">Cash</option>
                  <option value="pos">POS</option>
                </Select>
              )}
              <p className="text-xs text-fg-muted">
                Recorded under Expenses as the batch&apos;s chicks.
                {paidBy === "later" ? " An owner can pay the hatchery from there." : ""}
              </p>
            </div>
          )}
        </fieldset>

        {layer && (
          <fieldset className="space-y-3">
            <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Hatching</legend>
            <div className="flex items-start justify-between gap-4">
              <div className="space-y-0.5">
                <p id="breeder-label" className="text-sm font-semibold text-fg">
                  Breeder flock
                </p>
                <p className="text-sm text-fg-muted">Kept with cocks, so their eggs can be set to hatch.</p>
              </div>
              <ToggleSwitch
                ariaLabel="Kept with cocks for hatching"
                checked={v.breeder}
                onChange={(on) => {
                  void form.setFieldValue("breeder", on);
                  if (on && !v.cocks) void form.setFieldValue("cocks", Number.NaN);
                }}
              />
            </div>
            {v.breeder && (
              <Field
                id="cocks"
                label="Cocks with the hens"
                error={error("cocks")}
                hint={
                  Number.isFinite(v.cocks) && v.cocks > 0 && Number.isFinite(v.delivered)
                    ? `1 cock to ${hensPerCock(v.delivered, v.cocks)} hens. About 1 to ${MATING.hensPerCock} is right.`
                    : `About 1 cock to ${MATING.hensPerCock} hens. Chicks delivered count the hens.`
                }
              >
                {(a11y) => <Input {...a11y} {...numberField("cocks")} placeholder="100" />}
              </Field>
            )}
            {/* Cocks are bought with the hens: their cost goes into the same expense. */}
            {v.breeder && (
              <Field
                id="pricePerCockKobo"
                label="Price per cock"
                error={error("pricePerCockKobo")}
                hint="0 if they came free"
              >
                {(a11y) => (
                  <MoneyInput
                    {...a11y}
                    value={Number.isFinite(v.pricePerCockKobo) ? (v.pricePerCockKobo ?? null) : null}
                    onChange={(kobo) => void form.setFieldValue("pricePerCockKobo", kobo ?? Number.NaN)}
                    placeholder="4,500.00"
                  />
                )}
              </Field>
            )}
          </fieldset>
        )}

        <fieldset className="space-y-4">
          <legend className="mb-1 text-xs font-bold uppercase tracking-[0.1em] text-fg-subtle">Targets</legend>
          {layer ? (
            <div className="grid grid-cols-2 gap-3">
              <Field
                id="pointOfLayAgeDays"
                label="Start laying at (weeks old)"
                error={error("pointOfLayAgeDays")}
                hint={layOn ? <>Point of lay {day(layOn)}</> : undefined}
              >
                {(a11y) => <DecimalInput {...a11y} {...weeksField("pointOfLayAgeDays", 7)} />}
              </Field>
              <Field
                id="layWeeks"
                label="Laying for (weeks)"
                error={error("layWeeks")}
                hint={layEnds ? <>Until {day(layEnds)}</> : undefined}
              >
                {(a11y) => <DecimalInput {...a11y} {...weeksField("layWeeks", 1)} />}
              </Field>
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-3">
              <Field
                id="targetSellAgeDays"
                label="Sell at (days)"
                error={error("targetSellAgeDays")}
                hint={
                  sellOn && Number.isSafeInteger(v.targetSellAgeDays) ? (
                    <>
                      {Math.round((v.targetSellAgeDays / 7) * 10) / 10} weeks ·{" "}
                      {formatRange({ from: sellOn, to: sellOn })}
                    </>
                  ) : undefined
                }
              >
                {(a11y) => <Input {...a11y} {...numberField("targetSellAgeDays")} />}
              </Field>
              <Field id="targetWeightGrams" label="Target weight (kg)" error={error("targetWeightGrams")}>
                {(a11y) => (
                  <DecimalInput
                    {...a11y}
                    name="targetWeightGrams"
                    className="num"
                    value={Number.isFinite(v.targetWeightGrams) ? v.targetWeightGrams / 1000 : null}
                    onBlur={form.handleBlur}
                    onValueChange={(n) =>
                      void form.setFieldValue("targetWeightGrams", n === null ? Number.NaN : Math.round(n * 1000))
                    }
                  />
                )}
              </Field>
            </div>
          )}
          <details className="group rounded-xl border border-line px-3 py-2">
            <summary className="cursor-pointer text-sm font-semibold text-fg-muted">Chicks older than a day?</summary>
            <div className="pt-3">
              <Field
                id="ageAtPlacementDays"
                label="Age when placed (days)"
                error={error("ageAtPlacementDays")}
                hint="0 for day-old chicks. Ages and targets count from this."
              >
                {(a11y) => <Input {...a11y} {...numberField("ageAtPlacementDays")} />}
              </Field>
            </div>
          </details>
        </fieldset>

        <Field id="notes" label="Notes" error={error("notes")} hint="Optional">
          {(a11y) => <Textarea {...a11y} {...form.getFieldProps("notes")} rows={2} maxLength={500} />}
        </Field>
        {batch && sellOn && daysBetween(today, sellOn) < 0 && batch.phase !== "selling" && (
          <p className="text-xs text-fg-subtle">This batch is past its target sell age.</p>
        )}
      </form>
    </Sheet>
  );
}

/** The house a new batch goes into first: an empty working one, else the first. */
function firstHouse(houses: HouseView[]) {
  return houses.find((h) => h.status === "active" && h.batchCount === 0)?.id ?? houses[0]?.id ?? "";
}
