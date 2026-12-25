import { formatNaira } from "@/lib/money";
import { type Built, birds } from "./shared";

export function orderConfirmed(p: {
  name: string;
  farm: string;
  number: string;
  birds: number;
  day: string;
  delivery: boolean;
  totalKobo: number;
  /** Priced per bird: the amount is what they pay, not an estimate. */
  exact: boolean;
  phone: string;
  farmPhone: string;
}): Built {
  return {
    subject: `Your order ${p.number} with ${p.farm}`,
    preheader: `${birds(p.birds)} on ${p.day}. We'll call to confirm.`,
    title: "Thank you for your order",
    greeting: `Hello ${p.name},`,
    blocks: [
      {
        kind: "text",
        text: `Thank you. We have your order for ${birds(p.birds)} on ${p.day}, ${p.delivery ? "delivered to you" : "to collect from the farm"}.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Order", value: p.number },
          { label: "Birds", value: p.birds.toLocaleString("en-NG") },
          { label: p.delivery ? "Delivery" : "Collect", value: p.day },
          { label: p.exact ? "It comes to" : "About", value: formatNaira(p.totalKobo), strong: true },
        ],
      },
      ...(p.exact
        ? []
        : [{ kind: "text", text: "The final amount is worked out when the birds are weighed." } as const]),
      {
        kind: "note",
        tone: "info",
        text: `We'll call you on ${p.phone} to confirm${p.farmPhone ? `, or call us on ${p.farmPhone}` : ""}.`,
      },
    ],
    reason: `You get this because you ordered from ${p.farm}.`,
  };
}
