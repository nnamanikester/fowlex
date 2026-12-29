"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Plus, ShoppingCart } from "lucide-react";
import { toast } from "sonner";

import { OrderFlow } from "./order-flow";
import { type BatchOption, type CustomerOption, OrderSheet } from "./order-sheet";
import { FarmFilter, farmNameOf } from "@/components/farm-choice";
import { EmptyState, Fab, Panel } from "@/components/kit";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { formatRange } from "@/lib/dates";
import { formatNaira } from "@/lib/money";
import { ORDER_STATUS_LABELS, ORDER_TONE, orderGoods } from "@/lib/sales/rules";
import type { PriceOption } from "@/lib/shop/prices";
import type { OrderView } from "@/lib/sales/service";
import { refreshWhenOnline, useOutbox } from "@/lib/offline/outbox";
import { OnThisPhone } from "@/components/offline/on-this-phone";
import { ordersOnPhone } from "@/lib/sales/on-phone";
import { useWorkspace } from "@/lib/workspace";

const day = (d: string) => formatRange({ from: d, to: d });

/**
 * Orders as a list that opens each in its sheet, with "New order". On the Sales page (every
 * customer, with filters), a customer's page (theirs) and a batch's Sales tab (its birds).
 */
export function OrdersList({
  orders,
  customers,
  customerId,
  batches,
  eggTrays = 0,
  chicksInStock = 0,
  prices = [],
  trayPriceKobo = null,
  today,
  canWrite,
  title = "Orders",
  description,
  filters = false,
  fab = false,
  showCustomer = true,
  openId,
}: {
  /** An order to open at once (from the new-order email). */
  openId?: string;
  orders: OrderView[];
  customers: CustomerOption[];
  customerId?: string;
  batches: BatchOption[];
  /** Trays of eggs and day-old chicks in stock: an order can be for these alone. */
  eggTrays?: number;
  chicksInStock?: number;
  /** The farm's prices (the usual one first) and its usual price a tray, for a new order. */
  prices?: PriceOption[];
  trayPriceKobo?: number | null;
  today: string;
  canWrite: boolean;
  title?: string;
  description?: string;
  filters?: boolean;
  fab?: boolean;
  showCustomer?: boolean;
}) {
  const router = useRouter();
  const [open, setOpen] = React.useState<OrderView | "new" | "full" | null>(
    () => orders.find((o) => o.id === openId) ?? null,
  );
  const [show, setShow] = React.useState<"pending" | "done" | "all">("pending");
  // With more than one farm, each order says whose birds it sells, and the list can show one farm's.
  const { farms } = useWorkspace();
  const showsFarms = farms.length > 1;
  const [farm, setFarm] = React.useState("");
  const farmsOf = (o: OrderView) =>
    (o.farmIds ?? [])
      .map((id) => farmNameOf(farms, id))
      .filter(Boolean)
      .join(", ") || "–";
  const shown = filters
    ? orders
        .filter((o) => show === "all" || (show === "pending" ? o.status === "pending" : o.status !== "pending"))
        .filter((o) => !farm || (o.farmIds ?? []).includes(farm))
    : orders;
  // With no customers saved, the order's first question adds one.
  const reason =
    !batches.length && !eggTrays && !chicksInStock ? "There's nothing to sell: no birds, eggs or day-old chicks." : "";
  const add = canWrite ? (
    <Button size="sm" disabled={!!reason} reason={reason} onClick={() => setOpen("new")}>
      <Plus /> New order
    </Button>
  ) : undefined;

  return (
    <>
      <Panel title={title} description={description} actions={orders.length ? add : undefined} flush>
        {filters && orders.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-5 pb-3">
            <Segmented
              label="Show"
              value={show}
              onChange={setShow}
              options={[
                { value: "pending", label: "To deliver" },
                { value: "done", label: "Delivered" },
                { value: "all", label: "All" },
              ]}
            />
            <FarmFilter value={farm} onChange={setFarm} />
          </div>
        )}
        <WaitingOrders customerId={customerId} />
        {orders.length === 0 ? (
          <EmptyState
            icon={<ShoppingCart />}
            title="No orders yet"
            description="Book what a customer is buying: which batch, how many birds and the day. Delivered, the birds come off the batch."
            action={add}
          />
        ) : shown.length === 0 ? (
          <EmptyState title="Nothing here" description="No orders match this filter." />
        ) : (
          <ul className="divide-y divide-line">
            {shown.map((o) => (
              <li key={o.id}>
                <button
                  type="button"
                  onClick={() => setOpen(o)}
                  className="focus-ring flex w-full items-center gap-3 px-5 py-3.5 text-left hover:bg-surface-subtle"
                >
                  <span className="min-w-0 flex-1 space-y-1">
                    <span className="block truncate font-semibold text-fg">
                      {showCustomer ? o.customerName : o.number}
                    </span>
                    <span className="num block text-xs text-fg-muted">
                      {showCustomer && `${o.number} · `}
                      {orderGoods(o)} · {day(o.deliveredOn ?? o.deliveryDate)}
                    </span>
                    {showsFarms && <span className="block truncate text-xs text-fg-subtle">Farm: {farmsOf(o)}</span>}
                  </span>
                  <span className="num flex shrink-0 flex-col items-end gap-1.5 text-right">
                    <span className="block font-semibold text-fg">{formatNaira(o.totalKobo)}</span>
                    <span className="flex flex-wrap justify-end gap-1">
                      {o.source === "online" && <Badge tone="brand">Online</Badge>}
                      <Badge tone={ORDER_TONE[o.status]}>{ORDER_STATUS_LABELS[o.status]}</Badge>
                    </span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      {fab && canWrite && !reason && <Fab label="New order" icon={<Plus />} onClick={() => setOpen("new")} />}
      {open === "new" && (
        <OrderFlow
          customers={customers}
          customerId={customerId}
          batches={batches}
          eggTrays={eggTrays}
          trayPriceKobo={trayPriceKobo}
          chicksInStock={chicksInStock}
          prices={prices}
          today={today}
          onClose={() => setOpen(null)}
          onFull={() => setOpen("full")}
          onSaved={(message) => {
            setOpen(null);
            toast.success(message);
            refreshWhenOnline(router);
          }}
        />
      )}
      {open && open !== "new" && (
        <OrderSheet
          order={open === "full" ? null : open}
          customers={customers}
          customerId={customerId}
          batches={batches}
          chicksInStock={chicksInStock}
          today={today}
          canWrite={canWrite}
          onClose={() => setOpen(null)}
          onSaved={(message) => {
            setOpen(null);
            toast.success(message);
            refreshWhenOnline(router);
          }}
        />
      )}
    </>
  );
}

/**
 * Orders and sales made on this phone with no signal: listed first, their number to come when they
 * send (docs/offline.md, "Customers, sales and orders").
 */
function WaitingOrders({ customerId }: { customerId?: string }) {
  const { queued } = useOutbox();
  const waiting = ordersOnPhone(queued).filter((q) => !customerId || q.body.customerId === customerId);
  if (!waiting.length) return null;
  return (
    <ul aria-label="On this phone" className="divide-y divide-line border-b border-line">
      {waiting.map((q) => (
        <li key={q.requestId} className="flex items-center gap-3 bg-warning-subtle px-5 py-3 text-sm">
          <span className="min-w-0 flex-1">
            <span className="block font-semibold text-fg">Order (number when it sends)</span>
            <span className="block truncate text-fg-muted">{q.label}</span>
          </span>
          <OnThisPhone />
        </li>
      ))}
    </ul>
  );
}
