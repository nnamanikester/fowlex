"use client";

import * as React from "react";
import { Bird, CalendarCheck, CircleAlert, Egg, Layers, ListChecks } from "lucide-react";

import { BirdPrice, type ContractPrice, type Goods, goodsWords, keep, kept, MoneyField } from "./sale-parts";
import type { BatchOption, CustomerOption } from "./order-sheet";
import {
  ChoiceStep,
  ConfirmSentence,
  CountStep,
  DayStep,
  FlowBar,
  FlowDone,
  FlowSheet,
  MoreDetail,
  nextAction,
  PickStep,
  Question,
  useAdded,
  useFlow,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/input";
import { type AuthError, apiRequest, asProblem } from "@/lib/auth/client";
import type { Pricing } from "@/lib/contracts/rules";
import { dayWords, naira } from "@/lib/flows/words";
import { sendOrKeep, useRequestId } from "@/lib/offline/outbox";
import { lineAmount, type OrderLine } from "@/lib/sales/rules";
import type { OrderView, Quote } from "@/lib/sales/service";
import type { PriceOption } from "@/lib/shop/prices";

type Step = "who" | "what" | "batch" | "birds" | "eggs" | "chicks" | "day" | "price" | "confirm";

const WHO = "fowlex.order.customer";
const PER_CHICK = "fowlex.sell.perChick";
const QUICK = [10, 20, 50, 100, 200, 500];
const QUICK_TRAYS = [5, 10, 20, 50];
const QUICK_CHICKS = [50, 100, 200, 500];

/**
 * A new order, one question a screen (docs/flows.md, "Selling"): who it's for (usually the last),
 * what (birds, eggs or chicks, asked only when there's more than one), the batch when there are
 * several, how many (quick counts), the day it goes, the price (their contract's, or the price
 * list's, asked only when there's a choice to make), then one sentence to confirm with what they
 * already owe. A delivery charge and a note are "More detail"; birds from several batches open the
 * full form. With no signal it's kept on the phone and booked when the signal is back.
 */
export function OrderFlow({
  customers: given,
  customerId,
  batches,
  eggTrays = 0,
  trayPriceKobo = null,
  chicksInStock = 0,
  prices = [],
  today,
  onClose,
  onSaved,
  onFull,
}: {
  customers: CustomerOption[];
  /** Booking for this customer (from their page): who isn't asked. */
  customerId?: string;
  batches: BatchOption[];
  /** Trays of eggs in stock, and the usual price a tray. */
  eggTrays?: number;
  trayPriceKobo?: number | null;
  /** Day-old chicks hatched on the farm, in stock to sell. */
  chicksInStock?: number;
  /** The farm's prices, the usual one first. */
  prices?: PriceOption[];
  today: string;
  onClose: () => void;
  onSaved: (message: string) => void;
  /** The full form, for birds from several batches. */
  onFull: () => void;
}) {
  // A customer added from the first question is chosen at once.
  const [customers, keepAdded] = useAdded(given);
  const kinds: Goods[] = [
    ...(batches.length ? (["birds"] as const) : []),
    // Eggs are offered where the farm has them, or has sold them before.
    ...(eggTrays > 0 || trayPriceKobo ? (["eggs"] as const) : []),
    ...(chicksInStock > 0 ? (["chicks"] as const) : []),
    ...(batches.length && (eggTrays > 0 || trayPriceKobo) ? (["both"] as const) : []),
  ];
  const [usualWho] = React.useState(() => {
    const last = kept(WHO);
    return customers.some((c) => c.id === last) ? last : null;
  });
  const [who, setWho] = React.useState<string | null>(customerId ?? usualWho);
  const customer = customers.find((c) => c.id === who);
  const [goods, setGoods] = React.useState<Goods | null>(kinds.length === 1 ? kinds[0] : null);
  const sellBirds = goods === "birds" || goods === "both";
  const sellEggs = goods === "eggs" || goods === "both";
  const sellChicks = goods === "chicks";
  const [batchId, setBatchId] = React.useState<string | null>(batches.length === 1 ? batches[0].id : null);
  const batch = batches.find((b) => b.id === batchId);
  const [birds, setBirds] = React.useState(1);
  const [trays, setTrays] = React.useState(1);
  const [chicks, setChicks] = React.useState(1);
  const [date, setDate] = React.useState(today);
  const usual = prices[0];
  const [pricing, setPricing] = React.useState<Pricing>(usual?.pricing ?? "perKg");
  const [perKg, setPerKg] = React.useState<number | null>(prices.find((p) => p.pricing === "perKg")?.priceKobo ?? null);
  const [perBird, setPerBird] = React.useState<number | null>(
    prices.find((p) => p.pricing === "perBird")?.priceKobo ?? null,
  );
  const [trayPrice, setTrayPrice] = React.useState<number | null>(trayPriceKobo);
  const [chickPrice, setChickPrice] = React.useState<number | null>(() => Number(kept(PER_CHICK)) || null);
  const [deliveryKobo, setDeliveryKobo] = React.useState<number | null>(null);
  const [notes, setNotes] = React.useState("");
  const [quotes, setQuotes] = React.useState<Record<string, Quote | null>>({});
  const quote = who ? quotes[`${who}|${date}`] : undefined;
  const contract: ContractPrice | null =
    quote?.contract && quote.priceKobo
      ? { number: quote.contract.number, pricing: quote.pricing, priceKobo: quote.priceKobo }
      : null;

  /** Whether the price is asked, guessed from the start so the step count doesn't jump; settled after the day. */
  const guessAsk = (g: Goods | null) =>
    !!g &&
    (((g === "birds" || g === "both") && prices.length !== 1) ||
      ((g === "eggs" || g === "both") && !trayPriceKobo) ||
      (g === "chicks" && !chickPrice));
  const [askPrice, setAskPrice] = React.useState(() => guessAsk(goods));
  const [tried, setTried] = React.useState(false);
  const [failure, setFailure] = React.useState<AuthError | null>(null);
  const [busy, setBusy] = React.useState(false);
  const [queued, setQueued] = React.useState<string | null>(null);
  // One id for a new order: sent again (back online, or tapped twice), it's booked once.
  const [requestId] = useRequestId();

  // The customer's price and what they owe, for the day it goes: fetched as soon as both are known.
  React.useEffect(() => {
    if (!who) return;
    const key = `${who}|${date}`;
    let live = true;
    apiRequest<Quote>(`/api/sales/quote?customerId=${who}&date=${date}`, "GET").then(
      (q) => {
        if (!live) return;
        setQuotes((all) => ({ ...all, [key]: q }));
        // No price list: the farm's price from Settings, to start with.
        if (!q.contract && q.priceKobo && !prices.length) {
          const kobo = q.priceKobo;
          setPricing(q.pricing);
          (q.pricing === "perKg" ? setPerKg : setPerBird)((p) => p ?? kobo);
        }
      },
      // No signal: the farm's own prices stand, and the server checks the limit when it's sent.
      () => live && setQuotes((all) => ({ ...all, [key]: null })),
    );
    return () => {
      live = false;
    };
  }, [who, date, prices.length]);

  const stepsFor = (ask: boolean): Step[] => [
    ...(customerId ? [] : (["who"] as const)),
    ...(kinds.length > 1 ? (["what"] as const) : []),
    ...(goods
      ? ([
          ...(sellBirds && batches.length > 1 ? (["batch"] as const) : []),
          ...(sellBirds ? (["birds"] as const) : []),
          ...(sellEggs ? (["eggs"] as const) : []),
          ...(sellChicks ? (["chicks"] as const) : []),
          "day",
          ...(ask ? (["price"] as const) : []),
          "confirm",
        ] as const)
      : []),
  ];
  const order = stepsFor(askPrice);
  const flow = useFlow(order);

  const birdPricing = contract?.pricing ?? pricing;
  const price = contract ? contract.priceKobo : pricing === "perKg" ? perKg : perBird;
  const needsPrice = () =>
    (sellBirds && !contract && (!price || prices.length > 1)) ||
    (sellEggs && !trayPrice) ||
    (sellChicks && !chickPrice);

  const go = (step: Step) => {
    setTried(false);
    setFailure(null);
    flow.go(step);
  };
  /** On to the next step; leaving the day decides whether the price is asked. */
  const advance = () => {
    const all = stepsFor(true);
    const next = all[all.indexOf(flow.at) + 1];
    if (next !== "price") return go(stepsFor(askPrice)[order.indexOf(flow.at) + 1]);
    const ask = needsPrice();
    setAskPrice(ask);
    go(ask ? "price" : "confirm");
  };
  const back = flow.back
    ? () => {
        setTried(false);
        setFailure(null);
        flow.back!();
      }
    : null;

  const line: OrderLine | null =
    sellBirds && batch
      ? { batchId: batch.id, birds, weightGrams: 0, priceKobo: price ?? 0, pricing: birdPricing }
      : null;
  /** Not weighed: the batch's weight a bird times the birds, as the server will price it. */
  const estimate = line ? Math.round((batch?.birdGrams ?? 0) * line.birds) : 0;
  const birdTotal = line ? lineAmount(birdPricing === "perKg" ? { ...line, weightGrams: estimate } : line) : 0;
  const total =
    birdTotal +
    (sellEggs ? trays * (trayPrice ?? 0) : 0) +
    (sellChicks ? chicks * (chickPrice ?? 0) : 0) +
    (deliveryKobo ?? 0);
  const owed = quote?.owedKobo ?? 0;
  const limit = quote?.limitKobo ?? null;
  const over = limit !== null && owed + total > limit;

  const blocker: Partial<Record<Step, string>> = {
    birds:
      birds < 1
        ? "Choose how many birds."
        : batch && birds > batch.liveBirds
          ? `${batch.code} has ${batch.liveBirds.toLocaleString("en-NG")} birds.`
          : undefined,
    eggs: trays < 1 ? "Choose how many trays." : undefined,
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
  };
  const next = () => {
    setTried(true);
    if (blocker[flow.at]) return;
    advance();
  };

  const what = goods ? goodsWords(goods, { birds, trays, chicks }) : "";
  const sentence = `Booked ${what}${sellBirds && batch ? ` from ${batch.code}` : ""} for ${customer?.name ?? ""}, going ${
    date === today ? "today" : `on ${dayWords(date, today)}`
  }, for ${sellBirds && birdPricing === "perKg" ? "about " : ""}${naira(total)}.`;

  const book = async (confirm = false) => {
    if (!who || !goods) return;
    setBusy(true);
    setFailure(null);
    try {
      const sent = await sendOrKeep<OrderView>(
        "/api/sales",
        {
          customerId: who,
          deliveryDate: date,
          lines: line ? [line] : [],
          eggLines: sellEggs ? [{ trays, priceKobo: trayPrice ?? 0 }] : [],
          chickLines: sellChicks ? [{ chicks, priceKobo: chickPrice ?? 0 }] : [],
          deliveryKobo: deliveryKobo ?? 0,
          notes: notes.trim(),
          confirm,
        },
        {
          requestId,
          label: `Order for ${customer?.name ?? "a customer"}, ${date}`,
          // A customer added here with no signal goes first; the order waits for them.
          after: [customer?.queued && { requestId: customer.queued, field: "customerId" }],
        },
      );
      if (!customerId) keep(WHO, who);
      if (sellChicks && chickPrice) keep(PER_CHICK, String(chickPrice));
      if (sent.queued) return setQueued(sentence);
      onSaved(`${sent.result.number} booked for ${sent.result.customerName}.`);
    } catch (e) {
      setFailure(asProblem(e));
    } finally {
      setBusy(false);
    }
  };
  const overCredit = failure?.code === "over_credit";

  if (queued)
    return (
      <FlowSheet title="New order" onClose={onClose} step="done" order={["done"]}>
        <FlowDone
          offline
          requestId={requestId}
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

  const problem = failure?.message ?? (tried ? blocker[flow.at] : undefined);
  const primary =
    flow.at === "confirm"
      ? {
          label: overCredit ? "Book it anyway" : "Book the order",
          onClick: () => void book(overCredit),
          loading: busy,
          icon: <CalendarCheck />,
        }
      : ["birds", "eggs", "chicks", "day", "price"].includes(flow.at)
        ? nextAction(next)
        : null;

  return (
    <FlowSheet
      title="New order"
      help={<HelpLink screen="sheet:order" />}
      onClose={() => !busy && onClose()}
      index={flow.index}
      count={goods ? order.length : null}
      step={flow.at}
      order={order}
      bar={<FlowBar onBack={back} primary={primary} problem={problem} busy={busy} />}
    >
      {flow.at === "who" && (
        <Question title="Who is the order for?">
          <PickStep
            label="Search customers"
            value={who}
            usual={usualWho}
            options={customers.map((c) => ({ id: c.id, title: c.name }))}
            onPick={(id) => {
              setWho(id);
              advance();
            }}
            add={{
              kind: "customer",
              onAdded: (c) => {
                keepAdded({ id: c.id, name: c.name, queued: c.queued });
                setWho(c.id);
                advance();
              },
            }}
          />
        </Question>
      )}

      {flow.at === "what" && (
        <Question title="What are they buying?">
          <ChoiceStep<Goods>
            value={goods}
            onChoose={(g) => {
              setGoods(g);
              setAskPrice(guessAsk(g));
              go(g === "eggs" ? "eggs" : g === "chicks" ? "chicks" : batches.length > 1 ? "batch" : "birds");
            }}
            options={[
              ...(kinds.includes("birds")
                ? [{ value: "birds" as const, title: "Birds", icon: <Bird aria-hidden /> }]
                : []),
              ...(kinds.includes("eggs")
                ? [
                    {
                      value: "eggs" as const,
                      title: "Eggs",
                      detail: `${eggTrays.toLocaleString("en-NG")} trays in stock now`,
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

      {flow.at === "batch" && (
        <Question title="From which batch?">
          <div className="space-y-4">
            <PickStep
              label="Search batches"
              value={batchId}
              options={batches.map((b) => ({
                id: b.id,
                title: b.code,
                detail: `${b.liveBirds.toLocaleString("en-NG")} birds`,
              }))}
              onPick={(id) => {
                setBatchId(id);
                advance();
              }}
            />
            <Button variant="ghost" fullWidth onClick={onFull}>
              <ListChecks /> Birds from several batches? Use the full form
            </Button>
          </div>
        </Question>
      )}

      {flow.at === "birds" && (
        <Question
          title="How many birds?"
          hint={batch ? `${batch.liveBirds.toLocaleString("en-NG")} in ${batch.code}` : undefined}
        >
          <CountStep
            id="birds"
            label="Birds"
            unit="bird"
            value={birds}
            min={1}
            onChange={(n) => setBirds(Math.min(n, 9_999_999))}
            quick={QUICK}
            max={batch?.liveBirds}
            invalid={tried && !!blocker.birds}
          />
        </Question>
      )}

      {flow.at === "eggs" && (
        <Question
          title="How many trays of eggs?"
          hint={`30 eggs a tray${eggTrays > 0 ? `, ${eggTrays.toLocaleString("en-NG")} in stock now` : ""}`}
        >
          <CountStep
            id="trays"
            label="Trays"
            unit="tray"
            value={trays}
            min={1}
            onChange={(n) => setTrays(Math.min(n, 9_999_999))}
            quick={QUICK_TRAYS}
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

      {flow.at === "day" && (
        <Question title="When does it go?">
          <DayStep ahead value={date} onChange={setDate} today={today} />
        </Question>
      )}

      {flow.at === "price" && (
        <Question title={sellBirds ? "What price?" : sellEggs ? "What price a tray?" : "What price a chick?"}>
          <div className="space-y-5">
            {sellBirds && (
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
            )}
            {sellEggs && (
              <MoneyField
                id="trayPrice"
                label="Price a tray"
                value={trayPrice}
                onChange={setTrayPrice}
                invalid={tried && !trayPrice}
              />
            )}
            {sellChicks && (
              <MoneyField
                id="chickPrice"
                label="Price a chick"
                value={chickPrice}
                onChange={setChickPrice}
                invalid={tried && !chickPrice}
              />
            )}
          </div>
        </Question>
      )}

      {flow.at === "confirm" && (
        <Question title="Is this right?">
          <div className="space-y-4">
            <ConfirmSentence>{sentence}</ConfirmSentence>
            {contract && sellBirds && (
              <p className="text-base text-fg-muted">Priced by their contract {contract.number}.</p>
            )}
            {sellBirds && birdPricing === "perKg" && (
              <p className="text-base text-fg-muted">By weight: it&apos;s weighed when it&apos;s delivered.</p>
            )}
            {quote && (owed > 0 || limit !== null) && (
              <p
                className={
                  over
                    ? "flex items-start gap-2 rounded-xl border border-warning-line bg-warning-subtle px-4 py-3 text-base text-fg"
                    : "text-base text-fg-muted"
                }
              >
                {over && <CircleAlert className="mt-1 size-4 shrink-0 text-warning-fg" aria-hidden />}
                <span>
                  {customer?.name} already owes {naira(owed)}
                  {limit !== null && ` of their ${naira(limit)} limit${over ? ": this order takes them over it" : ""}`}.
                </span>
              </p>
            )}
            <MoreDetail>
              <MoneyField
                id="deliveryKobo"
                label="Delivery charge"
                hint="What they pay for delivery, if anything"
                value={deliveryKobo}
                onChange={setDeliveryKobo}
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
              <p className="text-sm text-fg-muted">A discount goes on its invoice, once it&apos;s booked.</p>
            </MoreDetail>
          </div>
        </Question>
      )}
    </FlowSheet>
  );
}
