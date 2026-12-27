"use client";

import * as React from "react";
import { Bird, Egg, Layers } from "lucide-react";

import { type Goods } from "../sale-parts";
import { ChoiceStep, Question } from "@/components/flow";

import type { SellNowState } from "./use-sell-now";

/** "What are they buying?": birds, eggs, chicks or both, when there's more than one to sell. */
export function WhatStep({ s }: { s: SellNowState }) {
  const { free, kinds, goods, setGoods, guessAsk, setAskPrice, go, eggs, chicksInStock } = s;
  return (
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
  );
}
