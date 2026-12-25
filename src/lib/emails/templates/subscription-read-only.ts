import { type Built, first } from "./shared";

/** The grace days ran out: Fowlex is read-only for the business until it pays. */
export function subscriptionReadOnly(p: { name: string; link: string }): Built {
  return {
    subject: "Fowlex is read-only until your subscription is paid",
    preheader: "Everything you recorded is kept. Pay to carry on where you left off.",
    title: "Fowlex is read-only for now",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Your subscription wasn't paid, so Fowlex is read-only for now: you and your team can see and export everything, and change nothing. Nothing is lost. Pay by card or transfer, and everything comes back at once, as you left it.",
      },
      { kind: "button", label: "Pay now", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
