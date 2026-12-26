import { formatNaira } from "@/lib/money";
import { type Built, birds, first } from "./shared";

export function newOnlineOrder(p: {
  name: string;
  buyer: string;
  customer: string;
  birds: number;
  day: string;
  delivery: boolean;
  phone: string;
  totalKobo: number;
  link: string;
}): Built {
  return {
    subject: `New order: ${p.birds.toLocaleString("en-NG")} birds for ${p.customer}, ${p.day}`,
    preheader: `${p.buyer} ordered on your order page. Call ${p.phone} to confirm.`,
    title: "A new order came in",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.buyer} (${p.customer}) ordered ${birds(p.birds)} on your order page for ${p.day}, ${p.delivery ? "to be delivered" : "collecting from the farm"}. Call them to confirm.`,
      },
      { kind: "button", label: "Open the order", href: p.link },
      {
        kind: "summary",
        rows: [
          { label: "Call", value: p.phone },
          { label: "Birds", value: p.birds.toLocaleString("en-NG") },
          { label: "About", value: formatNaira(p.totalKobo), strong: true },
        ],
      },
    ],
    reason: "You get this as an owner or in sales: online orders come to you.",
  };
}
