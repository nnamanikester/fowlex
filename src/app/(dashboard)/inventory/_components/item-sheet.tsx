"use client";

import * as React from "react";
import { useFormik } from "formik";
import { Archive, Trash2 } from "lucide-react";

import { Field, useFocusFirstError } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { DecimalInput } from "@/components/ui/decimal-input";
import { type AuthError } from "@/lib/auth/client";
import { savedOnPhone } from "@/lib/flows/words";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import type { ItemView } from "@/lib/inventory/items";
import {
  type Category,
  CATEGORIES,
  CATEGORY_LABELS,
  type ItemInput,
  UNITS,
  validateItem,
  WITHDRAWAL_CATEGORIES,
} from "@/lib/inventory/rules";

export const UNIT_LABELS: Record<(typeof UNITS)[number], string> = {
  bag: "Bag",
  kg: "Kilogram",
  litre: "Litre",
  vial: "Vial",
  bottle: "Bottle",
  sachet: "Sachet",
  carton: "Carton",
  piece: "Piece",
  bird: "Bird",
  tray: "Tray of 30 eggs",
};

/**
 * Fixing an item already in the store: every field at once, and archiving or deleting it. New items
 * are added by the guided flow (add-item-flow.tsx); this full form stays for putting things right.
 */
export function ItemSheet({
  item,
  onClose,
  onSaved,
}: {
  item: ItemView;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const current = item;
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [deleting, setDeleting] = React.useState(false);

  const [requestId, renew] = useRequestId();
  // A change from the version it was opened at, kept on the phone with no signal (true when kept).
  const save = async (values: ItemInput & { archived?: boolean }) => {
    const sent = await sendOrKeep(`/api/inventory/items/${current.id}`, values, {
      requestId,
      label: `${values.name.trim() || current.name} changed`,
      method: "PATCH",
      version: current.version,
    });
    renew();
    return sent.queued;
  };

  const form = useFormik<ItemInput>({
    initialValues: {
      name: item.name,
      category: item.category,
      unit: item.unit,
      unitKg: item.unitKg,
      reorderLevel: item.reorderLevel,
      withdrawalDays: item.withdrawalDays ?? null,
      notes: item.notes,
    },
    validate: validateItem,
    onSubmit: async (values, helpers) => {
      setFailure(null);
      try {
        const kept = await save(values);
        onSaved(kept ? savedOnPhone(`${values.name.trim()} changed`) : `${values.name.trim()} saved.`);
      } catch (e) {
        const error = e as AuthError;
        if (error.field) helpers.setFieldError(error.field, error.message);
        else setFailure(error);
      }
    },
  });
  useFocusFirstError(form, ["name", "category", "unit", "unitKg", "reorderLevel", "withdrawalDays", "notes"]);

  const errors = form.errors as Record<string, unknown>;
  const error = (name: keyof ItemInput) =>
    (form.submitCount > 0 || form.touched[name as keyof ItemInput]) && typeof errors[name] === "string"
      ? (errors[name] as string)
      : undefined;
  const numberValue = (v: number | null) => (v === null || !Number.isFinite(v) ? "" : String(v));
  const v = form.values;
  const weighed = v.category === "feed" && v.unit !== "kg";

  return (
    <>
      <Sheet
        open
        onClose={() => !form.isSubmitting && onClose()}
        title={`Change ${current.name}`}
        subtitle={CATEGORY_LABELS[current.category]}
        footer={
          <div className="space-y-2">
            <ActionFeedback action={{ failure }} />
            <Button type="submit" form="item-form" fullWidth loading={form.isSubmitting} size="lg">
              Save changes
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                changes
                variant="ghost"
                onClick={async () => {
                  try {
                    const kept = await save({ ...v, archived: !current.archived });
                    const what = current.archived ? `${current.name} back in use` : `${current.name} archived`;
                    onSaved(kept ? savedOnPhone(what) : `${what}.`.replace(" back in use.", " is back in use."));
                  } catch (e) {
                    setFailure(e as AuthError);
                  }
                }}
              >
                <Archive /> {current.archived ? "Unarchive" : "Archive"}
              </Button>
              <Button changes variant="ghost" className="text-danger-fg" onClick={() => setDeleting(true)}>
                <Trash2 /> Delete
              </Button>
            </div>
          </div>
        }
      >
        <form id="item-form" noValidate onSubmit={form.handleSubmit} className="space-y-5">
          <Field id="name" label="Name" error={error("name")}>
            {(a11y) => (
              <Input
                {...a11y}
                {...form.getFieldProps("name")}
                placeholder="Starter feed"
                autoComplete="off"
                maxLength={60}
              />
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="category" label="Kind" error={error("category")}>
              {(a11y) => (
                <Select
                  {...a11y}
                  {...form.getFieldProps("category")}
                  onChange={(e) => {
                    const category = e.target.value as Category;
                    void form.setValues({
                      ...v,
                      category,
                      // Feed comes in 25 kg bags; anything else needs no weight.
                      unitKg: category === "feed" ? (v.unitKg ?? 25) : null,
                    });
                  }}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_LABELS[c]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id="unit" label="Counted in" error={error("unit")}>
              {(a11y) => (
                <Select
                  {...a11y}
                  {...form.getFieldProps("unit")}
                  onChange={(e) =>
                    void form.setValues({
                      ...v,
                      unit: e.target.value as ItemInput["unit"],
                      unitKg: e.target.value === "kg" ? null : v.unitKg,
                    })
                  }
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {UNIT_LABELS[u]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            {(weighed || v.unitKg !== null) && v.unit !== "kg" && (
              <Field
                id="unitKg"
                label={`Kg per ${v.unit}`}
                error={error("unitKg")}
                hint={weighed ? "So daily feed in kg comes off stock" : "Optional"}
              >
                {(a11y) => (
                  <DecimalInput
                    {...a11y}
                    name="unitKg"
                    className="num"
                    placeholder="25"
                    value={v.unitKg}
                    onBlur={form.handleBlur}
                    onValueChange={(n) => void form.setFieldValue("unitKg", n)}
                  />
                )}
              </Field>
            )}
            <Field
              id="reorderLevel"
              label={`Reorder below (${v.unit === "kg" ? "kg" : `${v.unit}s`})`}
              error={error("reorderLevel")}
              hint="Optional: alerts you when stock runs low"
            >
              {(a11y) => (
                <DecimalInput
                  {...a11y}
                  name="reorderLevel"
                  className="num"
                  placeholder="10"
                  value={v.reorderLevel}
                  onBlur={form.handleBlur}
                  onValueChange={(n) => void form.setFieldValue("reorderLevel", n)}
                />
              )}
            </Field>
          </div>
          {WITHDRAWAL_CATEGORIES.includes(v.category) && (
            <Field
              id="withdrawalDays"
              label="Days before birds can be sold for meat"
              error={error("withdrawalDays")}
              hint="From the label (withdrawal period). Set once: every dose given then warns until it's over."
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  name="withdrawalDays"
                  inputMode="numeric"
                  className="num"
                  placeholder="5"
                  value={numberValue(v.withdrawalDays ?? null)}
                  onBlur={form.handleBlur}
                  onChange={(e) =>
                    void form.setFieldValue(
                      "withdrawalDays",
                      e.target.value === "" ? null : Number(e.target.value.replace(/\D/g, "")),
                    )
                  }
                />
              )}
            </Field>
          )}
          <Field id="notes" label="Notes" error={error("notes")} hint="Optional: brand, where it's kept">
            {(a11y) => <Textarea {...a11y} {...form.getFieldProps("notes")} rows={2} maxLength={500} />}
          </Field>
        </form>
      </Sheet>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${current.name}?`}
        description="It leaves your inventory. An item with stock history can't be deleted; archive it instead."
        confirmLabel="Delete item"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/inventory/items/${current.id}`,
            {},
            { requestId: `${requestId}-del`, label: `${current.name} deleted`, method: "DELETE" },
          );
          onSaved(sent.queued ? savedOnPhone(`${current.name} deleted`) : `${current.name} deleted.`);
        }}
      />
    </>
  );
}
