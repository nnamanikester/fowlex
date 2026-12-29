"use client";

import * as React from "react";
import Link from "next/link";
import { CircleAlert } from "lucide-react";
import { Field } from "@/components/auth";
import { ConfirmDialog } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Input, Textarea } from "@/components/ui/input";
import { MoneyInput } from "@/components/ui/money-input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { HelpLink } from "@/components/help/help-link";
import { Sheet } from "@/components/ui/sheet";
import { sendOrKeep } from "@/lib/offline/outbox";
import { formatNaira } from "@/lib/money";
import { ORDER_STATUS_LABELS, ORDER_TONE } from "@/lib/sales/rules";
import { cn } from "@/lib/utils";

const newRequestId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`;

import { BirdLines } from "./bird-lines";
import { ChicksSection } from "./chicks-section";
import { EggLines } from "./egg-lines";
import { day, type Goods } from "./helpers";
import { OnlineContact } from "./online-contact";
import { OrderFooter } from "./order-footer";
import { OrderSummary } from "./order-summary";
import { PriceSection } from "./price-section";
import { type OrderSheetProps, useOrderSheet } from "./use-order-sheet";

/**
 * An order from booking to delivery. Booking: who, when, birds, eggs or both, which batches and
 * how many; the price is the customer's contract on that day, or the farm's price per kg; eggs go
 * by the tray. Delivering: the birds and weight as handed over. Over the customer's limit it says
 * so and asks before saving.
 */
export function OrderSheet(props: OrderSheetProps) {
  const s = useOrderSheet(props);
  const {
    customer,
    setCustomer,
    date,
    setDate,
    deliveredOn,
    setDeliveredOn,
    goods,
    sellsChicks,
    pickGoods,
    deliveryKobo,
    setDeliveryKobo,
    notes,
    setNotes,
    cancelling,
    setCancelling,
    q,
    action,
    status,
    delivering,
    paidAhead,
    editable,
    quoteKey,
    quote,
    owed,
    over,
    title,
    order,
    customers,
    customerId,
    today,
    onClose,
    onSaved,
  } = s;

  return (
    <>
      <Sheet
        open
        onClose={() => !action.busy && onClose()}
        title={delivering ? `Deliver ${order?.number}` : title}
        help={<HelpLink screen="sheet:order" />}
        subtitle={
          order ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <Badge tone={ORDER_TONE[status]}>{ORDER_STATUS_LABELS[status]}</Badge>
              {order.deliveredOn ? `Delivered ${day(order.deliveredOn)}` : `For ${day(order.deliveryDate)}`}
            </span>
          ) : (
            "Birds or eggs a customer is buying"
          )
        }
        footer={editable || paidAhead ? <OrderFooter s={s} /> : undefined}
      >
        {order?.contact && <OnlineContact contact={order.contact} />}
        {editable && order?.invoiceId && (
          <p className="mb-4 flex flex-wrap items-center gap-x-2 rounded-xl bg-surface-subtle px-4 py-3 text-sm text-fg-muted">
            Its invoice follows every change until it&apos;s paid.
            <Link href={`/invoices?open=${order.invoiceId}`} className="focus-ring rounded font-semibold text-brand-fg">
              See its invoice
            </Link>
          </p>
        )}
        {!editable && order ? (
          <OrderSummary order={order} />
        ) : (
          <div className="space-y-5">
            {!order && !customerId && (
              <Field id="customerId" label="Customer" error={action.fieldError("customerId")}>
                {(a11y) => (
                  <Select {...a11y} value={customer} onChange={(e) => setCustomer(e.target.value)}>
                    <option value="">Choose the customer</option>
                    {customers.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}
            {delivering ? (
              <Field id="deliveredOn" label="Delivered on" error={action.fieldError("deliveredOn")}>
                {(a11y) => (
                  <Input
                    {...a11y}
                    type="date"
                    value={deliveredOn}
                    max={today}
                    onChange={(e) => setDeliveredOn(e.target.value)}
                  />
                )}
              </Field>
            ) : (
              <Field id="deliveryDate" label="Delivery day" error={action.fieldError("deliveryDate")}>
                {(a11y) => <Input {...a11y} type="date" value={date} onChange={(e) => setDate(e.target.value)} />}
              </Field>
            )}

            <Segmented<Goods>
              label="What they're buying"
              className="w-full"
              value={goods}
              onChange={pickGoods}
              options={[
                { value: "birds", label: "Birds" },
                { value: "eggs", label: "Eggs" },
                { value: "both", label: "Birds and eggs" },
                ...(sellsChicks ? [{ value: "chicks" as const, label: "Chicks" }] : []),
              ]}
            />

            {goods === "chicks" && <ChicksSection s={s} />}

            {goods !== "eggs" && (
              <>
                <PriceSection s={s} />

                <BirdLines s={s} />
              </>
            )}

            {goods !== "birds" && <EggLines s={s} />}

            <Field
              id="deliveryKobo"
              label="Delivery charge"
              error={action.fieldError("deliveryKobo")}
              hint="What they pay for delivery, if anything"
            >
              {(a11y) => <MoneyInput {...a11y} value={deliveryKobo} onChange={setDeliveryKobo} placeholder="0.00" />}
            </Field>
            <Field id="notes" label="Notes" error={action.fieldError("notes")} hint="Optional">
              {(a11y) => (
                <Textarea {...a11y} rows={2} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} />
              )}
            </Field>

            {quote && (
              <p
                className={cn(
                  "flex items-start gap-2 rounded-xl border px-3 py-2.5 text-sm",
                  over ? "border-warning-line bg-warning-subtle text-fg" : "border-line text-fg-muted",
                )}
              >
                {over && <CircleAlert className="mt-0.5 size-4 shrink-0 text-warning-fg" aria-hidden />}
                <span>
                  They already owe <strong className="num">{formatNaira(owed)}</strong>
                  {quote.limitKobo !== null && (
                    <>
                      {" "}
                      of their <strong className="num">{formatNaira(quote.limitKobo)}</strong> limit
                      {over && ": this order takes them over it"}
                    </>
                  )}
                  .
                </span>
              </p>
            )}
            {q?.key === quoteKey && q.error && <p className="text-sm text-danger-fg">{q.error}</p>}
          </div>
        )}
      </Sheet>
      {order && (
        <ConfirmDialog
          open={cancelling}
          onOpenChange={setCancelling}
          title={`Delete ${order.number}?`}
          description={`Its invoice goes with it${
            status === "delivered" ? ", and the birds count as on the farm again" : ""
          }. Use this for an order made by mistake.`}
          confirmLabel="Delete order"
          onConfirm={async () => {
            const sent = await sendOrKeep(
              `/api/sales/${order.id}`,
              {},
              {
                requestId: newRequestId(),
                label: `${order.number} deleted`,
                method: "DELETE",
              },
            );
            onSaved(
              sent.queued
                ? `${order.number} deleted on this phone. It's taken off when you're online.`
                : `${order.number} deleted, with its invoice.`,
            );
          }}
        />
      )}
    </>
  );
}
