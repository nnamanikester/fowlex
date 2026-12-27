"use client";

import { House, Pill, Plus, Syringe } from "lucide-react";

import { Choice, Count, Question } from "@/components/flow";
import { useFlows } from "@/components/flow/frame";
import { Stagger } from "@/components/onboarding/motion";
import { type Unit, quantity } from "@/lib/inventory/rules";
import { counted } from "@/lib/words";

import { dueFor, type MedItem, NO_MED } from "./given";
import { type FarmDayModel } from "./use-farm-day";

const list = (words: string[]) =>
  words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** "Did any birds get medicine or a vaccine today?" with what's due today said under it. */
export function MedicineAsk({ m }: { m: FarmDayModel }) {
  const today = m.date === m.today;
  const due = today ? m.due.filter((d) => m.batches.some((b) => b.id === d.batchId)) : [];
  const vaccines = [...new Set(due.map((d) => d.vaccine))];
  const codes = (vaccine: string) =>
    list(due.filter((d) => d.vaccine === vaccine).map((d) => m.batches.find((b) => b.id === d.batchId)!.code));
  return (
    <Question
      title={`Did any birds get medicine or a vaccine ${today ? "today" : "that day"}?`}
      hint={vaccines.length ? vaccines.map((v) => `${v} is due in ${codes(v)}.`).join(" ") : undefined}
    >
      <Stagger className="grid gap-3" from={1}>
        <Choice
          selected={m.answers.medAny === true}
          onSelect={() => m.answerMed(true)}
          title="Yes"
          detail="Choose what, then the batches"
          icon={<Syringe aria-hidden />}
        />
        <Choice selected={m.answers.medAny === false} onSelect={() => m.answerMed(false)} title="No" />
      </Stagger>
    </Question>
  );
}

/** Which one: from the store (those due today first), or added there and then. */
export function MedWhich({ m, i }: { m: FarmDayModel; i: number }) {
  const flows = useFlows();
  const med = m.answers.medicine[i] ?? NO_MED;
  const today = m.date === m.today;
  const dueCodes = (item: MedItem) =>
    today ? dueFor(item, m.due).flatMap((id) => m.batches.find((b) => b.id === id)?.code ?? []) : [];
  const items = [...m.medicines].sort((a, b) => Number(dueCodes(b).length > 0) - Number(dueCodes(a).length > 0));
  return (
    <Question title="What was given?">
      <Stagger className="grid gap-3" from={1}>
        {items.map((item) => {
          const codes = dueCodes(item);
          return (
            <Choice
              key={item.id}
              selected={med.itemId === item.id}
              onSelect={() => m.pickMed(i, item)}
              title={item.name}
              detail={
                codes.length ? `Due today in ${list(codes)}` : item.category === "vaccine" ? "Vaccine" : "Medicine"
              }
              icon={item.category === "vaccine" ? <Syringe aria-hidden /> : <Pill aria-hidden />}
            />
          );
        })}
        {flows.can("item") && (
          <Choice
            selected={false}
            onSelect={() =>
              flows.open("item", {
                prefill: { category: "medication" },
                onDone: (item) => m.pickMed(i, { ...item, queued: item.queued }),
              })
            }
            title="Something not in the store"
            detail={items.length ? "Add it, then carry on" : "Nothing in the store yet: add it"}
            icon={<Plus aria-hidden />}
          />
        )}
      </Stagger>
      {!items.length && !flows.can("item") && (
        <p className="text-base text-fg-muted">
          Nothing is in the store to give. Ask an owner or manager to add it, then log it here.
        </p>
      )}
    </Question>
  );
}

/** The batches that got it: tick them; a batch due a dose it's for is ticked already. */
export function MedBatches({ m, i }: { m: FarmDayModel; i: number }) {
  const med = m.answers.medicine[i] ?? NO_MED;
  const due = m.date === m.today ? dueFor({ name: med.name, category: "vaccine" }, m.due) : [];
  const toggle = (id: string) =>
    m.setMed(i, {
      batchIds: med.batchIds.includes(id)
        ? med.batchIds.filter((b) => b !== id)
        : m.batches.map((b) => b.id).filter((b) => b === id || med.batchIds.includes(b)),
    });
  return (
    <Question title={`Which batches got ${med.name}?`} hint="Tick each one.">
      <Stagger className="grid gap-3" from={1}>
        {m.batches.map((b) => (
          <Choice
            key={b.id}
            mark="check"
            selected={med.batchIds.includes(b.id)}
            onSelect={() => toggle(b.id)}
            title={b.code}
            detail={[b.houseName, counted(b.liveBirds, "bird"), due.includes(b.id) ? "Due today" : ""]
              .filter(Boolean)
              .join(" · ")}
            icon={<House aria-hidden />}
          />
        ))}
      </Stagger>
    </Question>
  );
}

/** How much each batch got, in the item's unit. One unless they say more. */
export function MedDose({ m, i }: { m: FarmDayModel; i: number }) {
  const med = m.answers.medicine[i] ?? NO_MED;
  const unit = (med.unit || "unit") as Unit;
  const many = med.batchIds.length > 1;
  return (
    <Question
      title={many ? "How much did each batch get?" : `How much ${med.name} was used?`}
      hint={`In ${quantity(2, unit).replace(/^2 /, "")}. It comes off the store.`}
    >
      <Count
        id={`dose-${i}`}
        label={many ? "Each batch" : "Used"}
        unit={quantity(1, unit).replace(/^1 /, "")}
        value={med.quantity}
        onChange={(q) => m.setMed(i, { quantity: q })}
        min={0}
        invalid={m.tried && !!m.problem}
      />
    </Question>
  );
}

/** Anything else given: another one, or on. */
export function MedMore({ m }: { m: FarmDayModel }) {
  return (
    <Question title="Anything else given?">
      <Stagger className="grid gap-3" from={1}>
        <Choice selected={false} onSelect={() => m.moreMed(true)} title="Yes, something else" />
        <Choice selected={false} onSelect={() => m.moreMed(false)} title="No, that's all" />
      </Stagger>
    </Question>
  );
}
