// Fowlex's screens drawn as vector UI (R1): the app's look (cream canvas, white cards, charcoal,
// teal, Urbanist) in small React parts whose pieces can move. Each shows its finished state; the
// parts a section animates carry data attributes the motion tweens find:
//   data-tick (with data-from, data-to, data-format) counts a number to what's shown,
//   data-draw draws an SVG line, data-rise rises into place, data-press is the button a finger presses.
export { Tick } from "./tick";
export { LogStep } from "./log-step";
export { BatchCard } from "./batch-card";
export { SellNow } from "./sell-now";
export { InvoiceCard } from "./invoice-card";
export { WalletCard } from "./wallet-card";
export { StockGauge } from "./stock-gauge";
export { ProfitChart } from "./profit-chart";
export { MetricCard } from "./metric-card";
export { Done } from "./done";
export { LogQuestion } from "./log-question";
export { LogSaved } from "./log-saved";
export { StatCard } from "./stat-card";
export { PayRunCard } from "./pay-run-card";
