"use client";

import * as React from "react";
import {
  Banknote,
  Boxes,
  CircleCheck,
  CreditCard,
  HandCoins,
  Landmark,
  ListChecks,
  Receipt,
  Send,
  Wrench,
} from "lucide-react";

import { HATCHERY, type SpendDefaults } from "./spend-sheet";
import {
  AmountStep,
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  DayStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  type Option,
  PickStep,
  Question,
  useFlow,
  useAdded,
} from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { FileDrop } from "@/components/ui/file-drop";
import { Input, Textarea } from "@/components/ui/input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { type CategoryView, SYSTEM_CATEGORIES } from "@/lib/expenses/categories";
import type { PayMethod } from "@/lib/expenses/rules";
import type { ExpenseView } from "@/lib/expenses/service";
import { dayWords, naira } from "@/lib/flows/words";
import type { ItemView } from "@/lib/inventory/items";
import { quantity as amountOf, type Unit } from "@/lib/inventory/rules";
import { sendOrKeep } from "@/lib/offline/outbox";
import { maskAccount } from "@/lib/suppliers/rules";
import type { SupplierView } from "@/lib/suppliers/service";
import { uploadReceipt } from "@/lib/upload-client";
import { cn } from "@/lib/utils";
import { useFeature } from "@/lib/workspace";

type Kind = "stock" | "running" | "equipment";
type Step = "for" | "item" | "count" | "cost" | "category" | "amount" | "supplier" | "paid" | "day" | "confirm";
type Paid = Extract<PayMethod, "paystack" | "cash" | "transfer" | "pos" | "later">;

const NOT_SAVED = "none";
const NEW_ITEM = "new";
/** The way and the category last chosen, kept on this phone to choose them next time. */
const METHOD_KEY = "fowlex.spend.method";
const CATEGORY_KEY = "fowlex.spend.category";
const WORDS: Record<Paid, string> = {
  paystack: "paid now through Paystack",
  cash: "paid in cash",
  transfer: "paid by transfer",
  pos: "paid by POS",
  later: "still owed",
};

const read = (key: string) => {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
};
const keep = (key: string, value: string) => {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Private browsing: it's only a convenience.
  }
};
const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * Spend money, one question a screen (docs/flows.md): what it was for (stock, a running cost or
 * equipment), then only what Fowlex can't work out (the item and how many, or the category; what
 * it cost in all; who was paid; paid or owed; the day), and one sentence to confirm. The batch, a
 * receipt, notes and repeating monthly are under "More detail"; several items at once, delivery,
 * a new item and someone's bank account open the full form (`onFull`) with the answers so far, and
 * equipment opens its own flow (equipment-flow.tsx) the same way. Paying now with Paystack saves it owed and hands over to the pay step, as the form does.
 */
export function SpendFlow({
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
  onFull,
}: {
  categories: CategoryView[];
  suppliers: SupplierView[];
  items: ItemView[];
  batches: { id: string; code: string }[];
  hatchery?: boolean;
  today: string;
  canPay: boolean;
  defaults?: SpendDefaults;
  onClose: () => void;
  onSaved: (expense: ExpenseView, options: { pay: boolean }) => void;
  /** The full form, filled in with what's been answered. */
  onFull: (defaults: SpendDefaults) => void;
}) {
  // An item added from "What did you buy?" is chosen at once.
  const [active, keepItem] = useAdded(React.useMemo(() => items.filter((i) => !i.archived), [items]));
  const flows = useFlows();
  // A supplier added from "Who was paid?" is chosen at once.
  const [open, keepAdded] = useAdded(React.useMemo(() => suppliers.filter((s) => !s.archived), [suppliers]));
  const choosable = categories.filter(
    (c) => !c.archived && !SYSTEM_CATEGORIES.includes(c.key) && c.key !== "equipment",
  );
  const canRepeat = useFeature("recurring");
  const online = useFeature("online_payments");

  const [kind, setKind] = React.useState<Kind | null>(
    defaults.kind === "stock" ? "stock" : defaults.kind === "other" ? "running" : null,
  );
  const [itemId, setItemId] = React.useState<string | null>(defaults.itemId ?? null);
  const item = active.find((i) => i.id === itemId);
  const [count, setCount] = React.useState(defaults.quantity ?? 1);
  const [usualCategory] = React.useState(() => {
    const kept = read(CATEGORY_KEY);
    return choosable.some((c) => c.key === kept) ? kept : null;
  });
  const [category, setCategory] = React.useState<string | null>(
    defaults.category && choosable.some((c) => c.key === defaults.category) ? defaults.category : null,
  );
  const [costKobo, setCostKobo] = React.useState<number | null>(null);
  const usualSupplier = (i: ItemView | undefined) =>
    i?.lastBought?.supplierId && open.some((s) => s.id === i.lastBought!.supplierId) ? i.lastBought.supplierId : null;
  const [supplierId, setSupplierId] = React.useState<string>(defaults.supplierId ?? usualSupplier(item) ?? NOT_SAVED);
  const supplier = open.find((s) => s.id === supplierId);
  const [usualMethod] = React.useState(() => {
    const kept = read(METHOD_KEY);
    return ["cash", "transfer", "pos", "later"].includes(kept ?? "") ? (kept as Paid) : null;
  });
  const [method, setMethod] = React.useState<Paid | null>(usualMethod);
  const [date, setDate] = React.useState(defaults.date && defaults.date <= today ? defaults.date : today);
  const [description, setDescription] = React.useState("");
  const [payee, setPayee] = React.useState("");
  const [batchId, setBatchId] = React.useState(defaults.batchId ?? "");
  const [files, setFiles] = React.useState<File[]>([]);
  const [notes, setNotes] = React.useState("");
  const [repeat, setRepeat] = React.useState(false);
  const [detail, setDetail] = React.useState(!!defaults.batchId);
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [queued, setQueued] = React.useState<string | null>(null);
  const [requestId] = React.useState(newRequestId);

  const order: Step[] = [
    ...(defaults.kind ? [] : (["for"] as const)),
    ...(kind === "stock"
      ? ([...(defaults.itemId && item ? [] : (["item"] as const)), "count", "cost"] as const)
      : kind === "running"
        ? (["category", "amount"] as const)
        : []),
    ...(kind && open.length ? (["supplier"] as const) : []),
    ...(kind ? (["paid", "day", "confirm"] as const) : []),
  ];
  const flow = useFlow(order);
  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const after = (step: Step) => order[order.indexOf(step) + 1];
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  const full = (extra: SpendDefaults = {}) =>
    onFull({
      kind: kind === "stock" ? "stock" : "other",
      ...(kind === "equipment" && { category: "equipment" }),
      ...(kind === "running" && category && { category }),
      ...(supplier && { supplierId: supplier.id }),
      ...(item && { itemId: item.id, quantity: count }),
      ...(batchId && batchId !== HATCHERY && { batchId }),
      date,
      ...extra,
    });

  // Paying now through Paystack is for an owner, with online payments, to a saved supplier's checked account.
  const payable = canPay && online && !!supplier?.bank;
  // Offered only when it can work: never a payment the business can't make.
  const paidOptions: Option<Paid>[] = [
    ...(payable && supplier?.bank
      ? [
          {
            value: "paystack" as const,
            title: "Pay now with Paystack",
            detail: `To ${supplier.bank.accountName}, ${supplier.bank.bankName} ${maskAccount(supplier.bank.accountNumber)}. You confirm next.`,
            icon: <Send aria-hidden />,
          },
        ]
      : []),
    { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
    { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
    { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
    { value: "later", title: "Still owed", detail: "Shows as owed until it's paid", icon: <HandCoins aria-hidden /> },
  ];
  const paid: Paid | null = method === "paystack" && !payable ? null : method;

  const categoryName = choosable.find((c) => c.key === category)?.name ?? "";
  const what = item ? `${amountOf(count, item.unit as Unit)} of ${item.name}` : "";
  const to = supplier?.name ?? payee.trim();
  const sentence =
    kind === "stock"
      ? `Bought ${what}${to ? ` from ${to}` : ""} for ${naira(costKobo ?? 0)} on ${dayWords(date, today)}, ${paid ? WORDS[paid] : ""}.`
      : `Spent ${naira(costKobo ?? 0)} on ${(description.trim() || categoryName).replace(/^./, (c) => c.toLowerCase())}${to ? `, paid to ${to}` : ""}, on ${dayWords(date, today)}, ${paid ? WORDS[paid] : ""}.`;

  const blocker: Partial<Record<Step, string>> = {
    count: count > 0 ? undefined : "Say how many were bought.",
    cost: costKobo ? undefined : "Type what it all cost.",
    amount: costKobo ? undefined : "Type how much was spent.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(after(flow.at));
  };

  const save = async () => {
    if (!paid || !costKobo || !kind) return;
    const offline = typeof navigator !== "undefined" && navigator.onLine === false;
    if (offline && paid === "paystack") {
      setFailure({
        status: 0,
        code: "offline",
        message: "Paying with Paystack needs a signal. Save it as owed now, and pay once you're back online.",
      });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const receipt = files[0] && !offline ? await uploadReceipt(files[0]) : null;
      const body = {
        date,
        supplierId: supplier ? supplier.id : null,
        payeeName: supplier ? "" : payee.trim(),
        payeeBank: null,
        batchId: batchId === HATCHERY ? null : batchId || null,
        hatchery: batchId === HATCHERY,
        ...(kind === "stock"
          ? { lines: [{ itemId: item!.id, quantity: count, totalKobo: costKobo }], deliveryKobo: 0 }
          : {
              lines: [],
              category: category!,
              amountKobo: costKobo,
              description: description.trim() || categoryName,
              repeat: canRepeat && repeat,
            }),
        method: paid,
        notes: notes.trim(),
        receipt,
      };
      const sent = await sendOrKeep<ExpenseView>("/api/expenses", body, {
        requestId,
        label: `Spent ${naira(costKobo)}${kind === "stock" ? ` on ${item!.name}` : ` on ${categoryName}`}`,
      });
      if (paid !== "paystack") keep(METHOD_KEY, paid);
      if (kind === "running" && category) keep(CATEGORY_KEY, category);
      if (sent.queued) setQueued(sentence);
      else onSaved(sent.result, { pay: paid === "paystack" });
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  if (queued)
    return (
      <FlowSheet title="Spend money" onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          offline
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{queued}</ConfirmSentence>
          {files[0] && <p className="mt-3 text-base text-fg-muted">Add the receipt to it once it has sent.</p>}
        </FlowDone>
      </FlowSheet>
    );

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label: paid === "paystack" ? `Next: pay ${naira(costKobo ?? 0)}` : paid === "later" ? "Save as owed" : "Save",
          onClick: () => void save(),
          loading: busy,
          icon: paid === "paystack" ? <Send /> : <CircleCheck />,
        }
      : ["count", "cost", "amount", "day"].includes(flow.at)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title="Spend money"
      help={<HelpLink screen="sheet:expense" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={kind ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "for" && (
        <Question title="What was it for?">
          <div className="space-y-4">
            <ChoiceStep<Kind>
              value={kind}
              onChoose={(k) => {
                if (k === "equipment") return onFull({ kind: "other", category: "equipment", date });
                setKind(k);
                go(k === "stock" ? "item" : "category");
              }}
              options={[
                {
                  value: "stock",
                  title: "Stock",
                  detail: "Feed, drugs, vaccines, litter: it goes into the store",
                  icon: <Boxes aria-hidden />,
                },
                {
                  value: "running",
                  title: "A running cost",
                  detail: "Transport, power, labour, repairs, rent",
                  icon: <Receipt aria-hidden />,
                },
                {
                  value: "equipment",
                  title: "Equipment",
                  detail: "Drinkers, a generator: it lasts years",
                  icon: <Wrench aria-hidden />,
                },
              ]}
            />
            <Button variant="ghost" fullWidth onClick={() => onFull({})}>
              <ListChecks /> Several things at once? Use the full form
            </Button>
          </div>
        </Question>
      )}

      {flow.at === "item" && (
        <Question title="What did you buy?">
          <PickStep
            label="Search the store"
            value={itemId}
            options={[
              ...active.map((i) => ({
                id: i.id,
                title: i.name,
                detail: i.lastBought ? `Last ${naira(i.lastBought.unitCostKobo)} a ${i.unit}` : undefined,
              })),
              // Where an item can't be added here, the full form can.
              ...(flows.can("item")
                ? []
                : [{ id: NEW_ITEM, title: "Something not in the store yet", detail: "Opens the full form to add it" }]),
            ]}
            onPick={(id) => {
              if (id === NEW_ITEM) return full({ itemId: undefined, quantity: undefined });
              const chosen = active.find((i) => i.id === id);
              setItemId(id);
              // From whoever sold it last, to start with.
              if (usualSupplier(chosen)) setSupplierId(usualSupplier(chosen)!);
              go("count");
            }}
            add={{
              kind: "item",
              onAdded: (i) => {
                keepItem(i);
                setItemId(i.id);
                go("count");
              },
            }}
          />
        </Question>
      )}

      {flow.at === "count" && item && (
        <Question title={`How many ${item.unit}s?`}>
          <CountStep
            id="count"
            label={item.name}
            unit={item.unit}
            value={count}
            onChange={setCount}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "cost" && item && (
        <Question title="What did it all cost?" hint={`For all ${amountOf(count, item.unit as Unit)}, not for one.`}>
          <AmountStep
            id="costKobo"
            label="Cost in all"
            value={costKobo}
            onChange={setCostKobo}
            usualKobo={item.lastBought ? Math.round(item.lastBought.unitCostKobo * count) : null}
            invalid={tried && !!blocker.cost}
          />
        </Question>
      )}

      {flow.at === "category" && (
        <Question title="What kind of cost?">
          <ChoiceStep
            value={category}
            usual={usualCategory}
            options={choosable.map((c) => ({ value: c.key, title: c.name }))}
            onChoose={(c) => {
              setCategory(c);
              go("amount");
            }}
          />
        </Question>
      )}

      {flow.at === "amount" && (
        <Question title="How much was spent?">
          <AmountStep
            id="amountKobo"
            label="Amount"
            value={costKobo}
            onChange={setCostKobo}
            invalid={tried && !!blocker.amount}
          />
        </Question>
      )}

      {flow.at === "supplier" && (
        <Question title={kind === "stock" ? "Who did you buy it from?" : "Who was paid?"}>
          <PickStep
            label="Search suppliers"
            value={supplierId}
            usual={kind === "stock" ? usualSupplier(item) : null}
            options={[
              ...open.map((s) => ({
                id: s.id,
                title: s.name,
                detail: s.bank ? "Can be paid through Fowlex" : undefined,
              })),
              { id: NOT_SAVED, title: "Someone else", detail: "Not a saved supplier" },
            ]}
            onPick={(id) => {
              setSupplierId(id);
              go("paid");
            }}
            add={{
              kind: "supplier",
              onAdded: (s) => {
                keepAdded(s);
                setSupplierId(s.id);
                go("paid");
              },
            }}
          />
        </Question>
      )}

      {flow.at === "paid" && (
        <Question title="Is it paid?">
          <ChoiceStep
            options={paidOptions}
            value={paid}
            usual={usualMethod}
            onChoose={(m) => {
              setMethod(m);
              go("day");
            }}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title={kind === "stock" ? "When was it bought?" : "When was it spent?"}>
          <DayStep value={date} onChange={setDate} today={today} />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail open={detail} onOpenChange={setDetail}>
              {kind === "running" && (
                <Field id="description" label="What exactly" hint={`Optional: says “${categoryName}” without it`}>
                  {(a11y) => (
                    <Input
                      {...a11y}
                      maxLength={200}
                      placeholder="Diesel for the generator"
                      value={description}
                      onChange={(e) => setDescription(e.target.value)}
                    />
                  )}
                </Field>
              )}
              {!supplier && (
                <Field id="payeeName" label="Who was paid" hint="Optional: “Okada rider”, “Mama Bisi”">
                  {(a11y) => (
                    <Input {...a11y} maxLength={200} value={payee} onChange={(e) => setPayee(e.target.value)} />
                  )}
                </Field>
              )}
              <fieldset className="min-w-0 space-y-2">
                <legend className="text-sm font-semibold text-fg">For batch</legend>
                <div className="flex flex-wrap gap-2">
                  {[
                    { id: "", label: "The whole farm" },
                    ...(hatchery ? [{ id: HATCHERY, label: "The hatchery" }] : []),
                    ...batches.map((b) => ({ id: b.id, label: b.code })),
                  ].map((b) => (
                    <button
                      key={b.id || "farm"}
                      type="button"
                      aria-pressed={batchId === b.id}
                      onClick={() => setBatchId(b.id)}
                      className={cn(
                        "focus-ring min-h-11 rounded-full border px-4 text-sm font-semibold",
                        batchId === b.id
                          ? "border-brand bg-brand-subtle text-brand-fg"
                          : "border-line bg-surface text-fg-muted",
                      )}
                    >
                      {b.label}
                    </button>
                  ))}
                </div>
              </fieldset>
              <FileDrop
                files={files}
                onChange={setFiles}
                label="Receipt"
                hint="Optional. A photo or PDF, up to 5 MB."
                maxSizeMB={5}
                multiple={false}
              />
              <Field id="notes" label="Notes" hint="Optional">
                {(a11y) => (
                  <Textarea
                    {...a11y}
                    rows={2}
                    maxLength={500}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                  />
                )}
              </Field>
              {kind === "running" && canRepeat && (
                <label className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-5 accent-[rgb(var(--brand))]"
                    checked={repeat}
                    onChange={(e) => setRepeat(e.target.checked)}
                  />
                  <span>
                    <span className="block font-semibold text-fg">Repeats every month</span>
                    <span className="text-fg-muted">
                      Rent, security, internet: made again each month, for an owner to approve.
                    </span>
                  </span>
                </label>
              )}
              <Button variant="secondary" fullWidth onClick={() => full()}>
                <ListChecks /> Delivery, more items or a bank account? Use the full form
              </Button>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
