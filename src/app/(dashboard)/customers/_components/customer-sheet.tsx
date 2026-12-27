"use client";

import * as React from "react";
import { Archive, ArchiveRestore, Trash2 } from "lucide-react";

import { Field } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { sendOrKeep } from "@/lib/offline/outbox";
import {
  CUSTOMER_TYPE_LABELS,
  CUSTOMER_TYPES,
  type CustomerInput,
  type CustomerType,
  validateCustomer,
} from "@/lib/customers/rules";
import type { CustomerView } from "@/lib/customers/service";
import { formatPhone } from "@/lib/suppliers/rules";
import { useAction } from "@/lib/use-action";
import { TermsDays } from "./terms-days";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

/**
 * Changes a customer already saved (the full form, for fixing things), archives or deletes one:
 * who they are, how to reach them, how long they have to pay. A new one is the flow
 * (`customer-flow.tsx`).
 */
export function CustomerSheet({
  customer,
  onClose,
  onSaved,
}: {
  customer: CustomerView;
  onClose: () => void;
  /** After a save, with the customer saved (none after a delete). */
  onSaved: (message: string, customer?: CustomerView) => void;
}) {
  const [v, setV] = React.useState<CustomerInput>({
    ...customer,
    phone: customer.phone ? formatPhone(customer.phone) : "",
  });
  const [submitted, setSubmitted] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const action = useAction();
  const errors = validateCustomer(v);
  const show = (f: keyof CustomerInput) => action.fieldError(f, submitted ? errors[f] : undefined);
  const set = <K extends keyof CustomerInput>(k: K, value: CustomerInput[K]) => setV((d) => ({ ...d, [k]: value }));

  const save = () => {
    setSubmitted(true);
    action.clear();
    const first = Object.keys(errors)[0];
    if (first) {
      document.getElementById(first)?.focus();
      return;
    }
    void action.run(
      () =>
        sendOrKeep<CustomerView>(`/api/customers/${customer.id}`, v, {
          requestId: newRequestId(),
          label: `${v.name || customer.name} changed`,
          method: "PATCH",
          version: customer.version,
        }),
      {
        key: "save",
        onSuccess: (sent) =>
          sent.queued
            ? onSaved(`${v.name} saved on this phone. It sends by itself when you're online.`, { ...customer, ...v })
            : onSaved(`${sent.result.name} saved.`, sent.result),
      },
    );
  };

  return (
    <>
      <Sheet
        open
        onClose={() => !action.busy && onClose()}
        title={`Change ${customer.name}`}
        subtitle="Edit customer"
        footer={
          <div className="space-y-2">
            <ActionFeedback action={action} />
            <Button size="lg" fullWidth loading={action.isPending("save")} disabled={action.busy} onClick={save}>
              Save changes
            </Button>
            {!customer.walkIn && (
              <div className="grid grid-cols-2 gap-2">
                <Button
                  changes
                  variant="ghost"
                  loading={action.isPending("status")}
                  disabled={action.busy}
                  onClick={() =>
                    void action.run(
                      () =>
                        sendOrKeep<CustomerView>(
                          `/api/customers/${customer.id}/status`,
                          { status: customer.status === "active" ? "archived" : "active" },
                          {
                            requestId: newRequestId(),
                            label: `${customer.name} ${customer.status === "active" ? "archived" : "back on the list"}`,
                          },
                        ),
                      {
                        key: "status",
                        onSuccess: (sent) => {
                          const saved = sent.queued
                            ? {
                                ...customer,
                                status: customer.status === "active" ? ("archived" as const) : ("active" as const),
                              }
                            : sent.result;
                          onSaved(
                            (saved.status === "archived" ? `${saved.name} archived.` : `${saved.name} is back.`) +
                              (sent.queued ? " Saved on this phone: it sends by itself when you're online." : ""),
                            saved,
                          );
                        },
                      },
                    )
                  }
                >
                  {customer.status === "active" ? (
                    <>
                      <Archive /> Archive
                    </>
                  ) : (
                    <>
                      <ArchiveRestore /> Bring back
                    </>
                  )}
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
            )}
          </div>
        }
      >
        <div className="space-y-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field id="name" label="Name" error={show("name")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  value={v.name}
                  placeholder="The Grill Lounge"
                  maxLength={120}
                  onChange={(e) => set("name", e.target.value)}
                />
              )}
            </Field>
            <Field id="type" label="Kind of customer" error={show("type")}>
              {(a11y) => (
                <Select {...a11y} value={v.type} onChange={(e) => set("type", e.target.value as CustomerType)}>
                  {CUSTOMER_TYPES.map((t) => (
                    <option key={t} value={t}>
                      {CUSTOMER_TYPE_LABELS[t]}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
          </div>

          <fieldset className="min-w-0 space-y-3 rounded-xl border border-line p-4">
            <legend className="px-1 text-sm font-semibold text-fg">Paying</legend>
            <TermsDays
              id="termsDays"
              label="Days they have to pay"
              value={v.termsDays}
              onChange={(d) => set("termsDays", d)}
              error={show("termsDays")}
            />
            <Field
              id="creditLimitKobo"
              label="Most they may owe"
              error={show("creditLimitKobo")}
              hint="Optional. Fowlex warns before an order takes them over it."
            >
              {(a11y) => (
                <MoneyInput
                  {...a11y}
                  value={v.creditLimitKobo}
                  onChange={(k) => set("creditLimitKobo", k)}
                  placeholder="No limit"
                />
              )}
            </Field>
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
            <Field id="email" label="Email" error={show("email")} hint="For invoices and statements">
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
            <Field id="address" label="Delivery address" error={show("address")} hint="Optional">
              {(a11y) => (
                <Input {...a11y} value={v.address} maxLength={300} onChange={(e) => set("address", e.target.value)} />
              )}
            </Field>
          </div>
          <Field id="notes" label="Notes" error={show("notes")} hint="Optional: delivery days, who to call">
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
        </div>
      </Sheet>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${customer.name}?`}
        description="Only for a customer added by mistake. It stays in the audit log. To stop selling to them, archive them instead."
        confirmLabel="Delete customer"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/customers/${customer.id}`,
            {},
            {
              requestId: newRequestId(),
              label: `${customer.name} deleted`,
              method: "DELETE",
            },
          );
          onSaved(
            sent.queued
              ? `${customer.name} deleted on this phone. It's taken off when you're online.`
              : `${customer.name} deleted.`,
          );
        }}
      />
    </>
  );
}
