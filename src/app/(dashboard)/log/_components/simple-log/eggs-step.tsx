"use client";

import { Count, Question } from "@/components/flow";
import { TRAY, trays } from "@/lib/logs/rules";

import { type SimpleLogModel } from "./simple-log-actions";

/** The eggs collected. */
export function EggsStep({ m }: { m: SimpleLogModel }) {
  const { eggTrays, setEggTrays, eggsLoose, setEggsLoose, cracked, setCracked, at, tried, errors } = m;
  return (
    <>
      {at === "eggs" && (
        <Question title="How many eggs were collected?" hint={`A tray holds ${TRAY}.`}>
          <div className="space-y-6">
            <Count id="eggTrays" label="Full trays" unit="Tray" value={eggTrays} onChange={setEggTrays} />
            <Count
              id="eggsLoose"
              label="Loose eggs"
              unit="Loose egg"
              value={eggsLoose}
              max={TRAY - 1}
              onChange={setEggsLoose}
            />
            <Count
              id="cracked"
              label="Cracked eggs"
              unit="Cracked egg"
              value={cracked}
              onChange={setCracked}
              invalid={tried && !!errors.eggs}
            />
            <p className="text-lg font-semibold text-fg" aria-live="polite">
              {trays(eggTrays * TRAY + eggsLoose)} collected
            </p>
          </div>
        </Question>
      )}
    </>
  );
}
