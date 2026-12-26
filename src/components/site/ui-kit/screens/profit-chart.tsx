import { MONTHS } from "@/lib/site/kit-data";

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
