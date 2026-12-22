// "Do it once" (remodel R5): one sale on the left; from it a line runs down a spine and branches to
// everything it records: the flock, the invoice, the wallet and the month's income, each card's
// number moved by the sale. Shown finished; ChainMotion draws the lines and updates each card as its
// line arrives.
import { ArrowDownLeft, Bird, House, Receipt, TrendingUp } from "lucide-react";
import type * as React from "react";

import { Tick } from "@/components/site/ui-kit/screens";
import { BIG_SALE } from "@/lib/site/kit-data";
import { formatTick } from "@/lib/site/motion";

type Step = { what: string; then: string };

export function ChainArt({ steps }: { steps: readonly Step[] }) {
  const [sale, ...records] = steps;
  const s = BIG_SALE;
  const figures: { icon: React.ReactNode; label: string; figure: React.ReactNode; note: string }[] = [
    {
      icon: <House />,
      label: "Live birds, B-2026-05",
      figure: <Tick value={s.alive.after} from={s.alive.before} />,
      note: `${s.birds} out to ${s.customer}`,
    },
    {
      icon: <Receipt />,
      label: `${s.invoice}, sent`,
      figure: <Tick value={s.totalKobo} format="naira" />,
      note: `${s.customer}, with a link to pay`,
    },
    {
      icon: <ArrowDownLeft />,
      label: "In the wallet",
      figure: <Tick value={s.payment.net} format="naira" />,
      note: `Paystack's ${formatTick(s.payment.paystackFee, "naira")} fee paid by the customer`,
    },
    {
      icon: <TrendingUp />,
      label: "Income this month",
      figure: <Tick value={s.income.after} from={s.income.before} format="naira" />,
      note: "The overview, reports and forecast",
    },
  ];
  return (
    <div className="c-flow">
      <div className="vk vk-card c-sale" data-sale>
        <span className="c-icon">
          <Bird />
        </span>
        <p className="c-what">{sale.what}</p>
        <div className="vk-row">
          <span>
            {s.birds} × {formatTick(s.priceKobo, "naira")}
          </span>
          <b>{formatTick(s.totalKobo, "naira")}</b>
        </div>
        <span className="vk-btn" data-press>
          Sold to {s.customer}
        </span>
      </div>
      <span className="c-feed" data-line aria-hidden />
      <ol className="c-dest">
        <span className="c-spine" data-spine aria-hidden />
        {records.map((step, i) => (
          <li key={step.what} data-dest>
            <span className="c-branch" data-branch aria-hidden />
            <div className="vk vk-card c-card" data-card>
              <span className="c-icon">{figures[i].icon}</span>
              <div>
                <p className="c-what">{step.what}</p>
                <p className="c-then">{step.then}</p>
                <p className="vk-label">{figures[i].label}</p>
                <p className="c-fig">{figures[i].figure}</p>
                <p className="vk-label">{figures[i].note}</p>
              </div>
            </div>
          </li>
        ))}
      </ol>
    </div>
  );
}
