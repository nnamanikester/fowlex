import { SALE } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

import { Tick } from "./tick";

/** Sell now: 20 birds at the price list's price, cash. */
export function SellNow() {
  return (
    <div className="vk-screen">
      <h4 className="vk-q">Sell now</h4>
      <p className="vk-label">How many birds?</p>
      <div className="vk-chips">
        {[1, 2, 5, 10, 20].map((n) => (
          <span key={n} data-on={n === SALE.birds ? "" : undefined} data-press={n === SALE.birds ? "" : undefined}>
            {n}
          </span>
        ))}
      </div>
      <p className="vk-label">Price a bird</p>
      <div className="vk-field">{formatTick(SALE.priceKobo, "naira")}</div>
      <p className="vk-label">How do they pay?</p>
      <div className="vk-chips vk-chips-wide">
        <span data-on>Cash now</span>
        <span>Transfer</span>
        <span>Pay later</span>
      </div>
      <div className="vk-total" data-rise>
        <span>Total</span>
        <Tick value={SALE.totalKobo} format="naira" />
      </div>
      <span className="vk-btn" data-press>
        Sold: {formatTick(SALE.totalKobo, "naira")} cash
      </span>
    </div>
  );
}
