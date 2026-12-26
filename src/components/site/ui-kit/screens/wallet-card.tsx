import { ArrowDownLeft, ArrowUpRight } from "lucide-react";

import { INVOICE, PAYMENT, PAYOUT } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

import { Tick } from "./tick";

/** The wallet: the payment landing with its charges, and a payout to the feed mill. */
export function WalletCard({ balanceKobo = 489_000_000 }: { balanceKobo?: number }) {
  return (
    <div className="vk-card vk-wallet">
      <p className="vk-label">In the wallet</p>
      <p className="vk-big">
        <Tick value={balanceKobo} format="naira" />
      </p>
      <div className="vk-move" data-rise>
        <ArrowDownLeft />
        <div>
          <b>{INVOICE.customer} paid by transfer</b>
          {PAYMENT.lines.map((l) => (
            <small key={l.key}>
              {l.label}: {formatTick(l.amount, "naira")}
            </small>
          ))}
        </div>
      </div>
      <div className="vk-move vk-move-out" data-rise>
        <ArrowUpRight />
        <div>
          <b>Paid {PAYOUT.to}</b>
          {PAYOUT.lines.map((l) => (
            <small key={l.key}>
              {l.label}: {formatTick(l.amount, "naira")}
            </small>
          ))}
        </div>
      </div>
    </div>
  );
}
