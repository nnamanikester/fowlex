import { formatNaira } from "@/lib/money";
import { type Built, first } from "./shared";

export function paymentReceivedTeam(p: {
  name: string;
  customer: string;
  number: string;
  amountKobo: number;
  method: string;
  balanceKobo: number;
  link: string;
}): Built {
  return {
    subject: `${p.customer} paid ${formatNaira(p.amountKobo)}`,
    preheader: `On ${p.number}, by ${p.method.toLowerCase()}. ${p.balanceKobo > 0 ? `${formatNaira(p.balanceKobo)} left.` : "Paid in full."}`,
    title: "Money in",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `**${p.customer}** paid ${formatNaira(p.amountKobo)} on ${p.number}, by ${p.method.toLowerCase()}. It's recorded on the invoice.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Paid", value: formatNaira(p.amountKobo), strong: true },
          {
            label: "Left on the invoice",
            value: p.balanceKobo > 0 ? formatNaira(p.balanceKobo) : "Nothing: paid in full",
          },
        ],
      },
      { kind: "button", label: "Open the invoice", href: p.link },
    ],
    reason: "You get this as an owner or in finance: money coming in is yours to know about.",
  };
}
