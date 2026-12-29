import { INVOICE } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

import { Tick } from "./tick";

/** An invoice, sent or paid. */
export function InvoiceCard({ paid = false }: { paid?: boolean }) {
  return (
    <div className="vk-card vk-invoice">
      <div className="vk-invoice-head">
        <div>
          <b>{INVOICE.number}</b>
          <small>{INVOICE.customer}</small>
        </div>
        <span className="vk-pill" data-status={paid ? "paid" : "sent"}>
          {paid ? "Paid" : "Sent"}
        </span>
      </div>
      {INVOICE.lines.map((l) => (
        <div key={l.what} className="vk-row" data-rise>
          <span>
            {l.qty} × {l.what}
          </span>
          <span>{formatTick(l.qty * l.priceKobo, "naira")}</span>
        </div>
      ))}
      <div className="vk-row vk-row-total" data-rise>
        <span>Total</span>
        <Tick value={INVOICE.totalKobo} format="naira" />
      </div>
    </div>
  );
}
