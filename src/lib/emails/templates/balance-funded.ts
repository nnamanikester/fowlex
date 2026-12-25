import { formatNaira } from "@/lib/money";
import { type Built, first } from "./shared";

export function balanceFunded(p: { name: string; totalKobo: number; balanceKobo: number; link: string }): Built {
  return {
    subject: `Paystack balance funded: ${formatNaira(p.totalKobo)}`,
    preheader: `It now holds ${formatNaira(p.balanceKobo)}, ready to pay suppliers and staff.`,
    title: "Money landed in Paystack",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${formatNaira(p.totalKobo)} has landed in the farm's Paystack balance, ready to pay suppliers and staff.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Came in", value: formatNaira(p.totalKobo) },
          { label: "Balance now", value: formatNaira(p.balanceKobo), strong: true },
        ],
      },
      { kind: "button", label: "Open the balance", href: p.link },
    ],
    reason: "You get this as an owner: the Paystack balance is yours to watch.",
  };
}
