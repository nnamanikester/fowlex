import { type Built, first, longDay } from "./shared";

export function contractEnding(p: {
  name: string;
  number: string;
  customer: string;
  price: string;
  endDate: string;
  days: number;
  link: string;
}): Built {
  const when = p.days === 0 ? "today" : p.days === 1 ? "tomorrow" : `in ${p.days} days`;
  return {
    subject: `${p.customer}'s contract ends ${when}`,
    preheader: `${p.number} (${p.price}) ends on ${longDay(p.endDate)}. Agree the next one.`,
    title: `${p.customer}'s contract ends ${when}`,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `${p.number} with ${p.customer} (${p.price}) ends on ${longDay(p.endDate)}. Agree the next one in time, so their orders keep their price.`,
      },
      { kind: "button", label: "Open the contract", href: p.link },
    ],
    reason: "You get this as an owner or in sales: contracts are yours to renew.",
  };
}
