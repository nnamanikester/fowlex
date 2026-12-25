import { type Built, first } from "./shared";

export function trialEnded(p: { name: string; link: string }): Built {
  return {
    subject: "Your Fowlex trial has ended",
    preheader: "Everything you recorded is kept. Pay to carry on where you left off.",
    title: "Your trial has ended",
    greeting: `Hi ${first(p.name)},`,
    blocks: [
      {
        kind: "text",
        text: "Your free trial has ended, so Fowlex is read-only for now: you and your team can see everything, and change nothing. Nothing is lost. Pay for a plan, by card or transfer, and everything comes back as you left it.",
      },
      { kind: "button", label: "Choose a plan and pay", href: p.link },
    ],
    reason: "You get this as an owner: the business's Fowlex subscription is yours.",
  };
}
