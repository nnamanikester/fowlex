"use client";

import { CircleCheck, Package, ShoppingBag } from "lucide-react";

import { Choice, CountStep, Question } from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { Stagger } from "@/components/onboarding/motion";
import { quantity, type Unit } from "@/lib/inventory/rules";

import { midSentence, NO_FIN } from "./store-plan";
import { type FarmDayModel } from "./use-farm-day";

const unitWord = (unit: string, n: number) => quantity(n, (unit || "unit") as Unit).replace(/^[\d.,]+ /, "");

/** "Anything from the store today?" A bag finished, we bought more (the buy flow, over the log), or no. */
export function StoreAsk({ m }: { m: FarmDayModel }) {
  const flows = useFlows();
  const { answers } = m;
  return (
    <Question
      title={`Anything from the store ${m.date === m.today ? "today" : "that day"}?`}
      hint={
        answers.bought.length
          ? `Bought ${answers.bought.join(", ")}. Anything finish?`
          : "Feed, shavings, charcoal: say when a bag finishes, never how much each batch ate."
      }
    >
      <Stagger className="grid gap-3" from={1}>
        <Choice
          selected={answers.storeAny === true}
          onSelect={() => m.answerStore(true)}
          title="A bag finished"
          detail="Say which, and how many"
          icon={<Package aria-hidden />}
        />
        {flows.can("expense") && (
          <Choice
            selected={false}
            onSelect={() =>
              flows.open("expense", {
                prefill: { defaults: { kind: "stock", date: m.date } },
                onDone: (expense) => m.addBought((expense.description || "more for the store").toLowerCase()),
              })
            }
            title="We bought more"
            detail="Stock and the money, together"
            icon={<ShoppingBag aria-hidden />}
          />
        )}
        <Choice
          selected={answers.storeAny === false}
          onSelect={() => m.answerStore(false)}
          title={answers.bought.length ? "Nothing finished" : "No"}
          icon={<CircleCheck aria-hidden />}
        />
      </Stagger>
    </Question>
  );
}

/** What finished: the things the store counts, feed first. */
export function FinWhich({ m, i }: { m: FarmDayModel; i: number }) {
  const fin = m.answers.finished[i] ?? NO_FIN;
  const items = [...m.store].sort((a, b) => Number(b.category === "feed") - Number(a.category === "feed"));
  return (
    <Question title="What finished?">
      {!items.length && (
        <p className="text-base text-fg-muted">Nothing the store counts yet. Buy some first, or add it to the store.</p>
      )}
      <Stagger className="grid gap-3" from={1}>
        {items.map((item) => (
          <Choice
            key={item.id}
            selected={fin.itemId === item.id}
            onSelect={() => m.pickFin(i, item)}
            title={item.name}
            detail={`In ${unitWord(item.unit, 2)}`}
          />
        ))}
      </Stagger>
    </Question>
  );
}

/** How many finished, in the item's unit. Shared across the batches by Fowlex, never asked per batch. */
export function FinHow({ m, i }: { m: FarmDayModel; i: number }) {
  const fin = m.answers.finished[i] ?? NO_FIN;
  return (
    <Question
      title={`How many ${unitWord(fin.unit, 2)} of ${midSentence(fin.name)} finished?`}
      hint="Fowlex shares it across the batches by what they eat."
    >
      <CountStep
        id={`finished-${i}`}
        label="Finished"
        unit={unitWord(fin.unit, 1)}
        value={fin.quantity}
        min={0}
        onChange={(q) => m.setFin(i, { quantity: q })}
        quick={[1, 2, 3, 5]}
        invalid={m.tried && !!m.problem}
      />
    </Question>
  );
}

/** Anything else finished: another one, or on. */
export function FinMore({ m }: { m: FarmDayModel }) {
  return (
    <Question title="Anything else finished?">
      <Stagger className="grid gap-3" from={1}>
        <Choice selected={false} onSelect={() => m.moreFin(true)} title="Yes, something else" />
        <Choice selected={false} onSelect={() => m.moreFin(false)} title="No, that's all" />
      </Stagger>
    </Question>
  );
}
