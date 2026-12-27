"use client";

import * as React from "react";
import { Trash2 } from "lucide-react";

import { DisposeFlow } from "./dispose-flow";
import { Field } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Sheet } from "@/components/ui/sheet";
import { lifeWords as lifeLabel } from "@/lib/assets/flow";
import { ASSET_KIND_LABELS, ASSET_KINDS, type AssetInput, type AssetKind, validateAsset } from "@/lib/assets/rules";
import type { AssetView } from "@/lib/assets/service";
import { type AuthError } from "@/lib/auth/client";
import { savedOnPhone } from "@/lib/flows/words";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { formatNaira } from "@/lib/money";

/**
 * Fixing equipment already recorded: every field at once, and deleting it. New equipment is the
 * guided flow (equipment-flow.tsx), and sold or scrapped is its own (dispose-flow.tsx); this full
 * form stays for putting things right.
 */
export function AssetSheet({
  asset,
  today,
  onClose,
  onSaved,
  onDisposed,
}: {
  asset: AssetView;
  today: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** Marked sold or scrapped (its own flow): the page refreshes. */
  onDisposed: () => void;
}) {
  const [v, setV] = React.useState<AssetInput>(asset);
  const [submitted, setSubmitted] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [disposing, setDisposing] = React.useState(false);
  const [deleting, setDeleting] = React.useState(false);
  const errors = validateAsset(v, { today });
  const show = (f: keyof AssetInput) => (failure?.field === f ? failure.message : submitted ? errors[f] : undefined);
  const set = <K extends keyof AssetInput>(k: K, value: AssetInput[K]) => setV((d) => ({ ...d, [k]: value }));
  const locked = !!asset.expenseId;
  const monthly =
    Number.isFinite(v.costKobo) && v.usefulLifeMonths > 0
      ? Math.floor(Math.max(0, v.costKobo - v.salvageKobo) / v.usefulLifeMonths)
      : null;

  const [requestId] = useRequestId();
  const save = async () => {
    setSubmitted(true);
    setFailure(null);
    if (Object.keys(errors).length) return;
    setBusy(true);
    try {
      // A change from the version it was opened at, kept on the phone with no signal.
      const sent = await sendOrKeep(`/api/assets/${asset.id}`, v, {
        requestId,
        label: `${v.name} changed`,
        method: "PATCH",
        version: asset.version,
      });
      onSaved(sent.queued ? savedOnPhone(`${v.name} changed`) : `${v.name} saved.`);
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <Sheet
        open={!disposing}
        onClose={() => !busy && onClose()}
        title={`Change ${asset.name}`}
        subtitle={ASSET_KIND_LABELS[asset.kind]}
        footer={
          <div className="space-y-2">
            <ActionFeedback action={{ failure }} />
            <Button size="lg" fullWidth loading={busy} onClick={() => void save()}>
              Save changes
            </Button>
            {asset.status === "in-use" && (
              <div className="grid grid-cols-2 gap-2">
                <Button changes variant="ghost" onClick={() => setDisposing(true)}>
                  Sold or scrapped
                </Button>
                {!locked && (
                  <Button changes variant="ghost" className="text-danger-fg" onClick={() => setDeleting(true)}>
                    <Trash2 /> Delete
                  </Button>
                )}
              </div>
            )}
          </div>
        }
      >
        <div className="space-y-5">
          <Field id="name" label="Name" error={show("name")}>
            {(a11y) => (
              <Input
                {...a11y}
                value={v.name}
                maxLength={80}
                placeholder="Perkins 20 kVA generator"
                onChange={(e) => set("name", e.target.value)}
              />
            )}
          </Field>
          <Field id="kind" label="What it is" error={show("kind")}>
            {(a11y) => (
              <Select
                {...a11y}
                value={v.kind}
                onChange={(e) => {
                  const kind = e.target.value as AssetKind;
                  // A new asset starts from the usual life for its kind.
                  setV((d) => ({ ...d, kind }));
                }}
              >
                {ASSET_KINDS.map((k) => (
                  <option key={k} value={k}>
                    {ASSET_KIND_LABELS[k]}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field id="costKobo" label="Cost" error={show("costKobo")} hint={locked ? "From its expense" : undefined}>
              {(a11y) => (
                <MoneyInput
                  {...a11y}
                  disabled={locked}
                  value={Number.isFinite(v.costKobo) ? v.costKobo : null}
                  onChange={(k) => set("costKobo", k ?? Number.NaN)}
                  placeholder="600,000.00"
                />
              )}
            </Field>
            <Field id="purchasedOn" label="Bought on" error={show("purchasedOn")}>
              {(a11y) => (
                <Input
                  {...a11y}
                  type="date"
                  disabled={locked}
                  value={v.purchasedOn}
                  max={today}
                  onChange={(e) => set("purchasedOn", e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field
              id="usefulLifeMonths"
              label="Lasts (months)"
              error={show("usefulLifeMonths")}
              hint={lifeLabel(v.usefulLifeMonths || 0)}
            >
              {(a11y) => (
                <Input
                  {...a11y}
                  inputMode="numeric"
                  className="num"
                  value={Number.isFinite(v.usefulLifeMonths) ? String(v.usefulLifeMonths) : ""}
                  onChange={(e) =>
                    set(
                      "usefulLifeMonths",
                      e.target.value === "" ? Number.NaN : Number(e.target.value.replace(/\D/g, "")),
                    )
                  }
                />
              )}
            </Field>
            <Field
              id="salvageKobo"
              label="Worth at the end"
              error={show("salvageKobo")}
              hint="Scrap or resale; often 0"
            >
              {(a11y) => (
                <MoneyInput
                  {...a11y}
                  value={v.salvageKobo}
                  onChange={(k) => set("salvageKobo", k ?? 0)}
                  placeholder="0.00"
                />
              )}
            </Field>
          </div>
          {monthly !== null && (
            <p className="text-sm text-fg-muted" aria-live="polite">
              Costs the farm <strong className="num text-fg">{formatNaira(monthly)}</strong> a month for{" "}
              {lifeLabel(v.usefulLifeMonths)}.
            </p>
          )}
          <Field id="notes" label="Notes" error={show("notes")} hint="Optional: serial number, where it is">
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
      {disposing && (
        <DisposeFlow
          asset={asset}
          today={today}
          onClose={() => {
            setDisposing(false);
            onClose();
          }}
          onSaved={onDisposed}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Delete ${asset.name}?`}
        description="It leaves your equipment and stops costing the farm. It stays in the audit log."
        confirmLabel="Delete equipment"
        onConfirm={async () => {
          const sent = await sendOrKeep(
            `/api/assets/${asset.id}`,
            {},
            { requestId: `${requestId}-del`, label: `${asset.name} deleted`, method: "DELETE" },
          );
          onSaved(sent.queued ? savedOnPhone(`${asset.name} deleted`) : `${asset.name} deleted.`);
        }}
      />
    </>
  );
}
