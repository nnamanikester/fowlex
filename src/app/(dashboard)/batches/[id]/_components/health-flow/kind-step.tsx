"use client";

import { ChoiceStep, Question } from "@/components/flow";
import { healthOrder, type HealthStep } from "@/lib/health/flow";
import { type HealthKind } from "@/lib/health/rules";

import { KINDS, type StockChoice } from "./helpers";

/** "What was given?": a vaccine, medicine or the vet, and the path from there. */
export function KindStep({
  code,
  kind,
  vaccines,
  drugs,
  go,
  s,
}: {
  code: string;
  kind: HealthKind | null;
  vaccines: StockChoice[];
  drugs: StockChoice[];
  go: (step: HealthStep) => void;
  s: {
    setItemId: (v: string | null) => void;
    setDoseKey: (v: string | null) => void;
    setWhen: (v: "today" | "other" | null) => void;
    setRoute: (v: string | null) => void;
    setCostAnswered: (v: boolean) => void;
    setKind: (v: HealthKind) => void;
  };
}) {
  return (
    <Question title={`What was given to ${code}?`}>
      <ChoiceStep
        options={KINDS}
        value={kind}
        onChoose={(k) => {
          if (k !== kind) {
            s.setItemId(null);
            s.setDoseKey(null);
            s.setWhen(null);
            s.setRoute(null);
            s.setCostAnswered(false);
          }
          s.setKind(k);
          const path = healthOrder({
            fromDose: false,
            kind: k,
            doseKey: null,
            when: null,
            itemId: null,
            hasStock: (k === "vaccination" ? vaccines : drugs).length > 0,
            knowsWithdrawal: false,
            costAnswered: false,
            costKobo: 0,
          });
          go(path.order[1]);
        }}
      />
    </Question>
  );
}
