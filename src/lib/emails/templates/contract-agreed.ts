import { type Built, longDay } from "./shared";

export function contractAgreed(p: {
  customer: string;
  farm: string;
  number: string;
  price: string;
  minimum: string | null;
  delivery: string;
  terms: string;
  from: string;
  to: string;
}): Built {
  return {
    subject: `Your contract ${p.number} with ${p.farm} is agreed`,
    preheader: `${p.price}, ${longDay(p.from)} to ${longDay(p.to)}.`,
    title: "Your contract is agreed",
    greeting: `Hello ${p.customer},`,
    blocks: [
      {
        kind: "text",
        text: `Thank you for your business. Here is what we agreed: from ${longDay(p.from)}, your orders use these terms.`,
      },
      {
        kind: "summary",
        rows: [
          { label: "Contract", value: p.number },
          { label: "Price", value: p.price, strong: true },
          ...(p.minimum ? [{ label: "At least", value: p.minimum }] : []),
          { label: "Deliveries", value: p.delivery },
          { label: "Pay within", value: p.terms },
          { label: "Runs", value: `${longDay(p.from)} to ${longDay(p.to)}` },
        ],
      },
    ],
    reason: `You get this because ${p.farm} agreed a contract with you.`,
  };
}
