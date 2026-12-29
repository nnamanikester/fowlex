import { PAYROLL } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

import { Tick } from "./tick";

/** A month's pay run: each person and their pay, the transfer fees, and the button that pays them all. */
export function PayRunCard() {
  return (
    <div className="vk-card vk-payrun">
      <div className="vk-invoice-head">
        <div>
          <b>{PAYROLL.month} pay</b>
          <small>{PAYROLL.people.length} people · paid to their banks</small>
        </div>
        <span className="vk-pill" data-status="sent">
          Ready
        </span>
      </div>
      {PAYROLL.people.map((p) => (
        <div key={p.name} className="vk-row vk-person" data-rise>
          <span>
            <span className="vk-initial">{p.name[0]}</span>
            {p.name} <small>{p.role}</small>
          </span>
          <span>{formatTick(p.payKobo, "naira")}</span>
        </div>
      ))}
      <div className="vk-row">
        <span>Transfer fees</span>
        <span>{formatTick(PAYROLL.feesKobo, "naira")}</span>
      </div>
      <div className="vk-row vk-row-total">
        <span>From the wallet</span>
        <Tick value={PAYROLL.totalKobo} format="naira" />
      </div>
      <span className="vk-btn" data-press>
        Pay {PAYROLL.people.length} people
      </span>
    </div>
  );
}
