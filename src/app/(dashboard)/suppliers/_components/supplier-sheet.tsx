"use client";

import * as React from "react";
import { Archive, Trash2 } from "lucide-react";

import { BankAccountField, type BankState } from "@/components/bank-account-field";
import { Field } from "@/components/auth";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { ConfirmDialog } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { sendOrKeep } from "@/lib/offline/outbox";
import { useAction } from "@/lib/use-action";
import { formatPhone, SUPPLIES, SUPPLY_LABELS, type SupplierInput, validateSupplier } from "@/lib/suppliers/rules";
import type { SupplierView } from "@/lib/suppliers/service";
import { cn } from "@/lib/utils";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Changes a supplier already saved (the full form, for fixing things), archives or deletes one. A
 * new one is the flow (`supplier-flow.tsx`).
 */
export function SupplierSheet({
  supplier,
  onClose,
  onSaved,
}: {
  supplier: SupplierView;
  onClose: () => void;
  onSaved: (message: string, saved: SupplierView) => void;
}) {
  const [v, setV] = React.useState<SupplierInput>(() => ({
    name: supplier.name,
    supplies: supplier.supplies,
    contactName: supplier.contactName,
    phone: supplier.phone ? formatPhone(supplier.phone) : "",
    email: supplier.email,
    address: supplier.address,
    notes: supplier.notes,
    bank: supplier.bank,
  }));
  const [bankState, setBankState] = React.useState<BankState>(supplier.bank ? "found" : "empty");
  const [submitted, setSubmitted] = React.useState(false);
  const action = useAction();
  const [deleting, setDeleting] = React.useState(false);

  const errors = validateSupplier(v);
  const bankError =
    bankState === "unavailable"
      ? "The bank couldn't be reached to check this account. Tap Retry, or clear both fields to add it later."
      : bankState === "partial" || bankState === "not-found"
        ? "Finish the bank account so the bank can name it, or clear both fields."
        : bankState === "checking"
          ? "Wait for the bank to name the account."
          : undefined;
  const show = (name: keyof SupplierInput) => action.fieldError(name, submitted ? errors[name] : undefined);
  const set = <K extends keyof SupplierInput>(name: K, value: SupplierInput[K]) =>
    setV((d) => ({ ...d, [name]: value }));

  const save = async (extra: { archived?: boolean } = {}) => {
    setSubmitted(true);
    action.clear();
    if (Object.keys(errors).length || (bankError && extra.archived === undefined)) {
      document.getElementById(Object.keys(errors)[0] ?? "accountNumber")?.focus();
      return;
    }
    const was = { ...supplier, ...v } as SupplierView;
    await action.run(
      // Saved on the phone first: with no signal it's kept and sent once, from the version it opened at.
      () =>
        sendOrKeep<SupplierView>(
          `/api/suppliers/${supplier.id}`,
          { ...v, ...extra },
          {
            requestId: newRequestId(),
            label: `${v.name || supplier.name}, changed`,
            method: "PATCH",
            version: supplier.version,
          },
        ),
      {
        key: extra.archived !== undefined ? "archive" : "save",
        onSuccess: (sent) => {
          const saved = sent.queued ? was : sent.result;
          const said =
            extra.archived !== undefined
              ? extra.archived
                ? `${saved.name} archived`
                : `${saved.name} is back`
              : `${saved.name} saved`;
          onSaved(sent.queued ? `${said} on this phone. It sends by itself when you're online.` : `${said}.`, saved);
        },
      },
    );
  };

  return (
    <>
      <Sheet
        open
        onClose={() => !action.busy && onClose()}
        title={`Change ${supplier.name}`}
        subtitle="Edit supplier"
        footer={
          <div className="space-y-2">
            <ActionFeedback action={action} />
            <Button
              type="submit"
              form="supplier-form"
              size="lg"
              fullWidth
              loading={action.isPending("save")}
              disabled={action.busy}
            >
              Save changes
            </Button>
            <div className="grid grid-cols-2 gap-2">
              <Button
                changes
                variant="ghost"
                loading={action.isPending("archive")}
                disabled={action.busy}
                onClick={() => void save({ archived: !supplier.archived })}
              >
                <Archive /> {supplier.archived ? "Unarchive" : "Archive"}
              </Button>
              <Button
                changes
                variant="ghost"
                className="text-danger-fg"
                disabled={action.busy}
                onClick={() => setDeleting(true)}
              >
                <Trash2 /> Delete
              </Button>
            </div>
          </div>
        }
      >
        <form
          id="supplier-form"
          noValidate
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <Field id="name" label="Name" error={show("name")}>
            {(a11y) => (
              <Input
                {...a11y}
                value={v.name}
                maxLength={80}
                autoComplete="organization"
                placeholder="Amo Byng hatchery"
                onChange={(e) => set("name", e.target.value)}
              />
            )}
          </Field>
          <fieldset className="min-w-0">
            <legend className="mb-2 text-sm font-semibold text-fg">Supplies</legend>
            <div className="flex flex-wrap gap-2">
              {SUPPLIES.map((x) => {
                const on = v.supplies.includes(x);
                return (
                  <button
                    key={x}
                    type="button"
                    aria-pressed={on}
                    onClick={() => set("supplies", on ? v.supplies.filter((y) => y !== x) : [...v.supplies, x])}
                    className={cn(
                      "focus-ring rounded-full border px-3 py-1.5 text-sm font-medium",
                      on ? "border-brand bg-brand-subtle text-brand-fg" : "border-line bg-surface text-fg-muted",
                    )}
                  >
                    {SUPPLY_LABELS[x]}
                  </button>
                );
              })}
            </div>
          </fieldset>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="contactName" label="Contact person" error={show("contactName")} hint="Optional">
              {(a11y) => (
                <Input
                  {...a11y}
                  value={v.contactName}
                  maxLength={120}
                  onChange={(e) => set("contactName", e.target.value)}
                />
              )}
            </Field>
            <Field id="phone" label="Phone" error={show("phone")} hint="Optional">
              {(a11y) => (
                <Input
                  {...a11y}
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="0803 123 4567"
                  value={v.phone}
                  onChange={(e) => set("phone", e.target.value)}
                />
              )}
            </Field>
          </div>

          <fieldset className="min-w-0 space-y-2 rounded-xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold text-fg">Bank account for payments</legend>
            <p className="text-sm text-fg-muted">Optional. Add it to pay them from Fowlex through Paystack.</p>
            <BankAccountField
              value={supplier.bank}
              onChange={(bank) => set("bank", bank)}
              onState={setBankState}
              error={action.fieldError("bank", submitted ? bankError : undefined)}
            />
          </fieldset>

          <Field id="email" label="Email" error={show("email")} hint="Optional">
            {(a11y) => (
              <Input
                {...a11y}
                type="email"
                autoComplete="email"
                value={v.email}
                onChange={(e) => set("email", e.target.value)}
              />
            )}
          </Field>
          <Field id="address" label="Address" error={show("address")} hint="Optional">
            {(a11y) => (
              <Input {...a11y} value={v.address} maxLength={300} onChange={(e) => set("address", e.target.value)} />
            )}
          </Field>
          <Field id="notes" label="Notes" error={show("notes")} hint="Optional: prices, delivery days">
            {(a11y) => (
              <Textarea
                {...a11y}
                rows={2}
                maxLength={500}
                value={v.notes}
                onChange={(e) => set("notes", e.target.value)}
              />
            )}
          </Field>
        </form>
      </Sheet>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${supplier.name}?`}
        description="They leave your suppliers. Their history stays in the audit log."
        confirmLabel="Delete supplier"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/suppliers/${supplier.id}`,
            {},
            { requestId: newRequestId(), label: `${supplier.name}, deleted`, method: "DELETE" },
          );
          onSaved(
            sent.queued
              ? `${supplier.name} deleted on this phone. It sends by itself when you're online.`
              : `${supplier.name} deleted.`,
            supplier,
          );
        }}
      />
    </>
  );
}
