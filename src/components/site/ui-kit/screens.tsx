// Fowlex's screens drawn as vector UI (R1): the app's look (cream canvas, white cards, charcoal,
// teal, Urbanist) in small React parts whose pieces can move. Each shows its finished state; the
// parts a section animates carry data attributes the motion tweens find:
//   data-tick (with data-from, data-to, data-format) counts a number to what's shown,
//   data-draw draws an SVG line, data-rise rises into place, data-press is the button a finger presses.
import { ArrowDownLeft, ArrowUpRight, Check, House, Wheat } from "lucide-react";

import { batchOn, INVOICE, LOG, MONTHS, PAYMENT, PAYOUT, PAYROLL, SALE, STORE } from "@/lib/site/kit-data";
import { formatTick, type TickFormat } from "@/lib/site/motion";

/** A number shown finished, that a section can count up to (`from`). */
export function Tick({ value, from = 0, format = "int" }: { value: number; from?: number; format?: TickFormat }) {
  return (
    <span data-tick data-from={from} data-to={value} data-format={format} className="vk-num">
      {formatTick(value, format)}
    </span>
  );
}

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

/** Six months of income and costs, as the overview draws them. */
export function ProfitChart() {
  const w = 300;
  const h = 84;
  const max = Math.max(...MONTHS.map((m) => Math.max(m.income, m.costs)));
  const x = (i: number) => 8 + (i * (w - 16)) / (MONTHS.length - 1);
  const y = (v: number) => h - 8 - (v / max) * (h - 24);
  const line = (key: "income" | "costs") =>
    MONTHS.map((m, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(m[key]).toFixed(1)}`).join(" ");
  return (
    <div className="vk-card vk-chart">
      <div className="vk-chart-head">
        <b>Income and costs</b>
        <span>
          <i className="vk-key vk-key-income" /> Income <i className="vk-key vk-key-costs" /> Costs
        </span>
      </div>
      <svg viewBox={`0 0 ${w} ${h}`}>
        {[0.25, 0.5, 0.75].map((f) => (
          <line key={f} x1="0" x2={w} y1={h * f} y2={h * f} className="vk-grid" />
        ))}
        <path d={line("costs")} className="vk-line vk-line-costs" data-draw />
        <path d={line("income")} className="vk-line vk-line-income" data-draw />
      </svg>
      <div className="vk-months">
        {MONTHS.map((m) => (
          <span key={m.month}>{m.month}</span>
        ))}
      </div>
    </div>
  );
}

/** One of the overview's figures, with its sparkline. */
export function MetricCard({ label, valueKobo, points }: { label: string; valueKobo: number; points: number[] }) {
  const max = Math.max(...points);
  const d = points
    .map(
      (p, i) =>
        `${i ? "L" : "M"}${(2 + (i * 196) / (points.length - 1)).toFixed(1)} ${(30 - (p / max) * 26).toFixed(1)}`,
    )
    .join(" ");
  return (
    <div className="vk-card vk-metric">
      <p className="vk-label">{label}</p>
      <p className="vk-big">
        <Tick value={valueKobo} format="naira" />
      </p>
      <svg viewBox="0 0 200 32">
        <path d={d} className="vk-line vk-line-income" data-draw />
      </svg>
    </div>
  );
}

/** A tick in a circle, for a step done. */
export function Done() {
  return (
    <span className="vk-done">
      <Check />
    </span>
  );
}

/** One question of the daily log, answered: a number, the chips that pick it, and the button on. */
export function LogQuestion({
  step,
  question,
  value,
  chips,
  button = "Next",
  unit,
}: {
  step: string;
  question: string;
  value: number;
  chips: number[];
  button?: string;
  unit?: string;
}) {
  return (
    <div className="vk-screen">
      <p className="vk-step">{step}</p>
      <h4 className="vk-q">{question}</h4>
      <div className="vk-stepper">
        <span>−</span>
        <span>
          <Tick value={value} />
          {unit && <small className="vk-unit"> {unit}</small>}
        </span>
        <span>+</span>
      </div>
      <div className="vk-chips">
        {chips.map((n) => (
          <span key={n} data-on={n === value ? "" : undefined}>
            {n}
          </span>
        ))}
      </div>
      <span className="vk-btn" data-press>
        {button}
      </span>
    </div>
  );
}

/** The log saved: what was recorded, each line ticked. */
export function LogSaved({ lines }: { lines: string[] }) {
  return (
    <div className="vk-screen vk-saved">
      <Done />
      <h4 className="vk-q">Today&apos;s log is saved</h4>
      <ul>
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
      <p className="vk-step">The owner sees it now.</p>
    </div>
  );
}

/** One of the overview's small figures: a label, its number and what changed. */
export function StatCard({
  label,
  value,
  from,
  format = "int",
  note,
}: {
  label: string;
  value: number;
  from?: number;
  format?: TickFormat;
  note?: string;
}) {
  return (
    <div className="vk-card vk-stat">
      <p className="vk-label">{label}</p>
      <p className="vk-stat-num">
        <Tick value={value} from={from} format={format} />
      </p>
      {note && <p className="vk-stat-note">{note}</p>}
    </div>
  );
}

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
