"use client";

import * as React from "react";
import { FileCheck, LoaderCircle, Send } from "lucide-react";

import {
  Choice,
  ConfirmSentence,
  FlowBar,
  FlowSheet,
  MoreDetail,
  PickStep,
  Question,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { type AuthError, asProblem } from "@/lib/auth/client";
import { dayWords, naira, unbroken } from "@/lib/flows/words";
import { invoiceTotals } from "@/lib/invoices/rules";
import { invoiceOnPhone, invoiceOnPhoneWords } from "@/lib/invoices/on-phone";
import type { InvoiceView } from "@/lib/invoices/service";
import { newObjectId } from "@/lib/offline/object-id";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { fetchOrSnapshot } from "@/lib/offline/snapshots";
import type { Paged } from "@/lib/paging";
import type { OrderView } from "@/lib/sales/service";

type Step = "who" | "orders";
type Customer = { id: string; name: string; email: string };

/** The customer billed last on this phone: usually the next one too. */
const WHO = "fowlex.invoice.customer";
const kept = () => {
  try {
    return window.localStorage.getItem(WHO);
  } catch {
    return null;
  }
};

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString("en-NG")} ${n === 1 ? one : more}`;

/** "100 birds", "100 birds and 5 trays of eggs", "50 day-old chicks". */
export function orderWords(o: Pick<OrderView, "lines" | "eggLines" | "chickLines">) {
  const birds = o.lines.reduce((n, l) => n + l.birds, 0);
  const trays = (o.eggLines ?? []).reduce((n, l) => n + l.trays, 0);
  const chicks = (o.chickLines ?? []).reduce((n, l) => n + l.chicks, 0);
  const parts = [
    birds > 0 && many(birds, "bird"),
    trays > 0 && `${many(trays, "tray")} of eggs`,
    chicks > 0 && many(chicks, "day-old chick"),
  ].filter((p): p is string => !!p);
  return parts.length > 1 ? `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}` : (parts[0] ?? "");
}

/** Delivered orders not on an invoice yet: one customer's, or everyone's, the most a page holds (PAGE_MAX). */
const billableUrl = (customerId?: string) =>
  `/api/sales?billable=1&size=200${customerId ? `&customerId=${customerId}` : ""}`;
/** Those orders, from the server, or as this phone last saw them with no signal. */
const billable = (customerId?: string) =>
  fetchOrSnapshot<Paged<OrderView>>(billableUrl(customerId), {
    part: "invoices.billable",
    args: { customerId: customerId ?? null },
  }).then((s) => s.data);

/**
 * Bills a customer (docs/flows.md, "Invoices"): whose (only customers with delivered orders not yet
 * billed, with what's waiting), then their orders, every one already ticked, with the sentence and
 * Send. Two taps for all of them. A discount, the invoice date, a note and saving it as a draft to
 * check first are "More detail". With no email for the customer, it's saved to send later.
 */
export function InvoiceFlow({
  customers,
  customerId: given,
  orderIds,
  vatRateBps,
  today,
  onClose,
  onSaved,
}: {
  customers: Customer[];
  /** Billing this customer (from their page, or an order's "Make an invoice"): whose isn't asked. */
  customerId?: string;
  /** Orders to tick to start with; all of the customer's when none are given. */
  orderIds?: string[];
  vatRateBps: number | null;
  today: string;
  onClose: () => void;
  onSaved: (message: string, invoice: InvoiceView) => void;
}) {
  const [all, setAll] = React.useState<{ rows: OrderView[]; whole: boolean; error?: string } | null>(null);
  const [theirs, setTheirs] = React.useState<Record<string, OrderView[] | string>>({});
  const [usual] = React.useState(kept);
  const [who, setWho] = React.useState<string | null>(given ?? null);
  const [picked, setPicked] = React.useState<Set<string> | null>(orderIds ? new Set(orderIds) : null);
  const [discount, setDiscount] = React.useState<number | null>(null);
  const [issueDate, setIssueDate] = React.useState(today);
  const [notes, setNotes] = React.useState("");
  const [more, setMore] = React.useState(false);
  const [tried, setTried] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState<"send" | "draft" | null>(null);
  const order: Step[] = given ? ["orders"] : ["who", "orders"];
  // Its id made here, so sending it and a payment on it can be saved on the phone after it.
  const [phoneId] = React.useState(newObjectId);
  const [requestId] = useRequestId();
  const [sendId] = useRequestId();
  const flow = useFlow(order);

  // What can be billed, as the sheet opens: who has something waiting, and what.
  React.useEffect(() => {
    let live = true;
    // With no signal, what this phone last saw waiting to be billed.
    billable(given).then(
      (page) => live && setAll({ rows: page.rows, whole: page.total <= page.rows.length }),
      (e: { message: string }) => live && setAll({ rows: [], whole: false, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [given]);

  // More waiting than a page holds: the customer chosen gets their own.
  const needOwn = !!who && !!all && !all.whole && !given && theirs[who] === undefined;
  React.useEffect(() => {
    if (!needOwn || !who) return;
    let live = true;
    billable(who).then(
      (page) => live && setTheirs((t) => ({ ...t, [who]: page.rows })),
      (e: { message: string }) => live && setTheirs((t) => ({ ...t, [who]: e.message })),
    );
    return () => {
      live = false;
    };
  }, [needOwn, who]);

  const waiting = React.useMemo(() => {
    const by = new Map<string, OrderView[]>();
    for (const o of all?.rows ?? []) by.set(o.customerId, [...(by.get(o.customerId) ?? []), o]);
    return by;
  }, [all]);
  const own = who ? theirs[who] : undefined;
  const list: OrderView[] | null = !all
    ? null
    : typeof own === "string"
      ? []
      : (own ?? (all.whole || given ? (waiting.get(who ?? "") ?? []) : null));
  const loadError = typeof own === "string" ? own : all?.error;
  const customer = customers.find((c) => c.id === who);
  const chosen = (list ?? []).filter((o) => (picked ? picked.has(o.id) : true));
  const totals = invoiceTotals(
    chosen.map((o) => ({ amountKobo: o.totalKobo })),
    discount ?? 0,
    vatRateBps,
  );
  const email = customer?.email ?? "";

  // Whom: only customers with something to bill, unless there's more waiting than one page told.
  const options = customers
    .filter((c) => !all?.whole || waiting.has(c.id))
    .map((c) => {
      const theirOrders = waiting.get(c.id) ?? [];
      return {
        id: c.id,
        title: c.name,
        detail: theirOrders.length
          ? `${many(theirOrders.length, "order")} to bill · ${naira(theirOrders.reduce((n, o) => n + o.totalKobo, 0))}`
          : undefined,
      };
    });

  const toggle = (id: string) => {
    setFailure(null);
    setPicked((p) => {
      const next = new Set(p ?? list?.map((o) => o.id) ?? []);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const blocker =
    flow.at !== "orders" || !list
      ? undefined
      : !list.length
        ? undefined
        : !chosen.length
          ? "Tick at least one order."
          : (discount ?? 0) > totals.subtotalKobo
            ? "The discount is more than the invoice."
            : undefined;

  const create = async (send: boolean) => {
    setTried(true);
    if (blocker) {
      if (blocker.startsWith("The discount")) setMore(true);
      return;
    }
    setBusy(send ? "send" : "draft");
    setFailure(null);
    try {
      const sent = await sendOrKeep<InvoiceView>(
        "/api/invoices",
        { id: phoneId, orderIds: chosen.map((o) => o.id), discountKobo: discount ?? 0, issueDate, notes: notes.trim() },
        { requestId, label: `Invoice for ${customer?.name ?? "the customer"}` },
      );
      if (!given && who) {
        try {
          window.localStorage.setItem(WHO, who);
        } catch {
          // Not kept: chosen again next time.
        }
      }
      if (sent.queued) {
        const name = customer?.name ?? "the customer";
        // Emailed once it has its number: waiting behind it on the phone.
        if (send)
          await sendOrKeep(
            `/api/invoices/${phoneId}/send`,
            {},
            {
              requestId: sendId,
              label: `Email the invoice to ${name}`,
              after: [{ requestId, field: "invoiceId" }],
            },
          );
        return onSaved(
          invoiceOnPhoneWords(name, send),
          invoiceOnPhone({ id: phoneId, queued: requestId, customerName: name, totalKobo: totals.totalKobo }),
        );
      }
      const made = sent.result;
      if (!send)
        return onSaved(
          email
            ? `${made.number} saved as a draft to check.`
            : `${made.number} saved. Add ${made.customerName}'s email on their page to send it.`,
          made,
        );
      // Made but not sent (email trouble, or the signal dropping): keep the draft and say so.
      try {
        const out = await sendOrKeep<InvoiceView>(
          `/api/invoices/${made.id}/send`,
          {},
          { requestId: sendId, label: `Email ${made.number} to ${made.customerName}` },
        );
        onSaved(
          out.queued
            ? `${made.number} is saved. It will be emailed to ${made.customerName} when you're online.`
            : `${out.result.number} sent to ${out.result.sentTo}.`,
          out.queued ? made : out.result,
        );
      } catch (e) {
        onSaved(`${made.number} is saved, but it couldn't be sent: ${asProblem(e).message}`, made);
      }
    } catch (e) {
      const problem = asProblem(e);
      setFailure(problem);
      if (problem.field === "discountKobo" || problem.field === "issueDate") setMore(true);
    } finally {
      setBusy(null);
    }
  };

  const sentence = customer
    ? [
        `Bill ${customer.name} ${naira(totals.totalKobo)} for ${many(chosen.length, "order")}`,
        totals.discountKobo > 0 ? `, less a ${naira(totals.discountKobo)} discount` : "",
        vatRateBps ? `, with VAT` : "",
        issueDate !== today ? `, dated ${dayWords(issueDate, today)}` : "",
        email ? `, and email it to ${email}.` : ".",
      ].join("")
    : "";

  const problem = failure?.message ?? (tried ? blocker : undefined);
  const canBill = flow.at === "orders" && !!list?.length;
  const primary = canBill
    ? email
      ? { label: "Send the invoice", onClick: () => void create(true), loading: busy === "send", icon: <Send /> }
      : { label: "Save the invoice", onClick: () => void create(false), loading: busy === "draft", icon: <FileCheck /> }
    : null;

  return (
    <FlowSheet
      title="Bill a customer"
      help={<HelpLink screen="sheet:new-invoice" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={order.length}
      step={flow.at}
      order={order}
      bar={
        <FlowBar
          onBack={
            flow.back &&
            (() => {
              setTried(false);
              setFailure(null);
              flow.back!();
            })
          }
          busy={!!busy}
          problem={problem}
          primary={primary}
        />
      }
    >
      {flow.at === "who" && (
        <Question title="Who are you billing?" hint="Customers with delivered orders not on an invoice yet.">
          {!all ? (
            <Loading />
          ) : all.error ? (
            <p role="alert" className="text-base text-danger-fg">
              {all.error}
            </p>
          ) : (
            <PickStep
              label="Search customers"
              value={who}
              usual={usual}
              options={options}
              empty={<NothingToBill />}
              onPick={(id) => {
                if (id !== who) setPicked(null);
                setWho(id);
                setTried(false);
                setFailure(null);
                flow.go("orders");
              }}
            />
          )}
        </Question>
      )}

      {flow.at === "orders" && (
        <Question
          title={customer ? `Bill ${customer.name} for these?` : "Bill these orders?"}
          hint={list?.length ? "Delivered, and on no invoice yet. Untick any to bill later." : undefined}
        >
          {!list ? (
            <Loading />
          ) : loadError ? (
            <p role="alert" className="text-base text-danger-fg">
              {loadError}
            </p>
          ) : !list.length ? (
            <NothingToBill />
          ) : (
            <div className="space-y-5">
              <div className="grid gap-3">
                {list.map((o) => (
                  <Choice
                    key={o.id}
                    mark="check"
                    selected={picked ? picked.has(o.id) : true}
                    onSelect={() => toggle(o.id)}
                    label={`${o.number}, ${naira(o.totalKobo)}`}
                    title={naira(o.totalKobo)}
                    detail={`${orderWords(o)} · delivered ${dayWords(o.deliveredOn ?? o.deliveryDate, today)} · ${unbroken(o.number)}`}
                  />
                ))}
              </div>
              {chosen.length > 0 && <ConfirmSentence>{sentence}</ConfirmSentence>}
              {(totals.discountKobo > 0 || vatRateBps) && chosen.length > 0 ? (
                <dl className="num space-y-1 px-1 text-base">
                  <Row label="Orders" value={naira(totals.subtotalKobo)} />
                  {totals.discountKobo > 0 && <Row label="Discount" value={`−${naira(totals.discountKobo)}`} />}
                  {vatRateBps ? <Row label={`VAT ${vatRateBps / 100}%`} value={naira(totals.vatKobo)} /> : null}
                  <Row label="Total" value={naira(totals.totalKobo)} strong />
                </dl>
              ) : null}
              {!email && customer && (
                <p className="text-base text-fg-muted">
                  {customer.name} has no email yet, so it&apos;s saved for you to send: add their email on their page,
                  or share its PDF.
                </p>
              )}
              <MoreDetail open={more} onOpenChange={setMore}>
                <Field
                  id="discountKobo"
                  label="Discount"
                  error={failure?.field === "discountKobo" ? failure.message : undefined}
                >
                  {(a11y) => (
                    <MoneyInput
                      {...a11y}
                      value={discount}
                      onChange={(k) => {
                        setFailure(null);
                        setDiscount(k);
                      }}
                      placeholder="0"
                    />
                  )}
                </Field>
                <Field
                  id="issueDate"
                  label="Invoice date"
                  error={failure?.field === "issueDate" ? failure.message : undefined}
                >
                  {(a11y) => (
                    <Input
                      {...a11y}
                      type="date"
                      value={issueDate}
                      max={today}
                      onChange={(e) => e.target.value && setIssueDate(e.target.value)}
                    />
                  )}
                </Field>
                <Field id="notes" label="Note on the invoice" hint="The customer sees it">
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
                {email && (
                  <Button
                    changes
                    variant="secondary"
                    fullWidth
                    loading={busy === "draft"}
                    disabled={!!busy}
                    onClick={() => void create(false)}
                  >
                    Save it to check first, without sending
                  </Button>
                )}
              </MoreDetail>
            </div>
          )}
        </Question>
      )}
    </FlowSheet>
  );
}

function Loading() {
  return (
    <p role="status" className="flex items-center gap-2 text-base text-fg-muted">
      <LoaderCircle className="size-5 animate-spin" aria-hidden /> Finding what there is to bill…
    </p>
  );
}

function NothingToBill() {
  return (
    <p className="rounded-2xl border border-line px-4 py-3 text-base text-fg-muted">
      Nothing to bill yet: an invoice is made from orders once they&apos;re delivered.
    </p>
  );
}

function Row({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={strong ? "flex justify-between font-semibold text-fg" : "flex justify-between text-fg-muted"}>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
