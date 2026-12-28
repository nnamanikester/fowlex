"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Trash2 } from "lucide-react";
import { toast } from "sonner";

import type { StockChoice } from "./health-flow";
import { newRequestId } from "./health-flow/helpers";
import { Field } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { DecimalInput } from "@/components/ui/decimal-input";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { HelpLink } from "@/components/help/help-link";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError } from "@/lib/auth/client";
import { refreshWhenOnline, sendOrKeep } from "@/lib/offline/outbox";
import type { BatchView } from "@/lib/batches/service";
import { type Dose, HEALTH_KINDS, type HealthInput, KIND_LABELS, ROUTES, validateHealth } from "@/lib/health/rules";
import type { HealthView } from "@/lib/health/service";
import { quantity } from "@/lib/inventory/rules";

type Draft = Omit<HealthInput, "batchId">;

/**
 * The full form, for fixing a health record already saved (and deleting it). New records are
 * the guided flow (`health-flow.tsx`).
 */
export function HealthSheet({
  batch,
  plan,
  event,
  initial,
  stock,
  today,
  canDelete,
  onClose,
}: {
  stock: StockChoice[];
  batch: BatchView;
  plan: Dose[];
  event: HealthView;
  initial: Draft;
  today: string;
  canDelete: boolean;
  onClose: () => void;
}) {
  const router = useRouter();
  const [v, setV] = React.useState<Draft>(initial);
  const [submitted, setSubmitted] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  // A vaccine or drug from stock, or bought for this (with its cost and how it was paid).
  const [source, setSource] = React.useState<"stock" | "bought">(initial.itemId ? "stock" : "bought");
  const fromStock = v.kind !== "vet-visit" && source === "stock" && stock.length > 0;
  const item = stock.find((s) => s.id === v.itemId);

  const set = <K extends keyof Draft>(name: K, value: Draft[K]) => setV((d) => ({ ...d, [name]: value }));
  const errors = validateHealth({ ...v, batchId: batch.id }, { today, placedOn: batch.placedOn });
  const show = (name: keyof Draft) => (submitted ? errors[name] : undefined);
  // Doses still to give, plus the one this record already counts as.
  const doses = plan.filter((d) => d.state !== "given" || d.key === event.scheduleKey);

  const save = async () => {
    setSubmitted(true);
    setFailure(null);
    const first = Object.keys(errors)[0];
    if (first) {
      document.getElementById(`health-${first}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const body = {
        ...v,
        batchId: batch.id,
        itemId: fromStock ? v.itemId : null,
        quantity: fromStock ? v.quantity : null,
        costKobo: fromStock ? 0 : v.costKobo,
      };
      // From the version it was opened at: changed on another phone since is a conflict, never an overwrite.
      const sent = await sendOrKeep(`/api/health/${event.id}`, body, {
        requestId: newRequestId(),
        label: `${body.product || "Health record"} for ${batch.code}, changed`,
        method: "PATCH",
        version: event.version,
      });
      toast.success(
        sent.queued ? "Changed on this phone. It sends by itself when you're online." : "Health record updated.",
      );
      refreshWhenOnline(router);
      onClose();
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    const sent = await sendOrKeep(
      `/api/health/${event.id}`,
      {},
      {
        requestId: newRequestId(),
        label: `${event.product || "Health record"} for ${batch.code}, deleted`,
        method: "DELETE",
      },
    );
    toast.success(
      sent.queued ? "Deleted on this phone. It sends by itself when you're online." : "Health record deleted.",
    );
    refreshWhenOnline(router);
    onClose();
  };

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="Fix a health record"
      help={<HelpLink screen="sheet:health" />}
      subtitle={`${batch.code} · ${batch.houseName}`}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={{ failure }} />
          <Button type="submit" form="health-form" size="lg" fullWidth loading={busy}>
            Save changes
          </Button>
          {canDelete && (
            <Button changes variant="ghost" fullWidth onClick={() => setDeleting(true)}>
              <Trash2 /> Delete record
            </Button>
          )}
        </div>
      }
    >
      <form
        id="health-form"
        noValidate
        className="space-y-5"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <Segmented
          label="What happened"
          value={v.kind}
          onChange={(kind) =>
            setV((d) => ({
              ...d,
              kind,
              scheduleKey: kind === "vaccination" ? d.scheduleKey : null,
              withdrawalDays: kind === "medication" ? d.withdrawalDays : 0,
            }))
          }
          options={HEALTH_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
          className="w-full"
        />

        {v.kind === "vaccination" && (
          <Field id="health-scheduleKey" label="Programme dose" error={show("scheduleKey")}>
            {(a11y) => (
              <Select
                {...a11y}
                value={v.scheduleKey ?? ""}
                onChange={(e) => {
                  const dose = plan.find((d) => d.key === e.target.value);
                  setV((d) => ({
                    ...d,
                    scheduleKey: dose?.key ?? null,
                    product: dose ? dose.vaccine : d.product,
                    route: dose ? dose.route : d.route,
                  }));
                }}
              >
                {doses.map((d) => (
                  <option key={d.key} value={d.key}>
                    Day {d.day}: {d.vaccine}
                  </option>
                ))}
                <option value="">Not in the programme</option>
              </Select>
            )}
          </Field>
        )}

        {v.kind !== "vet-visit" && stock.length > 0 && (
          <Segmented
            label="Where it came from"
            className="w-full"
            value={source}
            onChange={setSource}
            options={[
              { value: "bought", label: "Bought for this" },
              { value: "stock", label: "From your stock" },
            ]}
          />
        )}
        {fromStock && (
          <div className="grid grid-cols-2 gap-3">
            <Field id="health-itemId" label="Item" error={show("itemId")}>
              {(a11y) => (
                <Select
                  {...a11y}
                  value={v.itemId ?? ""}
                  onChange={(e) => {
                    const chosen = stock.find((s) => s.id === e.target.value);
                    setV((d) => ({
                      ...d,
                      itemId: chosen?.id ?? null,
                      product: chosen ? chosen.name : d.product,
                      // The drug's withdrawal period, from its item, so nobody has to look it up.
                      withdrawalDays: chosen?.withdrawalDays ?? d.withdrawalDays,
                    }));
                  }}
                >
                  <option value="">Choose…</option>
                  {stock.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field
              id="health-quantity"
              label={item ? `How many ${item.unit}s` : "How many"}
              error={show("quantity")}
              hint={item ? `${quantity(item.onHand, item.unit as never)} left` : undefined}
            >
              {(a11y) => (
                <DecimalInput
                  {...a11y}
                  className="num"
                  value={v.quantity ?? null}
                  onValueChange={(n) => set("quantity", n)}
                />
              )}
            </Field>
          </div>
        )}
        <Field
          id="health-product"
          label={v.kind === "vet-visit" ? "Vet or clinic" : v.kind === "vaccination" ? "Vaccine" : "Drug"}
          error={show("product")}
          hint={v.kind === "vet-visit" ? "Optional" : undefined}
        >
          {(a11y) => (
            <Input
              {...a11y}
              value={v.product}
              maxLength={120}
              placeholder={v.kind === "medication" ? "Amprolium" : undefined}
              onChange={(e) => set("product", e.target.value)}
            />
          )}
        </Field>

        {v.kind !== "vet-visit" && (
          <div className="grid grid-cols-2 gap-3">
            <Field id="health-route" label="Method" error={show("route")}>
              {(a11y) => (
                <Select {...a11y} value={v.route} onChange={(e) => set("route", e.target.value)}>
                  <option value="">Choose…</option>
                  {[...new Set([...ROUTES, v.route].filter(Boolean))].map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field id="health-dose" label="Dose" error={show("dose")} hint="Optional">
              {(a11y) => (
                <Input
                  {...a11y}
                  value={v.dose}
                  maxLength={120}
                  placeholder="1 vial / 1,000"
                  onChange={(e) => set("dose", e.target.value)}
                />
              )}
            </Field>
          </div>
        )}

        {v.kind === "medication" && (
          <Field
            id="health-withdrawalDays"
            label="Withdrawal (days)"
            error={show("withdrawalDays")}
            hint="On the label. Birds can't be sold for meat until it's over."
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="numeric"
                className="num"
                value={Number.isFinite(v.withdrawalDays) ? String(v.withdrawalDays) : ""}
                onChange={(e) =>
                  set("withdrawalDays", e.target.value === "" ? 0 : Number(e.target.value.replace(/\D/g, "")))
                }
              />
            )}
          </Field>
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field id="health-date" label="Date" error={show("date")}>
            {(a11y) => (
              <Input
                {...a11y}
                type="date"
                value={v.date}
                min={batch.placedOn}
                max={today}
                onChange={(e) => set("date", e.target.value)}
              />
            )}
          </Field>
          {!fromStock && (
            <Field id="health-costKobo" label="Cost" error={show("costKobo")} hint="Optional">
              {(a11y) => (
                <MoneyInput
                  {...a11y}
                  value={v.costKobo || null}
                  onChange={(k) => set("costKobo", k ?? 0)}
                  placeholder="0.00"
                />
              )}
            </Field>
          )}
        </div>
        {!fromStock && v.costKobo > 0 && (
          <p className="-mt-2 text-xs text-fg-muted">
            Recorded under Expenses for {batch.code}, so you don&apos;t enter it twice.
          </p>
        )}

        <Field id="health-givenBy" label="Done by" error={show("givenBy")} hint="Optional">
          {(a11y) => (
            <Input {...a11y} value={v.givenBy} maxLength={120} onChange={(e) => set("givenBy", e.target.value)} />
          )}
        </Field>

        <Field
          id="health-notes"
          label="Notes"
          error={show("notes")}
          hint={v.kind === "vet-visit" ? "What the vet found and advised" : "Optional"}
        >
          {(a11y) => (
            <Textarea
              {...a11y}
              rows={3}
              maxLength={500}
              value={v.notes}
              onChange={(e) => set("notes", e.target.value)}
            />
          )}
        </Field>
      </form>

      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        onConfirm={remove}
        title="Delete this health record?"
        description="It stays in the audit log. A programme dose shows as not given again."
        confirmLabel="Delete record"
      />
    </Sheet>
  );
}
