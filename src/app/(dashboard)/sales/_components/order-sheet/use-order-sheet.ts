"use client";

import * as React from "react";
import { apiRequest } from "@/lib/auth/client";
import { type Pricing } from "@/lib/contracts/rules";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { type ChickLine, type EggLine, orderGoods, lineAmount, type OrderLine } from "@/lib/sales/rules";
import type { OrderView, Quote } from "@/lib/sales/service";
import { useAction } from "@/lib/use-action";
import {
  type BatchOption,
  type CustomerOption,
  type EggRow,
  fromGrams,
  type Goods,
  nextKey,
  type Row,
  toGrams,
} from "./helpers";
export type OrderSheetProps = {
  order: OrderView | null;
  customers: CustomerOption[];
  customerId?: string;
  batches: BatchOption[];
  /** Day-old chicks hatched on the farm, in stock to sell. */
  chicksInStock?: number;
  today: string;
  canWrite: boolean;
  onClose: () => void;
  onSaved: (message: string) => void;
};

/** The order sheet's state: what's typed, the customer's quote, what's wrong, and sending it. */
export function useOrderSheet(props: OrderSheetProps) {
  const { order, customers, customerId, batches, chicksInStock = 0, today, canWrite, onSaved } = props;
  const [mode, setMode] = React.useState<"book" | "deliver">("book");
  const batchFor = (id: string) => batches.find((b) => b.id === id);
  const [customer, setCustomer] = React.useState(order?.customerId ?? customerId ?? "");
  const [date, setDate] = React.useState(order?.deliveryDate ?? today);
  const [deliveredOn, setDeliveredOn] = React.useState(today);
  const [allRows, setRows] = React.useState<Row[]>(
    order
      ? order.lines.map((l) => ({
          key: nextKey(),
          batchId: l.batchId,
          birds: String(l.birds),
          // An estimate isn't a weighing: the field stays empty until they're weighed.
          kg: l.weighed === false ? "" : fromGrams(l.weightGrams),
        }))
      : [{ key: nextKey(), batchId: batches.length === 1 ? batches[0].id : "", birds: "", kg: "" }],
  );
  const [allEggRows, setEggRows] = React.useState<EggRow[]>(
    (order?.eggLines ?? []).map((l) => ({ key: nextKey(), trays: String(l.trays), priceKobo: l.priceKobo })),
  );
  // What they're buying: only those lines show, and only those are sent.
  const [goods, setGoods] = React.useState<Goods>(
    order?.chickLines?.length ? "chicks" : !order?.eggLines?.length ? "birds" : order.lines.length ? "both" : "eggs",
  );
  const rows = goods === "eggs" || goods === "chicks" ? [] : allRows;
  const eggRows = goods === "birds" || goods === "chicks" ? [] : allEggRows;
  // Day-old chicks: one line, how many and the price a chick.
  const sellsChicks = chicksInStock > 0 || !!order?.chickLines?.length;
  const [chicks, setChicks] = React.useState(order?.chickLines?.[0] ? String(order.chickLines[0].chicks) : "");
  const [chickPrice, setChickPrice] = React.useState<number | null>(order?.chickLines?.[0]?.priceKobo ?? null);
  const pickGoods = (g: Goods) => {
    setGoods(g);
    if (g === "chicks") return;
    if (g !== "eggs" && !allRows.length)
      setRows([{ key: nextKey(), batchId: batches.length === 1 ? batches[0].id : "", birds: "", kg: "" }]);
    if (g !== "birds" && !allEggRows.length) setEggRows([{ key: nextKey(), trays: "", priceKobo: null }]);
  };
  const [pricing, setPricing] = React.useState<Pricing>(order?.lines[0]?.pricing ?? "perKg");
  const [price, setPrice] = React.useState<number | null>(order?.lines[0]?.priceKobo ?? null);
  const [deliveryKobo, setDeliveryKobo] = React.useState<number | null>(order?.deliveryKobo ?? 0);
  const [notes, setNotes] = React.useState(order?.notes ?? "");
  const [submitted, setSubmitted] = React.useState(false);
  const [cancelling, setCancelling] = React.useState(false);
  const [q, setQ] = React.useState<{ key: string; quote: Quote | null; error?: string } | null>(null);
  const action = useAction();
  // One id for a new order: sent again (back online, or tapped twice), it's booked once.
  const [requestId] = useRequestId();

  const status = order?.status ?? "pending";
  // Delivered or not, an order can be put right until its invoice is paid.
  const delivering = mode === "deliver";
  // Paid in advance and still to go: it stays as booked, but can be delivered (weighed on the day).
  const paidAhead = canWrite && !!order?.locked && status === "pending";
  const editable =
    canWrite && (status === "pending" || status === "delivered") && (!order?.locked || (paidAhead && delivering));
  // The price on the day it's delivered (when delivering) or booked for.
  const priceDay = delivering ? deliveredOn : date;
  const quoteKey = `${customer}|${priceDay}`;
  const quote = q?.key === quoteKey ? q.quote : null;

  React.useEffect(() => {
    if (!customer || !priceDay || !editable) return;
    let live = true;
    apiRequest<Quote>(`/api/sales/quote?customerId=${customer}&date=${priceDay}`, "GET").then(
      (found) => {
        if (!live) return;
        setQ({ key: quoteKey, quote: found });
        if (found.contract) {
          setPricing(found.pricing);
          setPrice(found.priceKobo);
        } else if (!order) setPrice((p) => p ?? found.priceKobo);
      },
      (e: { message: string }) => live && setQ({ key: quoteKey, quote: null, error: e.message }),
    );
    return () => {
      live = false;
    };
  }, [customer, priceDay, quoteKey, editable, order]);

  const locked = !!quote?.contract;
  const lines: OrderLine[] = rows.map((r) => ({
    batchId: r.batchId,
    birds: Number(r.birds.replace(/\D/g, "") || 0),
    weightGrams: toGrams(r.kg),
    priceKobo: price ?? 0,
    pricing,
  }));
  /** Not weighed: the batch's weight a bird times the birds, as the server will price it. */
  const estimate = (l: OrderLine) => Math.round((batchFor(l.batchId)?.birdGrams ?? 0) * l.birds);
  const priced = (l: OrderLine) => (l.pricing === "perKg" && !l.weightGrams ? { ...l, weightGrams: estimate(l) } : l);
  const eggLines: EggLine[] = eggRows.map((r) => ({
    trays: Number(r.trays.replace(/\D/g, "") || 0),
    priceKobo: r.priceKobo ?? 0,
  }));
  const chickLines: ChickLine[] =
    goods === "chicks" ? [{ chicks: Number(chicks || 0), priceKobo: chickPrice ?? 0 }] : [];
  const total =
    (editable ? lines.map(priced) : (order?.lines ?? [])).reduce((n, l) => n + lineAmount(l), 0) +
    (editable ? eggLines : (order?.eggLines ?? [])).reduce((n, l) => n + l.trays * l.priceKobo, 0) +
    (editable ? chickLines : (order?.chickLines ?? [])).reduce((n, l) => n + l.chicks * l.priceKobo, 0) +
    (deliveryKobo ?? 0);
  const owed = quote?.owedKobo ?? 0;
  const over = quote?.limitKobo !== null && quote?.limitKobo !== undefined && owed + total > quote.limitKobo;
  const lineError = (i: number, f: keyof OrderLine) => action.fieldError(`lines.${i}.${f}`);

  const problems = [
    !customer && "Choose the customer.",
    !rows.length && !eggRows.length && !chickLines.length && "Add birds or eggs.",
    chickLines.some((l) => l.chicks < 1) && "Enter how many chicks.",
    chickLines.some((l) => !l.priceKobo) && "Enter the price a chick.",
    rows.length > 0 && !price && "Enter the price.",
    rows.some((r) => !r.batchId) && "Choose the batch on every line.",
    lines.some((l) => l.birds < 1) && "Enter how many birds on every line.",
    eggLines.some((l) => l.trays < 1) && "Enter how many trays of eggs.",
    eggLines.some((l) => !l.priceKobo) && "Enter the price a tray.",
  ].filter(Boolean) as string[];

  const send = (confirm = false) => {
    setSubmitted(true);
    if (problems.length) return;
    const body = {
      customerId: customer,
      deliveryDate: date,
      lines,
      eggLines,
      chickLines,
      deliveryKobo: deliveryKobo ?? 0,
      notes,
      confirm,
    };
    const who = customers.find((c) => c.id === customer)?.name ?? "a customer";
    void action.run(
      () =>
        !order
          ? sendOrKeep<OrderView>("/api/sales", body, { requestId, label: `Order for ${who}, ${date}` })
          : // Delivered (packed and picked up) or changed with no signal: kept on the phone, sent with
            // the order's version, so a change made elsewhere since is a conflict, not lost.
            delivering
            ? sendOrKeep<OrderView>(
                `/api/sales/${order.id}/deliver`,
                { ...body, deliveredOn, version: order.version },
                { requestId, label: `${order.number} delivered` },
              )
            : sendOrKeep<OrderView>(`/api/sales/${order.id}`, body, {
                requestId,
                label: `${order.number} changed`,
                method: "PATCH",
                version: order.version,
              }),
      {
        key: delivering ? "deliver" : "save",
        onSuccess: (sent) => {
          // A new order with no signal is kept on this phone and booked when the signal is back.
          if (sent.queued)
            return onSaved(
              order
                ? `${order.number} ${delivering ? "delivered" : "changed"}, saved on this phone. It sends by itself when you're online.`
                : "Order (number when it sends) saved on this phone. It sends by itself when you're online.",
            );
          const saved = sent.result;
          onSaved(
            delivering
              ? `${saved.number} delivered: ${orderGoods(saved)} off the farm.`
              : order
                ? `${saved.number} saved.`
                : `${saved.number} booked for ${saved.customerName}.`,
          );
        },
      },
    );
  };
  const overCredit = action.failure?.code === "over_credit";

  const title = order ? `${order.number} · ${order.customerName}` : "New order";

  return {
    ...props,
    chicksInStock,
    mode,
    setMode,
    batchFor,
    customer,
    setCustomer,
    date,
    setDate,
    deliveredOn,
    setDeliveredOn,
    allRows,
    setRows,
    allEggRows,
    setEggRows,
    goods,
    setGoods,
    rows,
    eggRows,
    sellsChicks,
    chicks,
    setChicks,
    chickPrice,
    setChickPrice,
    pickGoods,
    pricing,
    setPricing,
    price,
    setPrice,
    deliveryKobo,
    setDeliveryKobo,
    notes,
    setNotes,
    submitted,
    setSubmitted,
    cancelling,
    setCancelling,
    q,
    setQ,
    action,
    requestId,
    status,
    delivering,
    paidAhead,
    editable,
    priceDay,
    quoteKey,
    quote,
    locked,
    lines,
    estimate,
    priced,
    eggLines,
    chickLines,
    total,
    owed,
    over,
    lineError,
    problems,
    send,
    overCredit,
    title,
  };
}

export type OrderSheetState = ReturnType<typeof useOrderSheet>;
