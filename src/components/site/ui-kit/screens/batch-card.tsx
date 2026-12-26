import { House } from "lucide-react";

import { batchOn } from "@/lib/site/kit-data";

import { Tick } from "./tick";

/** A batch as its card shows it. */
export function BatchCard({ day = 26 }: { day?: number }) {
  const b = batchOn(day);
  return (
    <div className="vk-card vk-batch">
      <div className="vk-batch-head">
        <House />
        <div>
          <b>{b.code}</b>
          <small>
            {b.house} · Day {b.day}
          </small>
        </div>
      </div>
      <dl className="vk-stats">
        <div data-rise>
          <dt>Birds alive</dt>
          <dd>
            <Tick value={b.alive} from={b.placed} />
          </dd>
        </div>
        <div data-rise>
          <dt>Average weight</dt>
          <dd>
            <Tick value={b.weightKg} format="kg" />
          </dd>
        </div>
        <div data-rise>
          <dt>Feed a bird</dt>
          <dd>
            <Tick value={b.feedPerBirdKg} format="kg" />
          </dd>
        </div>
        <div data-rise>
          <dt>Mortality</dt>
          <dd>
            <Tick value={b.mortalityPct} format="pct" />
          </dd>
        </div>
      </dl>
    </div>
  );
}
