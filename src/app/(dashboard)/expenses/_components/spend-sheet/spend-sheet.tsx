"use client";

import * as React from "react";
import { Send } from "lucide-react";
import { toast } from "sonner";

import { type BankState } from "@/components/bank-account-field";
import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { Input, Textarea } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { ActionFeedback } from "@/components/ui/action-feedback";
import { HelpLink } from "@/components/help/help-link";
import { Sheet } from "@/components/ui/sheet";
import { type AssetKind, DEFAULT_LIFE } from "@/lib/assets/rules";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { sendOrKeep } from "@/lib/offline/outbox";
import { type ExpenseInput, expenseTotal, type PayMethod } from "@/lib/expenses/rules";
import { type CategoryView } from "@/lib/expenses/categories";
import type { ExpenseView } from "@/lib/expenses/service";
import type { ItemView } from "@/lib/inventory/items";
import { formatNaira } from "@/lib/money";
import { type BankAccount } from "@/lib/suppliers/rules";
import type { SupplierView } from "@/lib/suppliers/service";
import { ordinal } from "@/lib/recurring/rules";
import { uploadReceipt } from "@/lib/upload-client";
import { useFeature } from "@/lib/workspace";

import { EquipmentFields } from "./equipment-fields";
import { HATCHERY, type Paid, type Row, type SpendDefaults, freshItem, newRequestId } from "./helpers";
import { OtherExpenseFields } from "./other-expense-fields";
import { PaidFields } from "./paid-fields";
import { StockLines } from "./stock-lines";

/**
 * Spending money, in one sheet: buying stock (it goes into inventory) or any other expense, who
 * it's for, how it was paid, and an optional receipt. Choosing Paystack saves it as owed and then
 * hands over to the payment step (`onSaved` with `pay: true`), where an owner confirms the transfer.
 */
export function SpendSheet({
  categories,
  suppliers,
  items,
  batches,
  hatchery = false,
  today,
  canPay,
  defaults = {},
  onClose,
  onSaved,
}: {
  categories: CategoryView[];
  suppliers: SupplierView[];
  items: ItemView[];
  batches: { id: string; code: string }[];
  /** The farm has incubators: their running costs can be charged to the hatchery. */
  hatchery?: boolean;
  today: string;
  canPay: boolean;
  defaults?: SpendDefaults;
  onClose: () => void;
  onSaved: (expense: ExpenseView, options: { pay: boolean }) => void;
}) {
  const active = items.filter((i) => !i.archived);
  const [kind, setKind] = React.useState<"stock" | "other">(defaults.kind ?? "stock");
  // Buying an item again: from whoever sold it last, at the price paid then.
  const again = active.find((i) => i.id === defaults.itemId)?.lastBought;
  const [supplierId, setSupplierId] = React.useState(
    defaults.supplierId ??
      (again?.supplierId && suppliers.some((s) => s.id === again.supplierId) ? again.supplierId : ""),
  );
  const [rows, setRows] = React.useState<Row[]>(() => {
    const item = active.find((i) => i.id === defaults.itemId);
    // Nothing in stock yet: the first line is a new item.
    return [
      {
        key: 0,
        itemId: item?.id ?? "",
        newItem: active.length ? null : freshItem(),
        quantity: item && defaults.quantity ? String(defaults.quantity) : "",
        unitCostKobo: item?.lastBought?.unitCostKobo ?? item?.avgCostKobo ?? null,
      },
    ];
  });
  const [deliveryKobo, setDeliveryKobo] = React.useState<number | null>(null);
  const [category, setCategory] = React.useState<string>(defaults.category ?? "transport");
  const [amountKobo, setAmountKobo] = React.useState<number | null>(null);
  const [description, setDescription] = React.useState("");
  const [payeeName, setPayeeName] = React.useState("");
  const [batchId, setBatchId] = React.useState(defaults.batchId ?? "");
  const [date, setDate] = React.useState(defaults.date && defaults.date <= today ? defaults.date : today);
  const [paid, setPaid] = React.useState<Paid>("already");
  const [how, setHow] = React.useState<Extract<PayMethod, "cash" | "transfer" | "pos">>("cash");
  const [files, setFiles] = React.useState<File[]>([]);
  const [notes, setNotes] = React.useState("");
  // Equipment bought outright can be tracked and its cost spread over its life.
  const [track, setTrack] = React.useState(true);
  const [repeat, setRepeat] = React.useState(false);
  // Monthly repeats come with recurring expenses in the plan.
  const canRepeat = useFeature("recurring");
  const online = useFeature("online_payments");
  const [assetKind, setAssetKind] = React.useState<AssetKind>("generator");
  const [life, setLife] = React.useState(String(DEFAULT_LIFE.generator));
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [requestId] = React.useState(newRequestId);

  const supplier = suppliers.find((s) => s.id === supplierId);
  // Owners can pay a saved supplier with a bank account, or anyone whose account they enter.
  // Paying through Paystack is online payments: without them, it's paid already or owed.
  const payable = canPay && online && (!supplier || !!supplier.bank);
  const [bank, setBank] = React.useState<BankAccount | null>(null);
  const [bankState, setBankState] = React.useState<BankState>("empty");
  const [saveSupplier, setSaveSupplier] = React.useState(false);
  // Paystack is only on the table for a supplier with a checked account.
  const choice: Paid = paid === "paystack" && !payable ? "already" : paid;
  // Someone who isn't a saved supplier: their account, to pay now or for an owner to pay later.
  const askBank = !supplier && (choice === "paystack" || choice === "later");

  const lines = kind === "stock" ? rows.filter((r) => r.itemId || r.newItem) : [];
  const parsed = lines.map((r) => ({
    itemId: r.newItem ? "" : r.itemId,
    quantity: Number(r.quantity),
    unitCostKobo: r.unitCostKobo ?? Number.NaN,
    ...(r.newItem && { newItem: { ...r.newItem, name: r.newItem.name.trim(), reorderLevel: null, notes: "" } }),
  }));
  const total =
    kind === "stock"
      ? expenseTotal({
          lines: parsed.filter((l) => l.quantity > 0 && l.unitCostKobo >= 0),
          deliveryKobo: deliveryKobo ?? 0,
          amountKobo: 0,
        })
      : (amountKobo ?? 0);

  const setRow = (key: number, change: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...change } : r)));

  const save = async () => {
    setFailure(null);
    const unnamed =
      bankState === "partial" || bankState === "checking" || bankState === "not-found" || bankState === "unavailable";
    if (askBank && ((choice === "paystack" && bankState !== "found") || unnamed)) {
      setFailure({
        status: 400,
        code: "invalid",
        message:
          choice === "paystack" && bankState === "empty"
            ? "Enter the bank account to pay."
            : "Finish the bank account so the bank can name it.",
        field: "payeeBank",
      });
      document.getElementById("accountNumber")?.focus();
      return;
    }
    const body: Partial<ExpenseInput> & {
      requestId: string;
      repeat?: boolean;
      saveSupplier?: boolean;
      asset?: Record<string, unknown>;
    } = {
      date,
      supplierId: supplierId || null,
      payeeName: supplier ? "" : payeeName,
      batchId: batchId === HATCHERY ? null : batchId || null,
      hatchery: batchId === HATCHERY,
      lines: kind === "stock" ? parsed : [],
      deliveryKobo: kind === "stock" ? (deliveryKobo ?? 0) : 0,
      ...(kind === "other" && { category, amountKobo: amountKobo ?? 0, description }),
      method: choice === "paystack" ? "paystack" : choice === "later" ? "later" : how,
      notes,
      receipt: null,
      requestId,
      ...(kind === "other" &&
        category === "equipment" &&
        track && {
          asset: { name: description, kind: assetKind, usefulLifeMonths: Number(life), salvageKobo: 0 },
        }),
      payeeBank: askBank && bank ? { bankCode: bank.bankCode, accountNumber: bank.accountNumber } : null,
      saveSupplier: askBank && !!bank && saveSupplier,
      repeat: kind === "other" && category !== "equipment" && canRepeat && repeat,
    };
    if (kind === "stock" && !parsed.length) {
      setFailure({ status: 400, code: "invalid", message: "Add what was bought.", field: "lines.0" });
      return;
    }
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline && choice === "paystack") {
      setFailure({
        status: 0,
        code: "offline",
        message: "Paying with Paystack needs a signal. Save it as owed now, and pay once you're back online.",
      });
      return;
    }
    setBusy(true);
    try {
      // A receipt can't go up with no signal: the expense is kept without it.
      if (files[0] && !offline) body.receipt = await uploadReceipt(files[0]);
      const label = `Spent ${formatNaira(total)}${description.trim() ? ` on ${description.trim()}` : ""}`;
      const sent = await sendOrKeep<ExpenseView>("/api/expenses", body, { requestId, label });
      if (sent.queued) {
        toast.success(
          `No signal: saved on this phone. It sends by itself when the signal is back.${
            files[0] ? " Add the receipt to it then." : ""
          }`,
        );
        onClose();
      } else onSaved(sent.result, { pay: choice === "paystack" });
    } catch (e) {
      setFailure(asProblem(e));
      const field = (e as AuthError).field;
      if (field) document.getElementById(field)?.focus();
    } finally {
      setBusy(false);
    }
  };

  const error = (field: string) => (failure?.field === field ? failure.message : undefined);
  const action =
    choice === "paystack" ? `Next: pay ${formatNaira(total)}` : choice === "later" ? "Save as owed" : "Save";

  return (
    <Sheet
      open
      onClose={() => !busy && onClose()}
      title="Spend money"
      help={<HelpLink screen="sheet:expense" />}
      subtitle="Stock you bought, or any other cost"
      footer={
        <div className="space-y-2">
          <p className="num flex items-baseline justify-between text-sm" aria-live="polite">
            <span className="text-fg-muted">Total</span>
            <span className="text-lg font-semibold text-fg">{formatNaira(total)}</span>
          </p>
          <ActionFeedback action={{ failure }} />
          <Button size="lg" fullWidth loading={busy} onClick={() => void save()}>
            {choice === "paystack" && <Send />} {action}
          </Button>
        </div>
      }
    >
      <div className="space-y-6">
        <Segmented
          label="What kind of spending"
          className="w-full"
          value={kind}
          onChange={setKind}
          options={[
            { value: "stock", label: "Buy stock" },
            { value: "other", label: "Other expense" },
          ]}
        />

        <Field
          id="supplierId"
          label={kind === "stock" ? "Bought from" : "Paid to"}
          error={error("supplierId")}
          hint={suppliers.length ? undefined : "Add suppliers to pay them from Fowlex"}
        >
          {(a11y) => (
            <Select {...a11y} value={supplierId} onChange={(e) => setSupplierId(e.target.value)}>
              <option value="">{kind === "stock" ? "Not a saved supplier" : "Someone else"}</option>
              {suppliers
                .filter((s) => !s.archived || s.id === supplierId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                    {s.bank ? " · can pay" : ""}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        {!supplier && (
          <Field
            id="payeeName"
            label="Who was paid"
            error={error("payeeName")}
            hint="Optional: “Okada rider”, “Mama Bisi”"
          >
            {(a11y) => (
              <Input {...a11y} value={payeeName} maxLength={200} onChange={(e) => setPayeeName(e.target.value)} />
            )}
          </Field>
        )}

        {kind === "stock" ? (
          <StockLines
            rows={rows}
            setRows={setRows}
            setRow={setRow}
            active={active}
            error={error}
            deliveryKobo={deliveryKobo}
            setDeliveryKobo={setDeliveryKobo}
          />
        ) : (
          <OtherExpenseFields
            categories={categories}
            category={category}
            setCategory={setCategory}
            amountKobo={amountKobo}
            setAmountKobo={setAmountKobo}
            description={description}
            setDescription={setDescription}
            error={error}
          />
        )}

        {kind === "other" && category !== "equipment" && canRepeat && (
          <label className="flex items-start gap-3 rounded-xl border border-line p-4 text-sm">
            <input
              type="checkbox"
              className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
              checked={repeat}
              onChange={(e) => setRepeat(e.target.checked)}
            />
            <span>
              <span className="block font-semibold text-fg">Repeats every month</span>
              <span className="text-fg-muted">
                Rent, security, internet: made again on the {ordinal(Number(date.slice(8, 10)))} of each month, waiting
                for an owner to approve it.
              </span>
            </span>
          </label>
        )}

        {kind === "other" && category === "equipment" && (
          <EquipmentFields
            track={track}
            setTrack={setTrack}
            assetKind={assetKind}
            setAssetKind={setAssetKind}
            life={life}
            setLife={setLife}
            error={error}
          />
        )}

        <div className="grid grid-cols-2 gap-3">
          <Field id="batchId" label="For batch" error={error("batchId")} hint="Optional">
            {(a11y) => (
              <Select {...a11y} value={batchId} onChange={(e) => setBatchId(e.target.value)}>
                <option value="">The whole farm</option>
                {hatchery && <option value={HATCHERY}>The hatchery (incubators)</option>}
                {batches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field id="date" label="Date" error={error("date")}>
            {(a11y) => (
              <Input {...a11y} type="date" value={date} max={today} onChange={(e) => setDate(e.target.value)} />
            )}
          </Field>
        </div>

        <PaidFields
          payable={payable}
          choice={choice}
          setPaid={setPaid}
          supplier={supplier}
          bank={bank}
          setBank={setBank}
          setBankState={setBankState}
          askBank={askBank}
          saveSupplier={saveSupplier}
          setSaveSupplier={setSaveSupplier}
          payeeName={payeeName}
          how={how}
          setHow={setHow}
          error={error}
        />

        <FileDrop
          files={files}
          onChange={setFiles}
          label="Receipt"
          hint="Optional. A photo or PDF, up to 5 MB."
          maxSizeMB={5}
        />
        {error("receipt") && <p className="text-[13px] font-medium text-danger-fg">{error("receipt")}</p>}

        <Field id="notes" label="Notes" hint="Optional">
          {(a11y) => (
            <Textarea {...a11y} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
          )}
        </Field>
      </div>
    </Sheet>
  );
}
