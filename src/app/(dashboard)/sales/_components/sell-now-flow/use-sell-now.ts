"use client";

import { type ContractPrice, goodsWords, keep } from "../sale-parts";
import { useFlow } from "@/components/flow";
import { apiRequest, asProblem } from "@/lib/auth/client";
import { naira } from "@/lib/flows/words";
import { sendOrKeep, useOutbox } from "@/lib/offline/outbox";
import { waitingPrices } from "@/lib/shop/on-phone";
import type { QuickSale } from "@/lib/sales/quick";
import type { Quote } from "@/lib/sales/service";

import { HOW, NO_EGGS, PER_BIRD, PER_CHICK, type Step, WHO, WORDS } from "./helpers";

import { type SellNowProps, useSellChoices } from "./use-sell-choices";

export type { SellNowProps } from "./use-sell-choices";

/** Sell now's state: what's chosen, the steps, the price and totals, the checks, and selling. */
export function useSellNow(given: SellNowProps) {
  // A price list changed on this phone and waiting to send: sold at its prices meanwhile.
  const { queued } = useOutbox();
  const onPhone = waitingPrices(queued);
  const props = onPhone ? { ...given, prices: onPhone } : given;
  const { batches, prices = [], eggs = NO_EGGS, chicks: chicksInStock = 0, today, simulated, onClose, onDone } = props;
  const choices = useSellChoices(props);
  const {
    asksWho,
    free,
    kinds,
    goods,
    sellBirds,
    sellEggs,
    sellChicks,
    birds,
    trays,
    chicks,
    batchId,
    pricing,
    perKg,
    perBird,
    trayPrice,
    chickPrice,
    kg,
    who,
    customer,
    contact,
    contracts,
    setContracts,
    contract,
    paidBy,
    deliveryKobo,
    discountKobo,
    notes,
    askPrice,
    setAskPrice,
    setTried,
    setFailure,
    setBusy,
    setQueued,
    setCollection,
    setSold,
    requestId,
  } = choices;
  const stepsFor = (ask: boolean, c: ContractPrice | null = contract): Step[] => [
    ...(kinds.length > 1 ? (["what"] as const) : []),
    ...(goods
      ? ([
          ...(sellBirds ? (["birds"] as const) : []),
          ...(sellEggs ? (["eggs"] as const) : []),
          ...(sellChicks ? (["chicks"] as const) : []),
          ...(asksWho ? (["who"] as const) : []),
          ...(ask ? (["price"] as const) : []),
          ...(sellBirds && (c?.pricing ?? pricing) === "perKg" ? (["weight"] as const) : []),
          "paid",
          "confirm",
        ] as const)
      : []),
  ];
  const order = stepsFor(askPrice);
  const flow = useFlow(order);

  // The price of a bird: the contract's on a contract, else as chosen.
  const birdPricing = contract?.pricing ?? pricing;
  const price = contract ? contract.priceKobo : pricing === "perKg" ? perKg : perBird;
  /** Asked only when something has no price yet, or the farm has several prices for birds to choose from. */
  const needsPrice = (c: ContractPrice | null = contract) =>
    (sellBirds && !c && (!price || prices.length > 1)) || (sellEggs && !trayPrice) || (sellChicks && !chickPrice);

  const batch = batches.find((b) => b.id === batchId);
  const limit = batch ? batch.free : free;
  const weighed = Math.round(Number(kg || 0) * 1000);
  // Not weighed: the batch's weight a bird (the oldest batch's, when none is chosen), as the sale is priced.
  const estimate = Math.round((batch ?? batches[0])?.birdGrams ?? 0) * birds;
  const grams = weighed || estimate;
  const birdTotal =
    !sellBirds || !price ? 0 : birdPricing === "perKg" ? Math.round((grams * price) / 1000) : birds * price;
  const eggTotal = sellEggs && trayPrice ? trays * trayPrice : 0;
  const chickTotal = sellChicks && chickPrice ? chicks * chickPrice : 0;
  const subtotal = birdTotal + eggTotal + chickTotal + (deliveryKobo ?? 0);
  const total = subtotal - Math.min(discountKobo ?? 0, subtotal);
  // The least the batch sold from must fetch to make back what it has cost (shown to those who see costs).
  const from = batch ?? batches[0];
  const floor =
    sellBirds && from?.breakEven && !from.breakEven.covered
      ? birdPricing === "perKg"
        ? from.breakEven.perKgKobo
        : from.breakEven.perBirdKobo
      : null;
  const below = !!floor && !!price && price < floor;

  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  /** On to the next step; leaving the one before the price decides whether the price is asked. */
  const advance = (c: ContractPrice | null = contract) => {
    const all = stepsFor(true, c);
    const next = all[all.indexOf(flow.at) + 1];
    if (next !== "price") return go(stepsFor(askPrice, c)[order.indexOf(flow.at) + 1]);
    const ask = needsPrice(c);
    setAskPrice(ask);
    go(ask ? "price" : all[all.indexOf("price") + 1]);
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  // A saved customer's contract, if one runs today: it sets the price of a bird (and whether they're weighed).
  const lookUp = async (id: string): Promise<ContractPrice | null> => {
    if (id in contracts) return contracts[id];
    const found = await apiRequest<Quote>(`/api/sales/quote?customerId=${id}&date=${today}`, "GET").then(
      (q) =>
        q.contract && q.priceKobo ? { number: q.contract.number, pricing: q.pricing, priceKobo: q.priceKobo } : null,
      // No signal or no answer: the farm's own prices stand.
      () => null,
    );
    setContracts((all) => ({ ...all, [id]: found }));
    return found;
  };

  const blocker: Partial<Record<Step, string>> = {
    birds:
      birds < 1
        ? "Choose how many birds."
        : birds > limit
          ? `There are ${limit.toLocaleString("en-NG")} birds free${batch ? ` in ${batch.code}` : ""}.`
          : undefined,
    eggs:
      trays < 1
        ? "Choose how many trays."
        : trays > eggs.trays
          ? `There are ${eggs.trays.toLocaleString("en-NG")} trays of eggs in stock.`
          : undefined,
    chicks:
      chicks < 1
        ? "Choose how many chicks."
        : chicks > chicksInStock
          ? `There are ${chicksInStock.toLocaleString("en-NG")} day-old chicks in stock.`
          : undefined,
    price:
      sellBirds && !price
        ? "Choose or type the price."
        : sellEggs && !trayPrice
          ? "Type the price a tray."
          : sellChicks && !chickPrice
            ? "Type the price a chick."
            : undefined,
    confirm:
      (discountKobo ?? 0) > subtotal
        ? "The discount is more than the sale."
        : sellBirds && birds > limit
          ? `There are ${limit.toLocaleString("en-NG")} birds free${batch ? ` in ${batch.code}` : ""}.`
          : sellBirds && !price
            ? "Add the price of a bird under More detail."
            : sellEggs && !trayPrice
              ? "Add the price a tray under More detail."
              : sellChicks && !chickPrice
                ? "Add the price a chick under More detail."
                : undefined,
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    advance();
  };

  const selling = goods ? goodsWords(goods, { birds, trays, chicks }) : "";
  const to = customer ? customer.name : contact.name.trim() || "someone walking in";
  const kgWords =
    sellBirds && birdPricing === "perKg" && grams
      ? ` (${weighed ? "" : "about "}${(Math.round(grams / 100) / 10).toLocaleString("en-NG")} kg)`
      : "";
  const sentence = `Sold ${selling}${kgWords} to ${to} for ${naira(total)}, ${paidBy ? WORDS[paidBy] : ""}.`;

  const sell = async () => {
    setTried(true);
    if (blocker.confirm || !paidBy || !goods) return;
    // A transfer needs the bank's account details, so it waits for a signal; cash and later don't.
    // A buyer added here with no signal isn't on Fowlex yet either: a transfer waits for them too.
    if (
      paidBy === "transfer" &&
      (customer?.queued || (typeof navigator !== "undefined" && navigator.onLine === false))
    ) {
      setFailure({
        status: 0,
        code: "offline",
        message: "A transfer needs a signal. Take cash or mark it paid later, and it's sent when the signal is back.",
      });
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep<QuickSale>(
        "/api/sales/quick",
        {
          ...(sellBirds && {
            birds,
            batchId: batchId || undefined,
            pricing: birdPricing,
            priceKobo: price,
            // Left empty, the farm prices it on the batch's weight.
            weightGrams: birdPricing === "perKg" ? weighed : 0,
          }),
          ...(sellEggs && { trays, trayPriceKobo: trayPrice }),
          ...(sellChicks && { chicks, chickPriceKobo: chickPrice }),
          paidBy,
          ...(customer ? { customerId: customer.id } : { name: contact.name, phone: contact.phone }),
          ...(deliveryKobo ? { deliveryKobo } : {}),
          ...(discountKobo ? { discountKobo } : {}),
          ...(notes.trim() ? { notes: notes.trim() } : {}),
        },
        {
          requestId,
          label: `Sold ${selling}${paidBy === "cash" ? ", paid in cash" : ", to be paid"}`,
          // A buyer added here with no signal goes first; the sale waits for them.
          after: [customer?.queued && { requestId: customer.queued, field: "customerId" }],
        },
      );
      keep(WHO, who);
      keep(HOW, paidBy);
      if (sellBirds && birdPricing === "perBird" && perBird && !contract) keep(PER_BIRD, String(perBird));
      if (sellChicks && chickPrice) keep(PER_CHICK, String(chickPrice));
      if (sent.queued) return setQueued(sentence);
      const sale = sent.result;
      setSold(sale);
      const what = `${selling} for ${naira(sale.invoice.totalKobo)}`;
      if (sale.collection) setCollection(sale.collection);
      else
        onDone(
          paidBy === "cash"
            ? `Sold ${what}, paid in cash.`
            : `Sold ${what}: ${sale.invoice.number} is waiting to be paid.`,
        );
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };

  return {
    batches,
    prices,
    eggs,
    chicksInStock,
    today,
    simulated,
    onClose,
    onDone,
    ...choices,
    stepsFor,
    order,
    flow,
    birdPricing,
    price,
    needsPrice,
    batch,
    limit,
    weighed,
    estimate,
    grams,
    birdTotal,
    eggTotal,
    chickTotal,
    subtotal,
    total,
    from,
    floor,
    below,
    go,
    advance,
    back,
    lookUp,
    blocker,
    next,
    selling,
    to,
    kgWords,
    sentence,
    sell,
  };
}

export type SellNowState = ReturnType<typeof useSellNow>;
