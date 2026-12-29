"use client";

import * as React from "react";
import { Banknote, CircleCheck, CreditCard, HandCoins, Landmark, PackagePlus } from "lucide-react";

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
  YesNo,
  useAdded,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import { dayWords, naira } from "@/lib/flows/words";
import type { AttachableExpense } from "@/lib/expenses/attach";
import { bulkPot, fitsItem } from "@/lib/expenses/bulk";
import type { PayMethod } from "@/lib/expenses/rules";
import type { ExpenseView } from "@/lib/expenses/service";
import type { ItemView } from "@/lib/inventory/items";
import { quantity as amountOf, type Unit } from "@/lib/inventory/rules";
import { queuedOf, sendOrKeep } from "@/lib/offline/outbox";
import type { SupplierView } from "@/lib/suppliers/service";

type Step = "already" | "pick" | "attach" | "count" | "cost" | "supplier" | "paid" | "day" | "confirm";
type Paid = Extract<PayMethod, "cash" | "transfer" | "pos" | "later">;

const NOT_SAVED = "none";
/** The way the person last paid for something, kept on this phone to choose it for them next time. */
const METHOD_KEY = "fowlex.spend.method";
const PAID: Option<Paid>[] = [
  { value: "cash", title: "Paid in cash", icon: <Banknote aria-hidden /> },
  { value: "transfer", title: "Paid by transfer", detail: "From your own bank app", icon: <Landmark aria-hidden /> },
  { value: "pos", title: "Paid by POS", icon: <CreditCard aria-hidden /> },
  { value: "later", title: "Still owed", detail: "Shows as owed until it's paid", icon: <HandCoins aria-hidden /> },
];
const PAID_WORDS: Record<Paid, string> = {
  cash: "paid in cash",
  transfer: "paid by transfer",
  pos: "paid by POS",
  later: "still owed",
};

/** "already split across 2 things", for an expense that already shares its amount. */
/** "₦2,500", or "about ₦3,333.33" when it doesn't divide exactly. */
const perUnit = (kobo: number, quantity: number) =>
  `${Number.isInteger(kobo / quantity) ? "" : "about "}${naira(Math.round(kobo / quantity))}`;
const splitWords = (n: number) => (n ? `already split across ${n} ${n === 1 ? "thing" : "things"}` : "");

const lastMethod = (): Paid | null => {
  try {
    const kept = window.localStorage.getItem(METHOD_KEY);
    return PAID.some((p) => p.value === kept) ? (kept as Paid) : null;
  } catch {
    return null;
  }
};
const keepMethod = (method: Paid) => {
  try {
    window.localStorage.setItem(METHOD_KEY, method);
  } catch {
    // Private browsing: it's only a convenience.
  }
};
const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;

/**
 * "Used but never bought" put right, one question a screen (docs/flows.md). First: was what it
 * cost already recorded? Yes: choose that expense, and the item is added to it with no price (its
 * amount is shared by usual prices). No: how many, what it all cost, from whom, paid or owed, and
 * the day, then one sentence to confirm, saved as a stock purchase like Buy more.
 */
export function RecordPurchase({
  item,
  suppliers,
  today,
  onClose,
  onDone,
}: {
  item: Pick<ItemView, "id" | "name" | "category" | "unit" | "onHand" | "shortSince" | "lastBought">;
  suppliers: SupplierView[];
  today: string;
  onClose: () => void;
  /** Saved or attached: the page refreshes. */
  onDone: () => void;
}) {
  const missing = Math.max(0, Math.round(-item.onHand * 1000) / 1000);
  // A supplier added from "Who did you buy it from?" is chosen at once.
  const [open, keepAdded] = useAdded(React.useMemo(() => suppliers.filter((s) => !s.archived), [suppliers]));
  const usualSupplier =
    item.lastBought?.supplierId && open.some((s) => s.id === item.lastBought!.supplierId)
      ? item.lastBought.supplierId
      : null;

  const [already, setAlready] = React.useState<boolean | null>(null);
  const [expenses, setExpenses] = React.useState<AttachableExpense[] | null>(null);
  const [expenseId, setExpenseId] = React.useState<string | null>(null);
  // The expenses that look like they paid for this kind of stock come first; the rest on asking.
  const [showAll, setShowAll] = React.useState(false);
  const [count, setCount] = React.useState(missing || 1);
  const [costKobo, setCostKobo] = React.useState<number | null>(null);
  const [supplierId, setSupplierId] = React.useState<string>(usualSupplier ?? NOT_SAVED);
  const [usualMethod] = React.useState(lastMethod);
  const [method, setMethod] = React.useState<Paid | null>(usualMethod);
  const [date, setDate] = React.useState(item.shortSince && item.shortSince <= today ? item.shortSince : today);
  const [payee, setPayee] = React.useState("");
  const [notes, setNotes] = React.useState("");
  const [tried, setTried] = React.useState(false);
  const [busy, setBusy] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [done, setDone] = React.useState<{ sentence: string; offline: boolean } | null>(null);
  const [requestId] = React.useState(newRequestId);

  // Only what Fowlex can't work out: no supplier question with none saved.
  const order: Step[] =
    already === null
      ? ["already"]
      : already
        ? ["already", "pick", "attach"]
        : ["already", "count", "cost", ...(open.length ? (["supplier"] as const) : []), "paid", "day", "confirm"];
  const flow = useFlow(order);
  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  // The expenses to choose from, asked for once when the list is first needed.
  React.useEffect(() => {
    if (flow.at !== "pick" || expenses) return;
    let live = true;
    apiRequest<AttachableExpense[]>("/api/expenses/attachable", "GET")
      .then((list) => live && setExpenses(list))
      .catch((e) => {
        if (!live) return;
        setExpenses([]);
        setFailure(asProblem(e));
      });
    return () => {
      live = false;
    };
  }, [flow.at, expenses]);

  const q = (n: number) => amountOf(n, item.unit as Unit);
  const what = `${q(count)} of ${item.name}`;
  const chosen = expenses?.find((e) => e.id === expenseId) ?? null;
  const supplier = open.find((s) => s.id === supplierId);
  const sentence = `Bought ${what}${supplier ? ` from ${supplier.name}` : payee.trim() ? ` from ${payee.trim()}` : ""} for ${naira(costKobo ?? 0)} on ${dayWords(date, today)}, ${method ? PAID_WORDS[method] : ""}.`;
  const fitting = (expenses ?? []).filter((e) => fitsItem(e, item.category));
  const others = (expenses ?? []).filter((e) => !fitsItem(e, item.category));
  // Nothing fits: everything, with no button to press first.
  const shown = showAll || !fitting.length ? [...fitting, ...others] : fitting;
  const attached = q(missing || count);
  const expenseWords = (e: { number: string; amountKobo: number }, category: string) =>
    `${e.number} (${naira(e.amountKobo)}, ${category.replace(/^./, (c) => c.toLowerCase())})`;
  const attachSentence = chosen
    ? `${item.name} becomes part of ${expenseWords(chosen, chosen.category)}: ${attached}, with no price needed.`
    : "";
  const attachHint = !chosen
    ? ""
    : chosen.bulkCount
      ? `${naira(chosen.leftKobo)} of it is shared with the ${chosen.bulkCount === 1 ? "item" : `${chosen.bulkCount} items`} already on it, by what each usually costs.`
      : `It takes ${chosen.leftKobo === chosen.amountKobo ? "the whole" : "what's left of the"} ${naira(chosen.leftKobo)}, ${perUnit(chosen.leftKobo, missing || count)} a ${item.unit}.`;

  // What stops each step going on, said on the bar once they try.
  const blocker: Partial<Record<Step, string>> = {
    count: count > 0 ? undefined : "Say how many were bought.",
    cost: costKobo ? undefined : "Type what it all cost.",
    paid: method ? undefined : "Say how it was paid, or that it's still owed.",
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    go(order[flow.index + 1]);
  };

  const attach = async () => {
    if (!chosen) return;
    setBusy(true);
    setFailure(null);
    try {
      const expense = await apiRequest<ExpenseView>(`/api/expenses/${chosen.id}/attach`, "POST", {
        itemId: item.id,
        quantity: missing || count,
      });
      const line = expense.lines.find((l) => l.itemId === item.id && l.bulk);
      const bulk = expense.lines.filter((l) => l.bulk);
      const share = line?.totalKobo ?? 0;
      const quantity = line?.quantity ?? (missing || count);
      const eachWords = `${perUnit(share, quantity)} each`;
      const sharing = bulk.length - 1;
      setDone({
        sentence: `${item.name} is now part of ${expenseWords(expense, chosen.category)}. Its share: ${
          sharing
            ? `${naira(share)} of the ${naira(bulkPot(expense))} for ${q(quantity)} (shared by usual price with ${sharing} other ${sharing === 1 ? "item" : "items"}).`
            : `${naira(share)} for ${q(quantity)}, ${eachWords}.`
        }`,
        offline: false,
      });
      onDone();
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    if (!method || !costKobo) return;
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep<ExpenseView>(
        "/api/expenses",
        {
          date,
          supplierId: supplier ? supplier.id : null,
          payeeName: supplier ? "" : payee.trim(),
          batchId: null,
          lines: [{ itemId: item.id, quantity: count, totalKobo: costKobo }],
          deliveryKobo: 0,
          method,
          notes: notes.trim(),
          receipt: null,
          payeeBank: null,
        },
        {
          requestId,
          label: `Bought ${what}`,
          // A supplier added here with no signal goes first; this waits for them.
          after: [queuedOf(supplier) && { requestId: queuedOf(supplier)!, field: "supplierId" }],
        },
      );
      keepMethod(method);
      setDone({ sentence, offline: sent.queued });
      if (!sent.queued) onDone();
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  const title = "Record the purchase";
  if (done)
    return (
      <FlowSheet title={title} onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          title={already ? "Added" : "Saved"}
          offline={done.offline}
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{done.sentence}</ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "attach"
      ? { label: "Add to this expense", onClick: () => void attach(), loading: busy, icon: <PackagePlus /> }
      : flow.at === "confirm"
        ? { label: "Save", onClick: () => void save(), loading: busy, icon: <CircleCheck /> }
        : ["count", "cost", "day"].includes(flow.at)
          ? nextAction(next)
          : null;

  return (
    <FlowSheet
      title={title}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={already === null ? null : order.length}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "already" && (
        <Question
          title="Did you already record what you spent on this?"
          hint={`${q(missing)} of ${item.name} were used and never bought. Bought in bulk with other things, say, as one expense.`}
        >
          <YesNo
            value={already}
            yes="Yes, I recorded it"
            yesDetail="Choose that expense: no price needed"
            no="No, not yet"
            noDetail="Say what it cost now"
            onAnswer={(yes) => {
              setAlready(yes);
              go(yes ? "pick" : "count");
            }}
          />
        </Question>
      )}

      {flow.at === "pick" && (
        <Question
          title="Which expense was it?"
          hint={
            fitting.length && !showAll
              ? "What you spent in the last 90 days that looks like it."
              : "What you spent in the last 90 days."
          }
        >
          {expenses === null ? (
            <p className="text-base text-fg-muted" role="status">
              Finding your expenses…
            </p>
          ) : (
            <PickStep
              label="Search expenses"
              value={expenseId}
              options={shown.map((e) => ({
                id: e.id,
                title: `${naira(e.amountKobo)} · ${dayWords(e.date, today)}`,
                detail: [e.category, e.payee || e.description, e.number, splitWords(e.bulkCount)]
                  .filter(Boolean)
                  .join(" · "),
                words: `${e.description} ${e.payee}`,
              }))}
              onPick={(id) => {
                setExpenseId(id);
                go("attach");
              }}
              empty={
                <div className="space-y-4">
                  <p className="text-base text-fg-muted">Nothing you spent in the last 90 days can take it.</p>
                  <Button
                    size="lg"
                    variant="secondary"
                    fullWidth
                    onClick={() => {
                      setAlready(false);
                      go("count");
                    }}
                  >
                    Record what it cost instead
                  </Button>
                </div>
              }
            />
          )}
          {!showAll && fitting.length > 0 && others.length > 0 && (
            <Button variant="ghost" fullWidth className="mt-3" onClick={() => setShowAll(true)}>
              Show all expenses ({others.length} more)
            </Button>
          )}
        </Question>
      )}

      {flow.at === "attach" && chosen && (
        <Question title="Is this right?">
          <div className="space-y-3">
            <ConfirmSentence>{attachSentence}</ConfirmSentence>
            <p className="text-base text-fg-muted">{attachHint}</p>
          </div>
        </Question>
      )}

      {flow.at === "count" && (
        <Question
          title={`How many ${item.unit}s were bought?`}
          hint={missing ? `${q(missing)} were used and not bought.` : undefined}
        >
          <CountStep
            id="count"
            label={`${item.name}`}
            unit={item.unit}
            value={count}
            onChange={setCount}
            invalid={tried && !!blocker.count}
          />
        </Question>
      )}

      {flow.at === "cost" && (
        <Question title="What did it all cost?" hint={`For all ${q(count)}, not for one.`}>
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

      {flow.at === "supplier" && (
        <Question title="Who did you buy it from?">
          <PickStep
            label="Search suppliers"
            value={supplierId}
            usual={usualSupplier}
            options={[
              ...open.map((s) => ({ id: s.id, title: s.name })),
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
            options={PAID}
            value={method}
            usual={usualMethod}
            onChoose={(m) => {
              setMethod(m);
              go("day");
            }}
          />
        </Question>
      )}

      {flow.at === "day" && (
        <Question title="When was it bought?">
          <DayStep
            value={date}
            onChange={setDate}
            today={today}
            also={item.shortSince ? { label: "The day it ran short", day: item.shortSince } : null}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            <MoreDetail>
              {!supplier && (
                <Field id="payeeName" label="Who was paid" hint="Optional: “Mama Bisi”, “the vet”">
                  {(a11y) => (
                    <Input {...a11y} maxLength={200} value={payee} onChange={(e) => setPayee(e.target.value)} />
                  )}
                </Field>
              )}
              <Field id="notes" label="Notes" hint="Optional">
                {(a11y) => <Input {...a11y} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />}
              </Field>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
