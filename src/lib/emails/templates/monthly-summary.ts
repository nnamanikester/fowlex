import { formatNaira } from "@/lib/money";
import { type Built, first } from "./shared";

export function monthlySummary(p: {
  name: string;
  month: string;
  incomeKobo: number;
  costKobo: number;
  profitKobo: number;
  margin: string;
  owedKobo: number;
  owingKobo: number;
  liveBirds: number;
  link: string;
}): Built {
  return {
    subject: `${p.month}: ${p.profitKobo >= 0 ? "profit" : "loss"} of ${formatNaira(Math.abs(p.profitKobo))}`,
    preheader: `Income ${formatNaira(p.incomeKobo)}, costs ${formatNaira(p.costKobo)}, margin ${p.margin}.`,
    title: `How ${p.month} went`,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `Here's the farm's month, as invoiced. The full picture, and the forecast for the months ahead, are in Fowlex.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Income", value: formatNaira(p.incomeKobo) },
          { label: "Costs", value: formatNaira(p.costKobo) },
          { label: p.profitKobo >= 0 ? "Profit" : "Loss", value: formatNaira(p.profitKobo), strong: true },
          { label: "Margin", value: p.margin },
        ],
      },
      {
        kind: "summary",
        rows: [
          { label: "Customers owe", value: formatNaira(p.owedKobo) },
          { label: "We owe suppliers", value: formatNaira(p.owingKobo) },
          { label: "Birds on the farm", value: p.liveBirds.toLocaleString("en-NG") },
        ],
      },
      { kind: "button", label: "Open the month in Fowlex", href: p.link },
    ],
    reason: "You get this as an owner, on the first of each month.",
  };
}
