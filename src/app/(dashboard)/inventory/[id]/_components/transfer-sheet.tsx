"use client";

import * as React from "react";

import { Field } from "@/components/auth";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest } from "@/lib/auth/client";
import type { ItemView } from "@/lib/inventory/items";
import { quantity, unitsOf } from "@/lib/inventory/rules";
import type { Transfer } from "@/lib/inventory/transfers";
import { formatNaira } from "@/lib/money";
import { decimalText } from "@/lib/numbers";
import { useRequestId } from "@/lib/offline/outbox";

/**
 * Moves some of an item to another farm of the business. It leaves this farm at its average cost
 * and arrives there at the same cost, so it isn't spending and isn't usage.
 */
export function TransferSheet({
  item,
  farms,
  today,
  showMoney = true,
  onClose,
  onSaved,
}: {
  item: ItemView;
  /** The business's other farms. */
  farms: { id: string; name: string }[];
  today: string;
  showMoney?: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
}) {
  const [toFarmId, setToFarmId] = React.useState(farms[0]?.id ?? "");
  const [amount, setAmount] = React.useState("");
  const [date, setDate] = React.useState(today);
  const [notes, setNotes] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  // One id for this move: tapped twice, it's made once.
  const [requestId] = useRequestId();
  const n = amount === "" ? Number.NaN : Number(amount);
  const q = (x: number) => quantity(x, item.unit);
  const inStore = Math.max(0, item.onHand);

  const save = async () => {
    setFailure(null);
    setBusy(true);
    try {
      const moved = await apiRequest<Transfer>("/api/inventory/transfers", "POST", {
        itemId: item.id,
        toFarmId,
        quantity: n,
        date,
        notes,
        requestId,
      });
      onSaved(`${q(moved.quantity)} of ${item.name} moved to ${moved.toFarm.name}.`);
    } catch (e) {
      setFailure(e as AuthError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="Move to another farm"
      subtitle={item.name}
      footer={
        <div className="space-y-2">
          <ActionFeedback action={{ failure }} />
          <Button size="lg" fullWidth loading={busy} disabled={!toFarmId || !(n > 0)} onClick={() => void save()}>
            Move stock
          </Button>
        </div>
      }
    >
      <div className="space-y-5">
        <Field
          id="toFarmId"
          label="Move to"
          error={failure?.field === "toFarmId" || failure?.field === "itemId" ? failure.message : undefined}
        >
          {(a11y) => (
            <Select {...a11y} value={toFarmId} onChange={(e) => setToFarmId(e.target.value)}>
              {farms.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field
            id="quantity"
            label={`How many (${unitsOf(item.unit)})`}
            hint={`${q(inStore)} in store`}
            error={failure?.field === "quantity" ? failure.message : undefined}
          >
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="decimal"
                className="num"
                value={amount}
                onChange={(e) => setAmount(decimalText(e.target.value))}
              />
            )}
          </Field>
          <Field id="date" label="Date" error={failure?.field === "date" ? failure.message : undefined}>
            {(a11y) => (
              <Input {...a11y} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            )}
          </Field>
        </div>
        {Number.isFinite(n) && n > inStore ? (
          <p role="status" className="text-sm font-semibold text-warning-fg">
            Only {q(inStore)} in store to move.
          </p>
        ) : (
          <p className="text-sm text-fg-muted">
            {showMoney && Number.isFinite(n) && n > 0 && item.avgCostKobo !== null
              ? `About ${formatNaira(Math.round(n * item.avgCostKobo))} of stock moves at what it cost. `
              : "It moves at what it cost. "}
            Nothing is added to spending.
          </p>
        )}
        <Field id="notes" label="Notes" hint="Optional">
          {(a11y) => <Input {...a11y} value={notes} maxLength={500} onChange={(e) => setNotes(e.target.value)} />}
        </Field>
      </div>
    </Sheet>
  );
}
