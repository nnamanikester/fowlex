// "Your money" (remodel R5): the wallet through one day. Shown finished: the invoice's payment landed
// with each charge, the feed mill paid with each charge, the balance after both. MoneyMotion plays it.
import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import { INVOICE, PAYMENT, PAYOUT, WALLET_DAY } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

export function MoneyArt() {
  return (
    <figure
      className="vk vk-card m-wallet"
      role="img"
      aria-label={`The wallet: ${INVOICE.customer}'s payment lands, the feed mill is paid, ${formatTick(WALLET_DAY.end, "naira")} left`}
    >
      <div aria-hidden>
        <p className="vk-label">In the wallet</p>
        <p className="vk-big">
          <span
            className="vk-num"
            data-balance
            data-start={WALLET_DAY.start}
            data-landed={WALLET_DAY.landed}
            data-end={WALLET_DAY.end}
          >
            {formatTick(WALLET_DAY.end, "naira")}
          </span>
        </p>
        <div className="vk-move" data-in>
          <ArrowDownLeft />
          <div>
            <b>{INVOICE.customer} paid by transfer</b>
            {PAYMENT.lines.map((l) => (
              <small key={l.key} data-charge>
                {l.label}: {formatTick(l.amount, "naira")}
              </small>
            ))}
          </div>
        </div>
        <div className="vk-move vk-move-out" data-out>
          <ArrowUpRight data-leave />
          <div>
            <b>Paid {PAYOUT.to}</b>
            {PAYOUT.lines.map((l) => (
              <small key={l.key} data-charge>
                {l.label}: {formatTick(l.amount, "naira")}
              </small>
            ))}
          </div>
        </div>
      </div>
    </figure>
  );
}
