"use client";

import * as React from "react";
import { CircleCheck, FileText, Trash2, X } from "lucide-react";

import { Field } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { sendOrKeep } from "@/lib/offline/outbox";
import {
  type ContractInput,
  DELIVERY_EVERY,
  DELIVERY_LABELS,
  type DeliveryEvery,
  endAfter,
  type MinPer,
  PER_UNIT,
  type Pricing,
  PRICING_LABELS,
  STATUS_LABELS,
  validateContract,
} from "@/lib/contracts/rules";
import type { ContractView } from "@/lib/contracts/service";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { useAction } from "@/lib/use-action";

export const STATUS_TONE = { draft: "neutral", active: "success", expired: "neutral", terminated: "warning" } as const;
const LENGTHS = [3, 6, 12];
const day = (d: string) => formatRange({ from: d, to: d });

/**
 * Opens a contract already written (the full form, for fixing things): a draft is finished, made
 * active or deleted; a running one is changed or ended early; an ended one is shown as it was
 * agreed. A new one is the flow (`contract-flow.tsx`).
 */
export function ContractSheet({
  contract,
  today,
  canWrite,
  canApprove = false,
  onClose,
  onSaved,
}: {
  /** An owner: changes to an agreed contract apply at once instead of waiting for approval. */
  canApprove?: boolean;
  contract: ContractView;
  today: string;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [v, setV] = React.useState<ContractInput>(contract);
  const [files, setFiles] = React.useState<File[]>([]);
  const [submitted, setSubmitted] = React.useState(false);
  const [confirm, setConfirm] = React.useState<"delete" | "end" | null>(null);
  const [endOn, setEndOn] = React.useState(today);
  const [reason, setReason] = React.useState("");
  const action = useAction();
  const errors = validateContract({ ...v, priceKobo: Number.isFinite(v.priceKobo) ? v.priceKobo : undefined });
  const show = (f: keyof ContractInput) => action.fieldError(f, submitted ? errors[f] : undefined);
  const set = <K extends keyof ContractInput>(k: K, value: ContractInput[K]) => setV((d) => ({ ...d, [k]: value }));

  const status = contract.status;
  const ended = status === "expired" || status === "terminated";
  const editable = canWrite && !ended;
  const months = LENGTHS.find((m) => endAfter(v.startDate, m) === v.endDate);

  const save = (activate: boolean) => {
    setSubmitted(true);
    action.clear();
    const firstError = Object.keys(errors)[0];
    if (firstError) {
      document.getElementById(firstError)?.focus();
      return;
    }
    const key = activate ? "activate" : "save";
    void action.run(
      async () => {
        // A signed copy goes up with the change (kept on the phone with no signal); the change is
        // sent from the version it was opened at, and making it active waits behind it.
        const changeId = newId();
        const changed = await sendOrKeep<ContractView>(
          `/api/contracts/${contract.id}`,
          { ...v, reason },
          {
            requestId: changeId,
            label: `Changes to ${contract.number}`,
            method: "PATCH",
            version: contract.version,
            files: files[0] ? [{ field: "document", file: files[0] }] : [],
          },
        );
        if (!activate) return changed;
        return sendOrKeep<ContractView>(
          `/api/contracts/${contract.id}/activate`,
          {},
          {
            requestId: newId(),
            label: `Make ${contract.number} active`,
            after: [changed.queued && { requestId: changeId, field: "contractId" }],
          },
        );
      },
      {
        key,
        onSuccess: (sent) => {
          if (sent.queued) return onSaved(`${contract.number}: ${KEPT}`);
          const saved = sent.result;
          onSaved(
            activate
              ? `${saved.number} is active: ${saved.customerName}'s orders use its price.`
              : saved.pendingChange?.status === "pending" && !canApprove
                ? `Sent to an owner: ${saved.number} keeps its terms until they approve the change.`
                : `${saved.number} saved.`,
          );
        },
      },
    );
  };

  return (
    <>
      <Sheet
        open
        onClose={() => !action.busy && onClose()}
        title={`${contract.number} · ${contract.customerName}`}
        subtitle={
          <span className="inline-flex items-center gap-2">
            <Badge tone={STATUS_TONE[status]}>{STATUS_LABELS[status]}</Badge>
            {day(contract.startDate)} to {day(contract.terminatedOn ?? contract.endDate)}
          </span>
        }
        footer={
          editable ? (
            <div className="space-y-2">
              <ActionFeedback action={action} />
              {status === "draft" ? (
                <div className="grid grid-cols-2 gap-2">
                  <Button
                    changes
                    variant="secondary"
                    size="lg"
                    loading={action.isPending("save")}
                    disabled={action.busy}
                    onClick={() => save(false)}
                  >
                    Save as draft
                  </Button>
                  <Button
                    size="lg"
                    loading={action.isPending("activate")}
                    disabled={action.busy}
                    onClick={() => save(true)}
                  >
                    <CircleCheck /> Make it active
                  </Button>
                </div>
              ) : (
                <Button
                  size="lg"
                  fullWidth
                  loading={action.isPending("save")}
                  disabled={action.busy}
                  onClick={() => save(false)}
                >
                  {canApprove ? "Save changes" : "Ask an owner to approve"}
                </Button>
              )}
              {status === "draft" && (
                <Button
                  changes
                  variant="ghost"
                  fullWidth
                  className="text-danger-fg"
                  disabled={action.busy}
                  onClick={() => setConfirm("delete")}
                >
                  <Trash2 /> Delete draft
                </Button>
              )}
              {status === "active" && (
                <Button changes variant="ghost" fullWidth disabled={action.busy} onClick={() => setConfirm("end")}>
                  End it early
                </Button>
              )}
            </div>
          ) : undefined
        }
      >
        <div className="space-y-5">
          {status === "active" && editable && (
            <div className="space-y-3 rounded-xl border border-brand-line bg-brand-subtle px-4 py-3">
              <p className="text-sm text-fg">
                {canApprove
                  ? "This contract is agreed: your change applies at once and is kept on its record."
                  : "This contract is agreed: an owner approves any change before it applies. Until then it keeps its terms."}
              </p>
              <Field id="reason" label="Why the change?" hint="Optional: shown to whoever approves it">
                {(a11y) => (
                  <Input
                    {...a11y}
                    value={reason}
                    maxLength={500}
                    placeholder="Feed prices went up"
                    onChange={(e) => setReason(e.target.value)}
                  />
                )}
              </Field>
            </div>
          )}
          {ended && (
            <p className="rounded-xl border border-line bg-surface-subtle px-3 py-2.5 text-sm text-fg">
              This contract has ended, so it stays as it was agreed. Write a new one to keep selling on contract.
            </p>
          )}
          {status === "active" && (
            <p className="rounded-xl border border-success-line bg-success-subtle px-3 py-2.5 text-sm text-fg">
              Running: {contract.customerName}&apos;s orders until {day(contract.endDate)} are priced at{" "}
              <strong>
                {formatNaira(contract.priceKobo)} {PER_UNIT[contract.pricing]}
              </strong>
              .
            </p>
          )}

          <fieldset disabled={!editable} className="min-w-0 space-y-5">
            <fieldset className="min-w-0 space-y-3 rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-semibold text-fg">Price</legend>
              <Segmented
                label="Priced"
                className="w-full"
                value={v.pricing}
                onChange={(p: Pricing) => set("pricing", p)}
                options={[
                  { value: "perKg", label: PRICING_LABELS.perKg },
                  { value: "perBird", label: PRICING_LABELS.perBird },
                ]}
              />
              <Field id="priceKobo" label={`Price ${PER_UNIT[v.pricing]}`} error={show("priceKobo")}>
                {(a11y) => (
                  <MoneyInput
                    {...a11y}
                    value={Number.isFinite(v.priceKobo) ? v.priceKobo : null}
                    onChange={(k) => set("priceKobo", k ?? Number.NaN)}
                    placeholder={v.pricing === "perKg" ? "3,200.00" : "8,500.00"}
                  />
                )}
              </Field>
              <Field id="reviewOn" label="Prices can be reviewed on" error={show("reviewOn")} hint="Optional">
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="date"
                    value={v.reviewOn ?? ""}
                    min={v.startDate}
                    onChange={(e) => set("reviewOn", e.target.value || null)}
                  />
                )}
              </Field>
            </fieldset>

            <fieldset className="min-w-0 space-y-3 rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-semibold text-fg">How long</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field id="startDate" label="Starts" error={show("startDate")}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      type="date"
                      value={v.startDate}
                      onChange={(e) => {
                        const start = e.target.value;
                        // Keep the same length when the start moves.
                        setV((d) => ({
                          ...d,
                          startDate: start,
                          endDate: months && start ? endAfter(start, months) : d.endDate,
                        }));
                      }}
                    />
                  )}
                </Field>
                <Field id="endDate" label="Ends" error={show("endDate")}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      type="date"
                      value={v.endDate}
                      min={v.startDate}
                      onChange={(e) => set("endDate", e.target.value)}
                    />
                  )}
                </Field>
              </div>
              <div role="group" aria-label="Length" className="flex flex-wrap gap-2">
                {LENGTHS.map((m) => (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={months === m}
                    onClick={() => v.startDate && set("endDate", endAfter(v.startDate, m))}
                    className="focus-ring min-h-10 rounded-lg border border-line px-3 text-sm font-semibold text-fg aria-pressed:border-brand aria-pressed:bg-brand-subtle"
                  >
                    {m} months
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="min-w-0 space-y-3 rounded-xl border border-line p-4">
              <legend className="px-1 text-sm font-semibold text-fg">Birds and deliveries</legend>
              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-3">
                <Field id="minBirds" label="The fewest birds they take" error={show("minBirds")} hint="Optional">
                  {(a11y) => (
                    <Input
                      {...a11y}
                      inputMode="numeric"
                      className="num"
                      placeholder="200"
                      value={v.minBirds ?? ""}
                      onChange={(e) => {
                        const n = e.target.value.replace(/\D/g, "").slice(0, 7);
                        set("minBirds", n ? Number(n) : null);
                      }}
                    />
                  )}
                </Field>
                <Segmented
                  label="Each"
                  value={v.minPer}
                  onChange={(p: MinPer) => set("minPer", p)}
                  options={[
                    { value: "week", label: "a week" },
                    { value: "month", label: "a month" },
                  ]}
                />
              </div>
              <Field id="deliveryEvery" label="Deliveries" error={show("deliveryEvery")}>
                {(a11y) => (
                  <Select
                    {...a11y}
                    value={v.deliveryEvery}
                    onChange={(e) => set("deliveryEvery", e.target.value as DeliveryEvery)}
                  >
                    {DELIVERY_EVERY.map((d) => (
                      <option key={d} value={d}>
                        {DELIVERY_LABELS[d]}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field id="termsDays" label="Days to pay each invoice" error={show("termsDays")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    inputMode="numeric"
                    className="num"
                    value={String(v.termsDays)}
                    onChange={(e) => set("termsDays", Number(e.target.value.replace(/\D/g, "").slice(0, 3) || 0))}
                  />
                )}
              </Field>
            </fieldset>

            <div className="space-y-2">
              <p className="text-sm font-semibold text-fg">Signed contract</p>
              {v.document && !files.length ? (
                <div className="flex items-center gap-2 rounded-xl border border-line px-3 py-2.5 text-sm">
                  <FileText className="size-4 text-fg-muted" aria-hidden />
                  <a
                    href={v.document.url}
                    target="_blank"
                    rel="noreferrer"
                    className="focus-ring min-w-0 flex-1 truncate rounded font-semibold text-brand-fg"
                  >
                    {v.document.name || "The signed contract"}
                  </a>
                  {editable && (
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Remove the signed contract"
                      onClick={() => set("document", null)}
                    >
                      <X />
                    </Button>
                  )}
                </div>
              ) : (
                editable && (
                  <FileDrop
                    files={files}
                    onChange={setFiles}
                    multiple={false}
                    label="Attach the signed copy"
                    hint="Optional. A PDF or photo, up to 5 MB."
                    maxSizeMB={5}
                  />
                )
              )}
              {!editable && !v.document && <p className="text-sm text-fg-subtle">None attached</p>}
            </div>

            <Field id="notes" label="Notes" error={show("notes")} hint="Optional: anything else agreed">
              {(a11y) => (
                <Textarea
                  {...a11y}
                  rows={2}
                  maxLength={1000}
                  value={v.notes}
                  onChange={(e) => set("notes", e.target.value)}
                />
              )}
            </Field>
          </fieldset>
        </div>
      </Sheet>

      <ConfirmDialog
        open={confirm === "delete"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`Delete ${contract.number}?`}
        description="It's only a draft, so nothing used it. It stays in the audit log."
        confirmLabel="Delete draft"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/contracts/${contract.id}`,
            {},
            { requestId: newId(), label: `Delete ${contract.number}`, method: "DELETE" },
          );
          onSaved(sent.queued ? `Deleting ${contract.number}: ${KEPT}` : `${contract.number} deleted.`);
        }}
      />
      <ConfirmDialog
        open={confirm === "end"}
        onOpenChange={(open) => !open && setConfirm(null)}
        title={`End ${contract.number} early?`}
        destructive={false}
        description={
          <span className="block space-y-3">
            <span className="block">
              {contract.customerName}&apos;s orders from then on are priced without it. It stays on record.
            </span>
            <label className="block text-left">
              <span className="text-xs font-semibold text-fg-muted">The last day it applied</span>
              <Input
                type="date"
                value={endOn}
                min={contract.startDate}
                max={today}
                onChange={(e) => setEndOn(e.target.value)}
              />
            </label>
          </span>
        }
        confirmLabel="End contract"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/contracts/${contract.id}/end`,
            { on: endOn },
            { requestId: newId(), label: `End ${contract.number}` },
          );
          onSaved(sent.queued ? `Ending ${contract.number}: ${KEPT}` : `${contract.number} has ended.`);
        }}
      />
    </>
  );
}

const KEPT = "saved on this phone. It sends by itself when you're online.";
const newId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;
