"use client";

import * as React from "react";
import { Banknote, Bird, CircleCheck, Clock, Egg, Landmark, Layers } from "lucide-react";

import { BirdPrice, type ContractPrice, type Goods, goodsWords, keep, kept, MoneyField } from "./sale-parts";
import {
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  type Option,
  PickStep,
  Question,
  useAdded,
  useFlow,
} from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { TransferAccount } from "@/components/payments/transfer-account";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Sheet } from "@/components/ui/sheet";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import type { BreakEven } from "@/lib/batches/break-even";
import type { CollectionView } from "@/lib/collections/service";
import type { Pricing } from "@/lib/contracts/rules";
import { naira } from "@/lib/flows/words";
import { decimalText } from "@/lib/numbers";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import type { QuickSale } from "@/lib/sales/quick";
import type { Quote } from "@/lib/sales/service";
import { type PriceOption, priceLabel } from "@/lib/shop/prices";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { useFeature } from "@/lib/workspace";

type PaidBy = "cash" | "transfer" | "later";
type Step = "what" | "birds" | "eggs" | "chicks" | "who" | "price" | "weight" | "paid" | "confirm";
/** Trays of eggs in stock, and the farm's usual price a tray (null before any egg sale). */
export type EggsOnHand = { trays: number; trayPriceKobo: number | null };
export const NO_EGGS: EggsOnHand = { trays: 0, trayPriceKobo: null };

export const WALK_IN = "walk-in";
const PER_BIRD = "fowlex.sell.perBird";
const PER_CHICK = "fowlex.sell.perChick";
const WHO = "fowlex.sell.customer";
const HOW = "fowlex.sell.paidBy";
const QUICK = [1, 2, 5, 10, 20, 50];
const QUICK_TRAYS = [1, 2, 5, 10];
const QUICK_CHICKS = [50, 100, 200, 500];
const WORDS: Record<PaidBy, string> = {
  cash: "paid in cash",
  transfer: "to be paid by transfer into an account Fowlex gives you next",
  later: "to be paid later",
};

const NO_CUSTOMERS: { id: string; name: string; queued?: string }[] = [];

/**
 * Sell now, one question a screen (docs/flows.md, "Selling"): what (birds, eggs or chicks, asked
 * only when there's more than one to sell), how many (quick counts), to whom (usually the last, or
 * someone walking in), the price (from their contract or the price list, asked only when there's
 * a choice to make), how they pay, then one sentence to confirm. Which batch, the price, their name
 * or phone, a delivery charge, a discount and a note are "More detail". Cash is recorded at once;
 * a transfer turns into a bank slip that becomes Paid when the money lands; later leaves the
 * invoice to pay. With no signal, cash and later are kept on the phone and sent when it's back.
 */
export function SellNowFlow({
  batches,
  prices = [],
  eggs = NO_EGGS,
  chicks: chicksInStock = 0,
  customers: given = NO_CUSTOMERS,
  today,
  simulated,
  onClose,
  onDone,
}: {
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
}) {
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
    return last === "cash" || last === "later" || (last === "transfer" && online) ? last : null;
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

  if (collection && sold) {
    const leave = () => onDone(`${sold.invoice.number} is waiting for the transfer: it's marked paid when it lands.`);
    return (
      <Sheet
        key="pay"
        open
        onClose={leave}
        title="Pay by transfer"
        subtitle="Show them this screen, or send them the details"
        footer={
          <Button variant="ghost" fullWidth onClick={leave}>
            Done for now: it turns paid by itself
          </Button>
        }
      >
        <TransferAccount
          collection={collection}
          checkUrl={(id) => `/api/collections/${id}`}
          simulated={simulated}
          showCharges
          onPaid={(c) => onDone(`Paid by transfer: ${naira(c.invoiceKobo)} for ${c.invoiceNumber}.`)}
          onNew={() =>
            void action.run(() => apiRequest<CollectionView>(`/api/invoices/${sold.invoice.id}/collect`, "POST"), {
              toastError: true,
              onSuccess: setCollection,
            })
          }
        />
      </Sheet>
    );
  }

  if (queued)
    return (
      <FlowSheet title="Sell now" onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          offline
          actions={
            <Button size="lg" fullWidth onClick={onClose}>
              Done
            </Button>
          }
        >
          <ConfirmSentence>{queued}</ConfirmSentence>
        </FlowDone>
      </FlowSheet>
    );

  const paidOptions: Option<PaidBy>[] = [
    { value: "cash", title: "Cash now", detail: "Marked paid at once", icon: <Banknote aria-hidden /> },
    ...(online
      ? [
          {
            value: "transfer" as const,
            title: "Transfer now",
            detail: "Fowlex gives an account for this sale; it turns paid when the money lands",
            icon: <Landmark aria-hidden />,
          },
        ]
      : []),
    { value: "later", title: "They'll pay later", detail: "The invoice waits to be paid", icon: <Clock aria-hidden /> },
  ];

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label:
            paidBy === "transfer"
              ? "Next: an account to pay into"
              : paidBy === "later"
                ? "Save: they'll pay later"
                : `Save: ${naira(total)} in cash`,
          onClick: () => void sell(),
          loading: busy,
          icon: paidBy === "transfer" ? <Landmark /> : <CircleCheck />,
        }
      : ["birds", "eggs", "chicks", "price", "weight"].includes(flow.at)
        ? nextAction(next)
        : null;

  const floorNote = floor ? (
    <p role="status" className={cn("text-base", below ? "font-semibold text-warning-fg" : "text-fg-muted")}>
      {below ? "Below break-even: " : "Break-even: "}
      {from!.code} needs {naira(floor)} {birdPricing === "perKg" ? "a kg" : "a bird"} to make back what it has cost.
    </p>
  ) : null;

  const birdPrice = (
    <BirdPrice
      prices={prices}
      contract={contract}
      pricing={pricing}
      price={pricing === "perKg" ? perKg : perBird}
      onPricing={setPricing}
      onPrice={pricing === "perKg" ? setPerKg : setPerBird}
      onPick={(p) => {
        setPricing(p.pricing);
        if (p.pricing === "perKg") setPerKg(p.priceKobo);
        else setPerBird(p.priceKobo);
      }}
      invalid={tried && !price}
    />
  );
  const trayField = (
    <MoneyField
      id="trayPrice"
      label="Price a tray"
      hint={eggs.trayPriceKobo && trayPrice === eggs.trayPriceKobo ? "Your usual price" : undefined}
      value={trayPrice}
      onChange={setTrayPrice}
      invalid={tried && !trayPrice}
    />
  );
  const chickField = (
    <MoneyField
      id="chickPrice"
      label="Price a chick"
      value={chickPrice}
      onChange={setChickPrice}
      invalid={tried && !chickPrice}
    />
  );

  return (
    <FlowSheet
      title="Sell now"
      help={<HelpLink screen="sheet:sell-now" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={goods ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "what" && (
        <Question title="What are they buying?">
          <ChoiceStep<Goods>
            value={goods}
            onChoose={(g) => {
              setGoods(g);
              setAskPrice(guessAsk(g));
              go(g === "eggs" ? "eggs" : g === "chicks" ? "chicks" : "birds");
            }}
            options={[
              ...(kinds.includes("birds")
                ? [
                    {
                      value: "birds" as const,
                      title: "Birds",
                      detail: `${free.toLocaleString("en-NG")} free to sell`,
                      icon: <Bird aria-hidden />,
                    },
                  ]
                : []),
              ...(kinds.includes("eggs")
                ? [
                    {
                      value: "eggs" as const,
                      title: "Eggs",
                      detail: `${eggs.trays.toLocaleString("en-NG")} trays in stock`,
                      icon: <Egg aria-hidden />,
                    },
                  ]
                : []),
              ...(kinds.includes("chicks")
                ? [
                    {
                      value: "chicks" as const,
                      title: "Day-old chicks",
                      detail: `${chicksInStock.toLocaleString("en-NG")} in stock`,
                      icon: <Bird aria-hidden />,
                    },
                  ]
                : []),
              ...(kinds.includes("both")
                ? [{ value: "both" as const, title: "Birds and eggs", icon: <Layers aria-hidden /> }]
                : []),
            ]}
          />
        </Question>
      )}

      {flow.at === "birds" && (
        <Question
          title="How many birds?"
          hint={`${limit.toLocaleString("en-NG")} free${batch ? ` in ${batch.code}` : " to sell"}`}
        >
          <CountStep
            id="birds"
            label="Birds"
            unit="bird"
            value={birds}
            min={1}
            onChange={(n) => setBirds(Math.min(n, 999_999))}
            quick={QUICK}
            max={limit}
            invalid={tried && !!blocker.birds}
          />
        </Question>
      )}

      {flow.at === "eggs" && (
        <Question
          title="How many trays of eggs?"
          hint={`${eggs.trays.toLocaleString("en-NG")} in stock, 30 eggs a tray`}
        >
          <CountStep
            id="trays"
            label="Trays"
            unit="tray"
            value={trays}
            min={1}
            onChange={(n) => setTrays(Math.min(n, 999_999))}
            quick={QUICK_TRAYS}
            max={eggs.trays}
            invalid={tried && !!blocker.eggs}
          />
        </Question>
      )}

      {flow.at === "chicks" && (
        <Question title="How many chicks?" hint={`${chicksInStock.toLocaleString("en-NG")} day-old chicks in stock`}>
          <CountStep
            id="chicks"
            label="Chicks"
            unit="chick"
            value={chicks}
            min={1}
            onChange={(n) => setChicks(Math.min(n, 9_999_999))}
            quick={QUICK_CHICKS}
            max={chicksInStock}
            invalid={tried && !!blocker.chicks}
          />
        </Question>
      )}

      {flow.at === "who" && (
        <Question title="Who is buying?">
          <PickStep
            label="Search customers"
            value={who}
            usual={usualWho}
            options={[
              { id: WALK_IN, title: "Someone walking in", detail: "No name needed" },
              ...customers.map((c) => ({ id: c.id, title: c.name })),
            ]}
            onPick={(id) => {
              setWho(id);
              if (id === WALK_IN) advance(null);
              else void lookUp(id).then(advance);
            }}
            add={{
              kind: "customer",
              onAdded: (c) => {
                keepAdded({ id: c.id, name: c.name, queued: c.queued });
                setWho(c.id);
                // New: no contract to price by.
                setContracts((all) => ({ ...all, [c.id]: null }));
                advance(null);
              },
            }}
          />
        </Question>
      )}

      {flow.at === "price" && (
        <Question title={sellBirds ? "What price?" : sellEggs ? "What price a tray?" : "What price a chick?"}>
          <div className="space-y-5">
            {sellBirds && birdPrice}
            {sellBirds && floorNote}
            {sellEggs && trayField}
            {sellChicks && chickField}
          </div>
        </Question>
      )}

      {flow.at === "weight" && (
        <Question
          title="Did you weigh them?"
          hint={
            estimate
              ? `Leave it empty if not: Fowlex counts about ${(Math.round(estimate / 100) / 10).toLocaleString("en-NG")} kg from the batch's weight.`
              : "Type their weight in all."
          }
        >
          <Field id="kg" label="They weigh in all (kg)">
            {(a11y) => (
              <Input
                {...a11y}
                inputMode="decimal"
                className="num h-16 text-3xl font-semibold sm:text-3xl"
                placeholder={estimate ? String(Math.round(estimate / 100) / 10) : "0"}
                value={kg}
                onChange={(e) => setKg(decimalText(e.target.value).slice(0, 8))}
              />
            )}
          </Field>
        </Question>
      )}

      {flow.at === "paid" && (
        <Question title="How are they paying?">
          <ChoiceStep<PaidBy>
            options={paidOptions}
            value={paidBy}
            usual={usualHow}
            onChoose={(m) => {
              setPaidBy(m);
              go("confirm");
            }}
          />
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            {below && floorNote}
            <MoreDetail open={detail} onOpenChange={setDetail}>
              {sellBirds && batches.length > 1 && (
                <fieldset className="min-w-0 space-y-2">
                  <legend className="text-sm font-semibold text-fg">From batch</legend>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { id: "", label: "The oldest first" },
                      ...batches.map((b) => ({
                        id: b.id,
                        label: `${b.code} · ${b.free.toLocaleString("en-NG")} free`,
                      })),
                    ].map((b) => (
                      <button
                        key={b.id || "oldest"}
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
              )}
              {!askPrice && (
                <div className="space-y-4">
                  <p className="text-sm font-semibold text-fg">
                    The price
                    {sellBirds && price ? (
                      <span className="font-normal text-fg-muted">
                        {" "}
                        · {priceLabel({ pricing: birdPricing, priceKobo: price })}
                      </span>
                    ) : null}
                  </p>
                  {sellBirds && birdPrice}
                  {sellEggs && trayField}
                  {sellChicks && chickField}
                </div>
              )}
              {!customer && (
                <div className="grid gap-3 sm:grid-cols-2">
                  <Field id="buyerName" label="Their name" hint="Optional">
                    {(a11y) => (
                      <Input
                        {...a11y}
                        value={contact.name}
                        maxLength={80}
                        autoComplete="off"
                        onChange={(e) => setContact((w) => ({ ...w, name: e.target.value }))}
                      />
                    )}
                  </Field>
                  <Field id="buyerPhone" label="Their phone" hint="Optional: finds them next time">
                    {(a11y) => (
                      <Input
                        {...a11y}
                        type="tel"
                        inputMode="tel"
                        autoComplete="off"
                        placeholder="0803 123 4567"
                        value={contact.phone}
                        onChange={(e) => setContact((w) => ({ ...w, phone: e.target.value }))}
                      />
                    )}
                  </Field>
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <MoneyField
                  id="deliveryKobo"
                  label="Delivery charge"
                  hint="What they pay for delivery, if anything"
                  value={deliveryKobo}
                  onChange={setDeliveryKobo}
                />
                <MoneyField
                  id="discountKobo"
                  label="Discount"
                  hint="Taken off what they pay"
                  value={discountKobo}
                  onChange={setDiscountKobo}
                  invalid={tried && (discountKobo ?? 0) > subtotal}
                />
              </div>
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
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
