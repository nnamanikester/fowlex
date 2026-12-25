import { formatNaira } from "@/lib/money";
import { type Built, longDay } from "./shared";

export function statement(p: {
  customer: string;
  farm: string;
  from: string;
  to: string;
  openingKobo: number;
  billedKobo: number;
  paidKobo: number;
  closingKobo: number;
}): Built {
  return {
    subject: `Your statement from ${p.farm}: ${formatNaira(p.closingKobo)} owed`,
    preheader: `${longDay(p.from)} to ${longDay(p.to)}. The PDF is attached.`,
    title: "Your statement",
    greeting: `Hello ${p.customer},`,
    blocks: [
      { kind: "text", text: `Your statement from ${longDay(p.from)} to ${longDay(p.to)} is attached.` },
      {
        kind: "summary",
        rows: [
          { label: "Owed at the start", value: formatNaira(p.openingKobo) },
          { label: "Invoiced", value: formatNaira(p.billedKobo) },
          { label: "Paid", value: formatNaira(p.paidKobo) },
          { label: "Owed now", value: formatNaira(p.closingKobo), strong: true },
        ],
      },
    ],
    reason: `You get this because ${p.farm} sent you your statement.`,
  };
}
