"use client";

import * as React from "react";
import { Banknote, CircleCheck, Clock, Landmark } from "lucide-react";

import { BirdPrice, MoneyField } from "../sale-parts";
import {
  ChoiceStep,
  CountStep,
  FlowBar,
  FlowSheet,
  nextAction,
  type Option,
  PickStep,
  Question,
} from "@/components/flow";
import { Field } from "@/components/auth";
import { HelpLink } from "@/components/help/help-link";
import { Input } from "@/components/ui/input";
import { naira } from "@/lib/flows/words";
import { decimalText } from "@/lib/numbers";
import { cn } from "@/lib/utils";

import { type PaidBy, QUICK, QUICK_CHICKS, QUICK_TRAYS, WALK_IN } from "./helpers";
import { ConfirmStep } from "./confirm-step";
import { QueuedDone } from "./queued-done";
import { TransferPay } from "./transfer-pay";
import { useOnline } from "@/lib/offline/online";
import { type SellNowProps, useSellNow } from "./use-sell-now";
import { WhatStep } from "./what-step";

/**
 * Sell now, one question a screen (docs/flows.md, "Selling"): what (birds, eggs or chicks, asked
 * only when there's more than one to sell), how many (quick counts), to whom (usually the last, or
 * someone walking in), the price (from their contract or the price list, asked only when there's
 * a choice to make), how they pay, then one sentence to confirm. Which batch, the price, their name
 * or phone, a delivery charge, a discount and a note are "More detail". Cash is recorded at once;
 * a transfer turns into a bank slip that becomes Paid when the money lands; later leaves the
 * invoice to pay. With no signal, cash and later are kept on the phone and sent when it's back.
 */
/** Why a transfer can't be taken with no signal, and what can be instead. */
export const NO_SIGNAL_TRANSFER = "Needs a signal. Take cash, or say they'll pay later: that's kept on this phone.";

export function SellNowFlow(props: SellNowProps) {
  const s = useSellNow(props);
  const hasSignal = useOnline();
  const {
    customers,
    keepAdded,
    goods,
    sellBirds,
    sellEggs,
    sellChicks,
    birds,
    setBirds,
    trays,
    setTrays,
    chicks,
    setChicks,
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
    setContracts,
    contract,
    online,
    usualHow,
    paidBy,
    setPaidBy,
    tried,
    failure,
    busy,
    queued,
    collection,
    sold,
    order,
    flow,
    birdPricing,
    price,
    batch,
    limit,
    estimate,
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
    sell,
    prices,
    eggs,
    chicksInStock,
    onClose,
  } = s;

  if (collection && sold) return <TransferPay s={s} collection={collection} sold={sold} />;

  if (queued) return <QueuedDone s={s} />;
  const signal = hasSignal;

  const paidOptions: Option<PaidBy>[] = [
    { value: "cash", title: "Cash now", detail: "Marked paid at once", icon: <Banknote aria-hidden /> },
    ...(online
      ? [
          {
            value: "transfer" as const,
            title: "Transfer now",
            // With no signal only why it's off is said, never what it would do.
            ...(signal && { detail: "Fowlex gives an account for this sale; it turns paid when the money lands" }),
            icon: <Landmark aria-hidden />,
            // Real money through Paystack: it waits for a signal; cash or pay later are kept on the phone.
            ...(!signal && { disabledReason: NO_SIGNAL_TRANSFER }),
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
      {flow.at === "what" && <WhatStep s={s} />}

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
        <ConfirmStep s={s} birdPrice={birdPrice} trayField={trayField} chickField={chickField} floorNote={floorNote} />
      )}
    </FlowSheet>
  );
}
