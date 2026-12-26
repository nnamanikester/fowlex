import { batchOn, LOG } from "@/lib/site/kit-data";

import { Tick } from "./tick";

/** The daily log on a phone, one question a screen: how many died, answered. */
export function LogStep({ deaths = LOG.deaths }: { deaths?: number }) {
  const b = batchOn(26);
  return (
    <div className="vk-screen">
      <p className="vk-step">Step 2 of 9 · {b.code}</p>
      <h4 className="vk-q">How many birds died today?</h4>
      <div className="vk-stepper" data-rise>
        <span>−</span>
        <Tick value={deaths} />
        <span>+</span>
      </div>
      <div className="vk-chips" data-rise>
        {[0, 1, 2, 3, 5].map((n) => (
          <span key={n} data-on={n === deaths ? "" : undefined}>
            {n}
          </span>
        ))}
      </div>
      <span className="vk-btn" data-press>
        Next
      </span>
    </div>
  );
}
