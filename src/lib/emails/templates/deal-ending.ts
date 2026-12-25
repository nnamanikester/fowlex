import { type Built, first, longDay } from "./shared";

export function dealEnding(p: { name: string; deal: string; endDate: string; link: string }): Built {
  return {
    subject: `Your Fowlex deal ends on ${longDay(p.endDate)}`,
    preheader: `${p.deal}, until ${longDay(p.endDate)}. After that, your plan's usual price.`,
    title: "Your deal ends soon",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: `The deal agreed with Fowlex (${p.deal}) ends on **${longDay(p.endDate)}**. Renewals after that are at your plan's usual price. Nothing else changes, and everything you recorded stays as it is.`,
      },
      { kind: "button", label: "See your billing", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
