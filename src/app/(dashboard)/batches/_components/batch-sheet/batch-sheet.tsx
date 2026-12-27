"use client";

import * as React from "react";
import { useFormik } from "formik";

import { Field, useFocusFirstError } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import { useFarmChoice } from "@/components/farm-choice";
import {
  ageOn,
  type BatchInput,
  BATCH_TYPE_LABELS,
  type BatchType,
  BREEDS,
  chickCostKobo,
  daysBetween,
  DEFAULTS,
  LAYER_BREEDS,
  LAYER_DEFAULTS,
  endOfLayOn,
  paidCount,
  pointOfLayOn,
  placedCount,
  targetDate,
  validateBatch,
} from "@/lib/batches/rules";
import type { BatchView, PlacementWarning } from "@/lib/batches/service";
import type { HouseView } from "@/lib/houses/service";
import { formatNaira } from "@/lib/money";
import { PlacementCheck } from "../placement-check";

import { ChicksPaidFor } from "./chicks-paid-for";
import { HatcheryField } from "./hatchery-field";
import { HatchingFields } from "./hatching-fields";
import { ORDER, type PaidBy, firstHouse, n, newRequestId } from "./helpers";
import { NoHouses } from "./no-houses";
import { TargetsFields } from "./targets-fields";
import { WhereAndWhen } from "./where-and-when";

/**
 * The full form: edits a batch, or places a new one when the Chicks go in flow (`chicks-flow.tsx`)
 * hands over for what it doesn't ask (a breeder flock with cocks), with its answers in `defaults`.
 * In a bottom sheet on phones. Warnings the server raises (over
 * capacity, a resting house…) show inside the sheet to confirm. A retried submission carries the
 * same request id, so a double tap or a dropped connection never creates two batches.
 */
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
  const [paidBy, setPaidBy] = React.useState<PaidBy>("transfer");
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

  if (!houses.length) return <NoHouses open={open} onClose={onClose} title={title} canManageHouses={canManageHouses} />;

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

        <WhereAndWhen
          asks={asks}
          choice={choice}
          pickFarm={pickFarm}
          farmError={farmError}
          form={form}
          error={error}
          usable={usable}
          age={age}
        />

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
            <HatcheryField
              v={v}
              form={form}
              error={error}
              hatcheries={hatcheries}
              otherHatchery={otherHatchery}
              setOtherHatchery={setOtherHatchery}
            />
          </div>
          {hatcheries.length > 0 && !v.supplierId && otherHatchery && (
            <Field id="supplierName" label="Hatchery's name" error={error("supplierName")}>
              {(a11y) => (
                <Input {...a11y} {...form.getFieldProps("supplierName")} placeholder="Amo Byng" maxLength={80} />
              )}
            </Field>
          )}
          {!batch && <ChicksPaidFor paidBy={paidBy} setPaidBy={setPaidBy} />}
        </fieldset>

        {layer && <HatchingFields v={v} form={form} error={error} numberField={numberField} />}

        <TargetsFields
          v={v}
          form={form}
          error={error}
          numberField={numberField}
          weeksField={weeksField}
          layer={layer}
          layOn={layOn}
          layEnds={layEnds}
          sellOn={sellOn}
        />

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
