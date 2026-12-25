import { type Built, first, longDay } from "./shared";

export function trialEnding(p: { name: string; days: number; endDate: string; hasCard: boolean; link: string }): Built {
  const when = p.days === 1 ? "tomorrow" : `in ${p.days} days`;
  return {
    subject: `Your Fowlex trial ends ${when}`,
    preheader: p.hasCard
      ? `On ${longDay(p.endDate)} your card is charged, and everything carries on.`
      : `On ${longDay(p.endDate)}. Choose a plan to keep everything running.`,
    title: `Your trial ends ${when}`,
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: p.hasCard
          ? `Your free trial ends on **${longDay(p.endDate)}**. Your card on file is charged then for your plan, and everything carries on as it is.`
          : `Your free trial ends on **${longDay(p.endDate)}**. Choose a plan and pay by card or transfer to keep everything running. If not, Fowlex turns read-only: everything you recorded stays, ready for when you pay.`,
      },
      { kind: "button", label: p.hasCard ? "See your billing" : "Choose a plan", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
