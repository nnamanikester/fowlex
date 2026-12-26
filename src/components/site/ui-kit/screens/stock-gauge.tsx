import { Wheat } from "lucide-react";

import { STORE } from "@/lib/site/kit-data";

import { Tick } from "./tick";

/** The store: feed in bags, a gauge and the days it lasts. */
export function StockGauge({ bags = STORE.bags }: { bags?: number }) {
  const full = Math.min(1, bags / STORE.bought);
  return (
    <div className="vk-card vk-stock">
      <div className="vk-batch-head">
        <Wheat />
        <div>
          <b>{STORE.item}</b>
          <small>{STORE.perDay} bags a day</small>
        </div>
      </div>
      <p className="vk-big">
        <Tick value={bags} from={STORE.bought} /> <small>bags</small>
      </p>
      <div className="vk-gauge">
        <i data-gauge style={{ width: `${full * 100}%` }} />
      </div>
      <p className="vk-label">
        <Tick value={Math.floor(bags / STORE.perDay)} /> days of feed left
      </p>
    </div>
  );
}
