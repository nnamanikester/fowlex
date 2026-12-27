"use client";

import { ChoiceStep, Question } from "@/components/flow";
import { dueWords, type HealthStep, vaccineName } from "@/lib/health/flow";
import { type Dose } from "@/lib/health/rules";

/** A due dose from the programme: "Given?" */
export function GivenStep({
  dose,
  code,
  today,
  item,
  when,
  date,
  placedOn,
  onClose,
  setWhen,
  setDate,
  go,
}: {
  dose: Dose;
  code: string;
  today: string;
  item: { name: string } | null;
  when: "today" | "other" | null;
  date: string;
  placedOn: string;
  onClose: () => void;
  setWhen: (v: "today" | "other") => void;
  setDate: (v: string) => void;
  go: (step: HealthStep) => void;
}) {
  return (
    <Question
      title={`${vaccineName(dose)} for ${code} ${dueWords(dose.dueOn, today)}. Given?`}
      hint={`${dose.route}, day ${dose.day} of the programme.${item ? ` From the store: ${item.name}.` : ""}`}
    >
      <ChoiceStep
        options={[
          { value: "today", title: "Yes, today" },
          { value: "other", title: "Yes, on another day" },
          { value: "not", title: "Not yet", detail: "It stays on the programme as due" },
        ]}
        value={when}
        onChoose={(w) => {
          if (w === "not") return onClose();
          setWhen(w);
          if (w === "today") {
            setDate(today);
            go("confirm");
          } else {
            if (date === today) setDate(dose.dueOn < today && dose.dueOn >= placedOn ? dose.dueOn : today);
            go("day");
          }
        }}
      />
    </Question>
  );
}
