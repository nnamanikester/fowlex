"use client";

import * as React from "react";

import { type ContractPrice, type Goods, kept } from "../sale-parts";
import { useAdded } from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { type AuthError } from "@/lib/auth/client";
import type { BreakEven } from "@/lib/batches/break-even";
import type { CollectionView } from "@/lib/collections/service";
import type { Pricing } from "@/lib/contracts/rules";
import { useRequestId } from "@/lib/offline/outbox";
import type { QuickSale } from "@/lib/sales/quick";
import { type PriceOption } from "@/lib/shop/prices";
import { useAction } from "@/lib/use-action";
import { useFeature } from "@/lib/workspace";

import { type EggsOnHand, HOW, NO_CUSTOMERS, NO_EGGS, type PaidBy, PER_BIRD, PER_CHICK, WALK_IN, WHO } from "./helpers";

export type SellNowProps = {
  /** `birdGrams`: a bird's weight there (last weighing or target), for a sale not weighed. */
  batches: { id: string; code: string; free: number; birdGrams?: number; breakEven?: BreakEven | null }[];
  /** The farm's prices, the usual one first. */
  prices?: PriceOption[];
  eggs?: EggsOnHand;
  /** Day-old chicks hatched on the farm, in stock to sell. */
  chicks?: number;
  /** Saved customers, to sell to by name. */
  customers?: { id: string; name: string; queued?: string }[];
  today: string;
  simulated: boolean;
  onClose: () => void;
  onDone: (message: string) => void;
};

/** Sell now's state: what's chosen, the steps, the price and totals, the checks, and selling. */

/** What's been chosen on Sell now so far, each kept as it's answered. */
export function useSellChoices({
  batches,
  prices = [],
  eggs = NO_EGGS,
  chicks: chicksInStock = 0,
  customers: given = NO_CUSTOMERS,
}: SellNowProps) {
  // A customer added from "Who is buying?" is chosen at once; with none saved, the question is still
  // asked where one can be added (someone walking in is chosen to start with).
  const [customers, keepAdded] = useAdded(given);
  const flows = useFlows();
  const asksWho = customers.length > 0 || flows.can("customer");
  const free = batches.reduce((n, b) => n + b.free, 0);
  const kinds: Goods[] = [
    ...(free > 0 ? (["birds"] as const) : []),
    ...(eggs.trays > 0 ? (["eggs"] as const) : []),
    ...(chicksInStock > 0 ? (["chicks"] as const) : []),
    ...(free > 0 && eggs.trays > 0 ? (["both"] as const) : []),
  ];
  const [goods, setGoods] = React.useState<Goods | null>(kinds.length === 1 ? kinds[0] : null);
  const sellBirds = goods === "birds" || goods === "both";
  const sellEggs = goods === "eggs" || goods === "both";
  const sellChicks = goods === "chicks";

  const [birds, setBirds] = React.useState(Math.min(1, free));
  const [trays, setTrays] = React.useState(Math.min(1, eggs.trays));
  const [chicks, setChicks] = React.useState(Math.min(1, chicksInStock));
  const [batchId, setBatchId] = React.useState("");
  const usual = prices[0];
  const [pricing, setPricing] = React.useState<Pricing>(usual?.pricing ?? "perBird");
  const [perKg, setPerKg] = React.useState<number | null>(prices.find((p) => p.pricing === "perKg")?.priceKobo ?? null);
  const [perBird, setPerBird] = React.useState<number | null>(
    () =>
      prices.find((p) => p.pricing === "perBird")?.priceKobo ??
      // Without a price list, the last price a bird on this phone: walk-in prices rarely change.
      (usual ? null : Number(kept(PER_BIRD)) || null),
  );
  const [trayPrice, setTrayPrice] = React.useState<number | null>(eggs.trayPriceKobo);
  const [chickPrice, setChickPrice] = React.useState<number | null>(() => Number(kept(PER_CHICK)) || null);
  const [kg, setKg] = React.useState("");

  const [usualWho] = React.useState(() => {
    const last = kept(WHO);
    return last === WALK_IN || customers.some((c) => c.id === last) ? last : null;
  });
  const [who, setWho] = React.useState<string>(usualWho ?? WALK_IN);
  const customer = customers.find((c) => c.id === who);
  const [contact, setContact] = React.useState({ name: "", phone: "" });
  const [contracts, setContracts] = React.useState<Record<string, ContractPrice | null>>({});
  const contract = customer ? (contracts[customer.id] ?? null) : null;

  // A transfer account is online payments: without them, it's cash now or pay later.
  const online = useFeature("online_payments");
  const [usualHow] = React.useState(() => {
    const last = kept(HOW) as PaidBy | null;
    // With no signal a transfer can't be taken, so it isn't chosen to start with.
    const signal = typeof navigator === "undefined" || navigator.onLine !== false;
    return last === "cash" || last === "later" || (last === "transfer" && online && signal) ? last : null;
  });
  const [paidBy, setPaidBy] = React.useState<PaidBy | null>(usualHow);
  const [deliveryKobo, setDeliveryKobo] = React.useState<number | null>(null);
  const [discountKobo, setDiscountKobo] = React.useState<number | null>(null);
  const [notes, setNotes] = React.useState("");
  const [detail, setDetail] = React.useState(false);

  /**
   * Whether the price is asked, guessed from the start (as for someone walking in) so the step
   * count doesn't jump; settled when the step before it is left.
   */
  const guessAsk = (g: Goods | null) =>
    !!g &&
    (((g === "birds" || g === "both") && (prices.length > 1 || (!prices.length && !perBird))) ||
      ((g === "eggs" || g === "both") && !eggs.trayPriceKobo) ||
      (g === "chicks" && !chickPrice));
  const [askPrice, setAskPrice] = React.useState(() => guessAsk(goods));
  const [tried, setTried] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [queued, setQueued] = React.useState<string | null>(null);
  const [collection, setCollection] = React.useState<CollectionView | null>(null);
  const [sold, setSold] = React.useState<QuickSale | null>(null);
  const action = useAction();
  // One id for this sale: sent again (back online, or tapped twice), it's sold once.
  const [requestId] = useRequestId();

  return {
    customers,
    keepAdded,
    flows,
    asksWho,
    free,
    kinds,
    goods,
    setGoods,
    sellBirds,
    sellEggs,
    sellChicks,
    birds,
    setBirds,
    trays,
    setTrays,
    chicks,
    setChicks,
    batchId,
    setBatchId,
    usual,
    pricing,
    setPricing,
    perKg,
    setPerKg,
    perBird,
    setPerBird,
    trayPrice,
    setTrayPrice,
    chickPrice,
    setChickPrice,
    kg,
    setKg,
    usualWho,
    who,
    setWho,
    customer,
    contact,
    setContact,
    contracts,
    setContracts,
    contract,
    online,
    usualHow,
    paidBy,
    setPaidBy,
    deliveryKobo,
    setDeliveryKobo,
    discountKobo,
    setDiscountKobo,
    notes,
    setNotes,
    detail,
    setDetail,
    guessAsk,
    askPrice,
    setAskPrice,
    tried,
    setTried,
    failure,
    setFailure,
    busy,
    setBusy,
    queued,
    setQueued,
    collection,
    setCollection,
    sold,
    setSold,
    action,
    requestId,
  };
}
